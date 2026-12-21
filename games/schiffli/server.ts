import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, boolSetting, isRecord, numberSetting } from '../../packages/shared/src/game-sdk.ts';

/**
 * Schiffli versänke – Schiffe versenken, eins gegen eins.
 *
 * Normal: klassisch, Treffer = nochmals schiessen.
 * Spezial: Mit Energie kauft man Items (Radar, Doppelschuss, Torpedo,
 * Bombe), und im Wasser liegen versteckte Minen, die zurückschiessen.
 */

export const SIZE = 10;
export const FLEET = [5, 4, 3, 3, 2];
export const MINES = 2;
export const ENERGY_MAX = 10;

export type ItemId = 'radar' | 'double' | 'torpedo' | 'bomb';
export const ITEMS: Record<ItemId, { name: string; cost: number; text: string }> = {
  radar: { name: 'Radar', cost: 2, text: 'Zeigt, wie viele Schiffsteile in einem 3×3-Feld liegen.' },
  double: { name: 'Doppelschuss', cost: 3, text: 'Zwei Schüsse in diesem Zug.' },
  torpedo: { name: 'Torpedo', cost: 4, text: 'Fährt von links durch eine Zeile, bis er etwas trifft.' },
  bomb: { name: 'Bombe', cost: 5, text: 'Trifft ein Feld und die vier Nachbarn (Kreuz).' },
};
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];

export interface Ship {
  x: number;
  y: number;
  len: number;
  /** true = senkrecht */
  v: boolean;
}

export type Cell = 0 | 1 | 2 | 3; // 0 offen, 1 Wasser, 2 Treffer, 3 Mine

export interface Side {
  id: PlayerId;
  ships: Ship[];
  mines: number[];
  ready: boolean;
  /** Schüsse, die auf DIESES Feld abgegeben wurden (Index y*SIZE+x). */
  shots: Cell[];
  energy: number;
  /** Radar-Ergebnisse auf diesem Feld (für den Gegner sichtbar). */
  scans: { x: number; y: number; n: number }[];
  hits: number;
}

export interface LogEntry {
  id: number;
  by: PlayerId;
  text: string;
  tone: 'hit' | 'miss' | 'sunk' | 'item' | 'mine';
}

export interface SchiffliState {
  players: GamePlayer[];
  mode: 'classic' | 'special';
  bonusShot: boolean;
  phase: 'place' | 'battle' | 'over';
  deadline: number | null;
  placeSeconds: number;
  turnSeconds: number;
  sides: [Side, Side];
  turn: 0 | 1;
  /** Schüsse, die im aktuellen Zug noch übrig sind. */
  shotsLeft: number;
  winner: PlayerId | null;
  log: LogEntry[];
  logId: number;
  /** Letzte getroffene Felder für Animationen: [Seite, Index]. */
  last: { side: 0 | 1; cells: number[]; at: number } | null;
  absent: PlayerId[];
  /** Ende gezeigt, jetzt dürfen die Resultate kommen. */
  outroDone: boolean;
}

/** So lange bleiben die Meere nach dem letzten Treffer stehen. */
export const OUTRO_MS = 3800;

function gameOver(ctx: GameContext, s: SchiffliState, winner: PlayerId) {
  s.phase = 'over';
  s.winner = winner;
  s.deadline = null;
  ctx.clearTimer('turn');
  ctx.setTimer('outro', OUTRO_MS);
}

const idx = (x: number, y: number) => y * SIZE + x;
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < SIZE && y < SIZE;

export function shipCells(s: Ship): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.len; i++) out.push(idx(s.x + (s.v ? 0 : i), s.y + (s.v ? i : 0)));
  return out;
}

/** Gültige Flotte: richtige Längen, im Feld, Schiffe berühren sich nicht (auch nicht schräg). */
export function validFleet(ships: Ship[]): boolean {
  if (ships.length !== FLEET.length) return false;
  const lens = ships.map((s) => s.len).sort((a, b) => b - a);
  if (lens.some((l, i) => l !== FLEET[i])) return false;
  const owner = new Map<number, number>();
  for (let k = 0; k < ships.length; k++) {
    const s = ships[k];
    if (![s.x, s.y, s.len].every(Number.isInteger)) return false;
    const endX = s.x + (s.v ? 0 : s.len - 1);
    const endY = s.y + (s.v ? s.len - 1 : 0);
    if (!inside(s.x, s.y) || !inside(endX, endY)) return false;
    for (const c of shipCells(s)) owner.set(c, k);
  }
  for (const [c, k] of owner) {
    const x = c % SIZE;
    const y = Math.floor(c / SIZE);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!inside(x + dx, y + dy)) continue;
        const o = owner.get(idx(x + dx, y + dy));
        if (o !== undefined && o !== k) return false;
      }
  }
  return true;
}

export function randomFleet(random: () => number): Ship[] {
  for (let attempt = 0; attempt < 500; attempt++) {
    const ships: Ship[] = [];
    let ok = true;
    for (const len of FLEET) {
      let placed = false;
      for (let t = 0; t < 200 && !placed; t++) {
        const v = random() < 0.5;
        const s: Ship = { len, v, x: Math.floor(random() * (SIZE - (v ? 0 : len - 1))), y: Math.floor(random() * (SIZE - (v ? len - 1 : 0))) };
        if (validPartial([...ships, s])) {
          ships.push(s);
          placed = true;
        }
      }
      if (!placed) {
        ok = false;
        break;
      }
    }
    if (ok) return ships;
  }
  // Fallback, praktisch nie nötig
  return FLEET.map((len, i) => ({ x: 0, y: i * 2, len, v: false }));
}

/** Wie validFleet, aber für eine unvollständige Flotte. */
export function validPartial(ships: Ship[]): boolean {
  const owner = new Map<number, number>();
  for (let k = 0; k < ships.length; k++) {
    const s = ships[k];
    const endX = s.x + (s.v ? 0 : s.len - 1);
    const endY = s.y + (s.v ? s.len - 1 : 0);
    if (!inside(s.x, s.y) || !inside(endX, endY)) return false;
    for (const c of shipCells(s)) {
      if (owner.has(c)) return false;
      owner.set(c, k);
    }
  }
  for (const [c, k] of owner) {
    const x = c % SIZE;
    const y = Math.floor(c / SIZE);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!inside(x + dx, y + dy)) continue;
        const o = owner.get(idx(x + dx, y + dy));
        if (o !== undefined && o !== k) return false;
      }
  }
  return true;
}

function placeMines(random: () => number, ships: Ship[]): number[] {
  const taken = new Set(ships.flatMap(shipCells));
  const mines: number[] = [];
  while (mines.length < MINES) {
    const c = Math.floor(random() * SIZE * SIZE);
    if (!taken.has(c) && !mines.includes(c)) mines.push(c);
  }
  return mines;
}

const sideOf = (s: SchiffliState, id: PlayerId) => s.sides.findIndex((x) => x.id === id) as -1 | 0 | 1;
const nameOf = (s: SchiffliState, id: PlayerId) => s.players.find((p) => p.id === id)?.name ?? '?';

function shipAt(side: Side, c: number): Ship | undefined {
  return side.ships.find((sh) => shipCells(sh).includes(c));
}
const isSunk = (side: Side, sh: Ship) => shipCells(sh).every((c) => side.shots[c] === 2);
const allSunk = (side: Side) => side.ships.every((sh) => isSunk(side, sh));

function log(s: SchiffliState, by: PlayerId, text: string, tone: LogEntry['tone']) {
  s.log.push({ id: ++s.logId, by, text, tone });
  if (s.log.length > 30) s.log.splice(0, s.log.length - 30);
}

interface ShotResult {
  hit: boolean;
  sunk: Ship | null;
  mine: boolean;
}

/** Ein Schuss auf `target`. Bereits beschossene Felder zählen nicht. */
function fire(s: SchiffliState, target: Side, c: number): ShotResult | null {
  if (c < 0 || c >= SIZE * SIZE || target.shots[c] !== 0) return null;
  const sh = shipAt(target, c);
  if (sh) {
    target.shots[c] = 2;
    return { hit: true, sunk: isSunk(target, sh) ? sh : null, mine: false };
  }
  if (s.mode === 'special' && target.mines.includes(c)) {
    target.shots[c] = 3;
    return { hit: false, sunk: null, mine: true };
  }
  target.shots[c] = 1;
  return { hit: false, sunk: null, mine: false };
}

/** Um ein versenktes Schiff herum ist sicher Wasser – gleich aufdecken. */
function revealAround(target: Side, sh: Ship) {
  for (const c of shipCells(sh)) {
    const x = c % SIZE;
    const y = Math.floor(c / SIZE);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!inside(x + dx, y + dy)) continue;
        const n = idx(x + dx, y + dy);
        if (target.shots[n] === 0 && !shipAt(target, n) && !target.mines.includes(n)) target.shots[n] = 1;
      }
  }
}

function startBattle(ctx: GameContext, s: SchiffliState) {
  for (const side of s.sides) {
    if (!side.ready) {
      side.ships = randomFleet(ctx.random);
      side.ready = true;
    }
    side.mines = s.mode === 'special' ? placeMines(ctx.random, side.ships) : [];
  }
  s.phase = 'battle';
  s.turn = ctx.random() < 0.5 ? 0 : 1;
  startTurn(ctx, s);
}

function startTurn(ctx: GameContext, s: SchiffliState) {
  s.shotsLeft = 1;
  const me = s.sides[s.turn];
  if (s.mode === 'special') me.energy = Math.min(ENERGY_MAX, me.energy + 1);
  // Wer weg ist, verliert keine Zeit für die anderen: kurzer Zug.
  const away = s.absent.includes(me.id);
  s.deadline = ctx.setTimer('turn', (away ? 5 : s.turnSeconds) * 1000);
}

function endShot(ctx: GameContext, s: SchiffliState, anyHit: boolean) {
  const enemy = s.sides[1 - s.turn];
  if (allSunk(enemy)) {
    gameOver(ctx, s, s.sides[s.turn].id);
    log(s, s.winner!, `${nameOf(s, s.winner!)} hat die ganze Flotte versenkt!`, 'sunk');
    return;
  }
  s.shotsLeft -= 1;
  if (anyHit && s.bonusShot) s.shotsLeft = Math.max(s.shotsLeft, 1);
  if (s.shotsLeft > 0) {
    s.deadline = ctx.setTimer('turn', s.turnSeconds * 1000);
    return;
  }
  s.turn = (1 - s.turn) as 0 | 1;
  startTurn(ctx, s);
}

function describe(s: SchiffliState, by: PlayerId, c: number, r: ShotResult) {
  const name = nameOf(s, by);
  const pos = coord(c);
  if (r.sunk) log(s, by, `${name}: ${pos} – versenkt! (${r.sunk.len}er)`, 'sunk');
  else if (r.hit) log(s, by, `${name}: ${pos} – Treffer!`, 'hit');
  else if (r.mine) log(s, by, `${name}: ${pos} – MINE! Sie schiesst zurück.`, 'mine');
  else log(s, by, `${name}: ${pos} – Wasser.`, 'miss');
}

export const coord = (c: number) => `${'ABCDEFGHIJ'[c % SIZE]}${Math.floor(c / SIZE) + 1}`;

/** Folgen eines Schusses: Energie, Minen-Rückschlag, versenkte Schiffe. */
function after(ctx: GameContext, s: SchiffliState, shooter: Side, target: Side, c: number, r: ShotResult) {
  if (r.hit) {
    shooter.hits += 1;
    if (s.mode === 'special') shooter.energy = Math.min(ENERGY_MAX, shooter.energy + (r.sunk ? 2 : 1));
  }
  if (r.sunk) revealAround(target, r.sunk);
  if (r.mine) {
    // Die Mine trifft ein zufälliges, noch offenes Feld beim Schützen – bevorzugt ein Schiff.
    const open = shooter.shots.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
    const shipsOpen = open.filter((i) => shipAt(shooter, i));
    const pool = shipsOpen.length && ctx.random() < 0.5 ? shipsOpen : open;
    if (pool.length) {
      const back = pool[Math.floor(ctx.random() * pool.length)];
      const br = fire({ ...s, mode: 'classic' }, shooter, back);
      if (br?.hit) log(s, target.id, `Die Mine trifft ${nameOf(s, shooter.id)} bei ${coord(back)}${br.sunk ? ' – versenkt!' : '!'}`, 'mine');
      else log(s, target.id, `Die Mine landet bei ${nameOf(s, shooter.id)} im Wasser (${coord(back)}).`, 'mine');
      if (br?.sunk) revealAround(shooter, br.sunk);
      if (allSunk(shooter)) gameOver(ctx, s, target.id);
    }
  }
}

function shoot(ctx: GameContext, s: SchiffliState, c: number): boolean {
  const shooter = s.sides[s.turn];
  const target = s.sides[1 - s.turn];
  const r = fire(s, target, c);
  if (!r) return false;
  describe(s, shooter.id, c, r);
  after(ctx, s, shooter, target, c, r);
  s.last = { side: (1 - s.turn) as 0 | 1, cells: [c], at: ctx.now() };
  if (s.phase === 'over') return true;
  endShot(ctx, s, r.hit);
  return true;
}

function useItem(ctx: GameContext, s: SchiffliState, item: ItemId, x: number, y: number): boolean {
  const shooter = s.sides[s.turn];
  const target = s.sides[1 - s.turn];
  const cost = ITEMS[item].cost;
  if (shooter.energy < cost || !inside(x, y)) return false;
  const name = nameOf(s, shooter.id);

  if (item === 'radar') {
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inside(x + dx, y + dy) && shipAt(target, idx(x + dx, y + dy)) && target.shots[idx(x + dx, y + dy)] !== 2) n++;
    target.scans.push({ x, y, n });
    shooter.energy -= cost;
    log(s, shooter.id, `${name} scannt um ${coord(idx(x, y))}: ${n} Schiffsteil${n === 1 ? '' : 'e'}.`, 'item');
    // Radar kostet keinen Schuss.
    return true;
  }
  if (item === 'double') {
    if (s.shotsLeft > 1) return false;
    shooter.energy -= cost;
    s.shotsLeft += 1;
    log(s, shooter.id, `${name} lädt einen Doppelschuss.`, 'item');
    return true;
  }

  const cells: number[] = [];
  if (item === 'torpedo') {
    for (let tx = 0; tx < SIZE; tx++) {
      const c = idx(tx, y);
      if (target.shots[c] === 2 || target.shots[c] === 1 || target.shots[c] === 3) continue;
      cells.push(c);
      if (shipAt(target, c) || (s.mode === 'special' && target.mines.includes(c))) break;
    }
  } else {
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (inside(x + dx, y + dy) && target.shots[idx(x + dx, y + dy)] === 0) cells.push(idx(x + dx, y + dy));
  }
  if (!cells.length) return false;
  shooter.energy -= cost;
  log(s, shooter.id, `${name} setzt ${item === 'torpedo' ? `einen Torpedo in Zeile ${y + 1}` : `eine Bombe auf ${coord(idx(x, y))}`} ein!`, 'item');
  let anyHit = false;
  for (const c of cells) {
    const r = fire(s, target, c);
    if (!r) continue;
    if (r.hit || r.mine) describe(s, shooter.id, c, r);
    anyHit ||= r.hit;
    after(ctx, s, shooter, target, c, r);
    if (s.phase === 'over') break;
  }
  s.last = { side: (1 - s.turn) as 0 | 1, cells, at: ctx.now() };
  if (s.phase === 'over') return true;
  if (!anyHit) log(s, shooter.id, 'Nichts getroffen.', 'miss');
  endShot(ctx, s, anyHit);
  return true;
}

function randomOpen(s: SchiffliState, target: Side, random: () => number) {
  const open = target.shots.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
  return open[Math.floor(random() * open.length)];
}

const schiffli: GameModule<SchiffliState> = {
  meta: {
    id: 'schiffli',
    name: 'Schiffli versänke',
    tagline: 'Eins gegen eins: Wer findet zuerst die ganze Flotte?',
    description:
      'Schiffe versenken für zwei. Versteck deine Flotte, dann schiesst ihr abwechselnd – bei einem Treffer darfst du nochmals. Im Spezial-Modus sammelst du Energie für Radar, Doppelschuss, Torpedo und Bombe, und im Wasser lauern Minen, die zurückschiessen.',
    minPlayers: 2,
    maxPlayers: 2,
    durationMin: 10,
    version: '1.1.0',
    enabled: true,
    accent: '#0ea5e9',
    tags: ['1 gegen 1', 'Taktik', 'Klassiker'],
  },
  settingsFields: [
    {
      key: 'mode',
      label: 'Modus',
      type: 'select',
      options: [
        { value: 'classic', label: 'Normal' },
        { value: 'special', label: 'Spezial (Items und Minen)' },
      ],
    },
    { key: 'bonusShot', label: 'Treffer = nochmals schiessen', type: 'toggle' },
    { key: 'turnSeconds', label: 'Zeit pro Schuss', type: 'number', min: 10, max: 90, step: 5, unit: 's' },
    { key: 'placeSeconds', label: 'Zeit zum Aufstellen', type: 'number', min: 30, max: 180, step: 10, unit: 's' },
  ],
  defaultSettings: { mode: 'classic', bonusShot: true, turnSeconds: 30, placeSeconds: 90 },

  setup(ctx, players, settings: Settings) {
    const side = (id: PlayerId): Side => ({ id, ships: [], mines: [], ready: false, shots: Array(SIZE * SIZE).fill(0), energy: 0, scans: [], hits: 0 });
    const s: SchiffliState = {
      players,
      mode: settings.mode === 'special' ? 'special' : 'classic',
      bonusShot: boolSetting(settings, 'bonusShot', true),
      phase: 'place',
      deadline: null,
      placeSeconds: numberSetting(settings, 'placeSeconds', 90, 30, 180),
      turnSeconds: numberSetting(settings, 'turnSeconds', 30, 10, 90),
      sides: [side(players[0].id), side(players[1]?.id ?? 'niemand')],
      turn: 0,
      shotsLeft: 1,
      winner: null,
      log: [],
      logId: 0,
      last: null,
      absent: [],
      outroDone: false,
    };
    s.deadline = ctx.setTimer('place', s.placeSeconds * 1000);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw)) return;
    const found = sideOf(s, playerId);
    if (found < 0) return;
    const me = found as 0 | 1;
    if (raw.type === 'place') {
      if (s.phase !== 'place') return;
      const ships = Array.isArray(raw.ships)
        ? raw.ships.map((x) => (isRecord(x) ? { x: Number(x.x), y: Number(x.y), len: Number(x.len), v: x.v === true } : null)).filter((x): x is Ship => x !== null)
        : [];
      if (!validFleet(ships)) return;
      s.sides[me].ships = ships;
      s.sides[me].ready = true;
      if (s.sides.every((x) => x.ready)) {
        ctx.clearTimer('place');
        startBattle(ctx, s);
      }
      return;
    }
    if (raw.type === 'unready') {
      if (s.phase === 'place') s.sides[me].ready = false;
      return;
    }
    if (s.phase !== 'battle' || s.turn !== me) return;
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (!Number.isInteger(x) || !Number.isInteger(y) || !inside(x, y)) return;
    if (raw.type === 'shoot') {
      shoot(ctx, s, idx(x, y));
    } else if (raw.type === 'item' && s.mode === 'special' && ITEM_IDS.includes(raw.item as ItemId)) {
      useItem(ctx, s, raw.item as ItemId, x, y);
    }
  },

  onTimer(ctx, s, id) {
    if (id === 'outro') s.outroDone = true;
    else if (id === 'place' && s.phase === 'place') startBattle(ctx, s);
    else if (id === 'turn' && s.phase === 'battle') {
      // Zeit um: Es wird automatisch irgendwohin geschossen.
      const target = s.sides[1 - s.turn];
      const c = randomOpen(s, target, ctx.random);
      log(s, s.sides[s.turn].id, `${nameOf(s, s.sides[s.turn].id)} war zu langsam – Zufallsschuss.`, 'miss');
      if (c === undefined || !shoot(ctx, s, c)) {
        s.turn = (1 - s.turn) as 0 | 1;
        startTurn(ctx, s);
      }
    }
  },

  onPlayerLeave(ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
    if (s.phase === 'battle' && s.sides[s.turn].id === playerId) s.deadline = ctx.setTimer('turn', 5000);
  },
  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((x) => x !== playerId);
  },

  view(s, playerId) {
    const me = playerId ? sideOf(s, playerId) : -1;
    const over = s.phase === 'over';
    const boardFor = (k: 0 | 1) => {
      const side = s.sides[k];
      const mine = k === me;
      const sunk = side.ships.filter((sh) => isSunk(side, sh));
      return {
        id: side.id,
        ready: side.ready,
        energy: side.energy,
        hits: side.hits,
        shots: side.shots,
        scans: side.scans,
        // Eigene Schiffe immer, fremde erst wenn versenkt (oder am Ende)
        ships: mine || over ? side.ships : sunk,
        sunk: sunk.length,
        mines: mine || over ? side.mines : side.mines.filter((m) => side.shots[m] === 3),
        afloat: side.ships.length ? side.ships.filter((sh) => !isSunk(side, sh)).map((sh) => sh.len) : FLEET,
      };
    };
    return {
      phase: s.phase,
      mode: s.mode,
      deadline: s.deadline,
      me,
      turn: s.turn,
      shotsLeft: s.shotsLeft,
      winner: s.winner,
      boards: [boardFor(0), boardFor(1)],
      log: s.log.slice(-12),
      last: s.last,
      absent: s.absent,
      fleet: FLEET,
    };
  },

  isOver(s) {
    return s.phase === 'over' && s.outroDone;
  },
  results(s) {
    return s.sides.map((side, k) => ({
      playerId: side.id,
      points: (s.winner === side.id ? 100 : 0) + s.sides[k].hits,
    }));
  },
};

export default schiffli;
