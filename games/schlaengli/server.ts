import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord, numberSetting } from '../../packages/shared/src/game-sdk.ts';

/**
 * Schlängli.io – Snake-Arena für alle gleichzeitig. Futter fressen, länger
 * werden, andere in die eigene Schlange laufen lassen. Wer stirbt, zerfällt
 * zu Futter und taucht kurz danach wieder auf. Es zählt die grösste Länge.
 */

export const DIRS: [number, number][] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
const START_LEN = 4;
const RESPAWN_MS = 2000;
const COUNTDOWN_MS = 3000;

export interface Snake {
  id: string;
  name: string;
  color: string;
  avatar: string;
  bot: boolean;
  body: [number, number][];
  dir: number;
  next: number;
  alive: boolean;
  respawnAt: number;
  grow: number;
  best: number;
  kills: number;
}

export interface SnakeState {
  phase: 'countdown' | 'play' | 'over';
  cols: number;
  rows: number;
  snakes: Snake[];
  food: [number, number, number][];
  foodTarget: number;
  deadline: number | null;
  durationMs: number;
  absent: PlayerId[];
  feed: { id: number; text: string }[];
  feedId: number;
  tick: number;
  /** Millisekunden pro Schritt (Tempo). */
  stepMs: number;
  acc: number;
  lastSent: number;
  /** In diesem Takt senden (gesetzt in onTick, gelesen pro Spieler in frame). */
  sendNow?: boolean;
  idle?: number;
}

const BOT_NAMES = ['Ringelnatter', 'Blindschleiche', 'Äskulap', 'Kreuzotter', 'Würfelnatter', 'Schlingnatter'];
const BOT_COLORS = ['#a3e635', '#2dd4bf', '#e879f9', '#facc15', '#fb923c', '#60a5fa'];

const key = (x: number, y: number) => y * 10_000 + x;

function occupied(s: SnakeState) {
  const set = new Set<number>();
  for (const sn of s.snakes) if (sn.alive) for (const [x, y] of sn.body) set.add(key(x, y));
  return set;
}

function freeCell(ctx: GameContext, s: SnakeState, occ: Set<number>, margin = 0): [number, number] {
  for (let i = 0; i < 200; i++) {
    const x = margin + Math.floor(ctx.random() * (s.cols - 2 * margin));
    const y = margin + Math.floor(ctx.random() * (s.rows - 2 * margin));
    if (!occ.has(key(x, y))) return [x, y];
  }
  return [Math.floor(s.cols / 2), Math.floor(s.rows / 2)];
}

function spawn(ctx: GameContext, s: SnakeState, sn: Snake) {
  const occ = occupied(s);
  let best: [number, number] = [5, 5];
  let bestD = -1;
  for (let i = 0; i < 12; i++) {
    const c = freeCell(ctx, s, occ, 6);
    let d = Infinity;
    for (const o of s.snakes) if (o.alive && o !== sn) d = Math.min(d, Math.abs(o.body[0][0] - c[0]) + Math.abs(o.body[0][1] - c[1]));
    if (d > bestD) {
      bestD = d;
      best = c;
    }
  }
  // Richtung Mitte starten, damit niemand gleich in die Wand fährt.
  const dx0 = s.cols / 2 - best[0];
  const dy0 = s.rows / 2 - best[1];
  sn.dir = sn.next = Math.abs(dx0) > Math.abs(dy0) ? (dx0 > 0 ? 0 : 2) : dy0 > 0 ? 1 : 3;
  const [dx, dy] = DIRS[sn.dir];
  sn.body = Array.from({ length: START_LEN }, (_, i) => [best[0] - dx * i, best[1] - dy * i] as [number, number]);
  sn.alive = true;
  sn.grow = 0;
}

function addFood(ctx: GameContext, s: SnakeState) {
  const occ = occupied(s);
  for (const f of s.food) occ.add(key(f[0], f[1]));
  while (s.food.length < s.foodTarget) {
    const [x, y] = freeCell(ctx, s, occ);
    occ.add(key(x, y));
    s.food.push([x, y, ctx.random() < 0.08 ? 3 : 1]);
  }
}

function feed(s: SnakeState, text: string) {
  s.feed.push({ id: ++s.feedId, text });
  if (s.feed.length > 6) s.feed.shift();
}

function botSteer(ctx: GameContext, s: SnakeState, sn: Snake, occ: Set<number>) {
  const [hx, hy] = sn.body[0];
  let target: [number, number] | null = null;
  let td = Infinity;
  for (const f of s.food) {
    const d = Math.abs(f[0] - hx) + Math.abs(f[1] - hy) - f[2] * 2;
    if (d < td) {
      td = d;
      target = [f[0], f[1]];
    }
  }
  const safe = (d: number) => {
    const nx = hx + DIRS[d][0];
    const ny = hy + DIRS[d][1];
    if (nx < 0 || ny < 0 || nx >= s.cols || ny >= s.rows || occ.has(key(nx, ny))) return -1;
    // Platz voraus zählen – nicht in Sackgassen
    let room = 0;
    for (let k = 1; k <= 4; k++) {
      const fx = hx + DIRS[d][0] * k;
      const fy = hy + DIRS[d][1] * k;
      if (fx < 0 || fy < 0 || fx >= s.cols || fy >= s.rows || occ.has(key(fx, fy))) break;
      room++;
    }
    return room;
  };
  const options = [0, 1, 2, 3].filter((d) => d !== (sn.dir + 2) % 4);
  let bestDir = sn.dir;
  let bestScore = -Infinity;
  for (const d of options) {
    const room = safe(d);
    if (room < 0) continue;
    const nx = hx + DIRS[d][0];
    const ny = hy + DIRS[d][1];
    const dist = target ? Math.abs(target[0] - nx) + Math.abs(target[1] - ny) : 0;
    const score = room * 3 - dist + (d === sn.dir ? 0.5 : 0) + ctx.random() * 0.8;
    if (score > bestScore) {
      bestScore = score;
      bestDir = d;
    }
  }
  sn.next = bestDir;
}

export function step(ctx: GameContext, s: SnakeState) {
  s.tick++;
  const now = ctx.now();
  let refresh = false;
  for (const sn of s.snakes) if (!sn.alive && now >= sn.respawnAt && sn.respawnAt > 0) spawn(ctx, s, sn);

  const occBefore = occupied(s);
  for (const sn of s.snakes) {
    if (!sn.alive) continue;
    if (sn.bot) botSteer(ctx, s, sn, occBefore);
    const frozen = !sn.bot && s.absent.includes(sn.id);
    if (frozen) continue;
    if (sn.next !== (sn.dir + 2) % 4) sn.dir = sn.next;
    const [dx, dy] = DIRS[sn.dir];
    sn.body.unshift([sn.body[0][0] + dx, sn.body[0][1] + dy]);
    if (sn.grow > 0) sn.grow--;
    else sn.body.pop();
  }

  // Kollisionen (nach allen Zügen)
  const cells = new Map<number, Snake[]>();
  for (const sn of s.snakes) {
    if (!sn.alive) continue;
    sn.body.forEach(([x, y], i) => {
      const k = key(x, y);
      const list = cells.get(k) ?? [];
      list.push(i === 0 ? sn : ({ ...sn, id: `${sn.id}#body` } as Snake));
      cells.set(k, list);
    });
  }
  const dead: { sn: Snake; by: Snake | null }[] = [];
  for (const sn of s.snakes) {
    if (!sn.alive) continue;
    const [x, y] = sn.body[0];
    if (x < 0 || y < 0 || x >= s.cols || y >= s.rows) {
      dead.push({ sn, by: null });
      continue;
    }
    const here = cells.get(key(x, y)) ?? [];
    if (here.length > 1) {
      const other = here.find((o) => o.id !== sn.id);
      const killer = other ? s.snakes.find((o) => other.id.startsWith(o.id)) ?? null : null;
      dead.push({ sn, by: killer && killer !== sn ? killer : null });
    }
  }
  for (const { sn, by } of dead) {
    if (!sn.alive) continue;
    sn.alive = false;
    sn.respawnAt = now + RESPAWN_MS;
    // Zerfällt zu Futter
    sn.body.forEach(([x, y], i) => {
      if (i % 2 === 0 && x >= 0 && y >= 0 && x < s.cols && y < s.rows) s.food.push([x, y, 1]);
    });
    if (by && by.alive) {
      by.kills++;
      feed(s, `${sn.name} ist in ${by.name} gekracht`);
    } else feed(s, `${sn.name} hat sich verknotet`);
    refresh = true;
  }

  // Fressen
  for (const sn of s.snakes) {
    if (!sn.alive) continue;
    const [hx, hy] = sn.body[0];
    const idx = s.food.findIndex((f) => f[0] === hx && f[1] === hy);
    if (idx >= 0) {
      sn.grow += s.food[idx][2];
      s.food.splice(idx, 1);
    }
    sn.best = Math.max(sn.best, sn.body.length + sn.grow);
  }
  if (s.food.length > s.foodTarget * 3) s.food.splice(0, s.food.length - s.foodTarget * 3);
  addFood(ctx, s);
  if (refresh) ctx.refresh();
}

export const schlaengli: GameModule<SnakeState> = {
  meta: {
    id: 'schlaengli',
    name: 'Schlängli.io',
    tagline: 'Alle Schlangen in einer Arena. Friss, wachse – und lass die anderen in dich reinkrachen.',
    description:
      'Snake für alle gleichzeitig: Steuere mit Pfeiltasten, WASD oder Wischen. Futter macht dich länger. Wer mit dem Kopf in eine andere Schlange oder die Wand fährt, zerfällt zu Futter und taucht nach zwei Sekunden wieder auf. Es zählt deine grösste Länge.',
    minPlayers: 1,
    maxPlayers: 16,
    durationMin: 3,
    version: '1.0.0',
    enabled: true,
    accent: '#a3e635',
    tags: ['Echtzeit', 'Arena', 'Solo'],
  },
  settingsFields: [
    { key: 'minutes', label: 'Spieldauer', type: 'number', min: 1, max: 6, unit: 'min' },
    { key: 'bots', label: 'Bot-Schlangen', type: 'number', min: 0, max: 6 },
    {
      key: 'speed',
      label: 'Tempo',
      type: 'select',
      options: [
        { value: 'chill', label: 'Gemütlich' },
        { value: 'normal', label: 'Normal' },
        { value: 'turbo', label: 'Turbo' },
      ],
    },
  ],
  defaultSettings: { minutes: 2, bots: 3, speed: 'normal' },

  setup(ctx, players: GamePlayer[], settings: Settings) {
    const botCount = numberSetting(settings, 'bots', 3, 0, 6);
    const n = players.length + botCount;
    const cols = Math.min(84, 34 + n * 4);
    const rows = Math.round(cols * 0.6);
    const s: SnakeState = {
      phase: 'countdown',
      cols,
      rows,
      snakes: [],
      food: [],
      foodTarget: Math.round((cols * rows) / 70),
      deadline: null,
      durationMs: numberSetting(settings, 'minutes', 2, 1, 6) * 60_000,
      absent: [],
      feed: [],
      feedId: 0,
      tick: 0,
      stepMs: 110,
      acc: 0,
      lastSent: -1,
    };
    const make = (id: string, name: string, color: string, avatar: string, bot: boolean): Snake => ({
      id, name, color, avatar, bot, body: [], dir: 0, next: 0, alive: false, respawnAt: 0, grow: 0, best: START_LEN, kills: 0,
    });
    for (const p of players) s.snakes.push(make(p.id, p.name, p.color, p.avatar, false));
    for (let i = 0; i < botCount; i++) s.snakes.push(make(`bot-${i + 1}`, BOT_NAMES[i % BOT_NAMES.length], BOT_COLORS[i % BOT_COLORS.length], 'drache', true));
    for (const sn of s.snakes) spawn(ctx, s, sn);
    addFood(ctx, s);
    s.deadline = ctx.setTimer('phase', COUNTDOWN_MS);
    const speed = String(settings.speed ?? 'normal');
    s.stepMs = speed === 'chill' ? 150 : speed === 'turbo' ? 80 : 110;
    return s;
  },

  onAction() {},

  onInput(_ctx, s, playerId, raw) {
    if (!isRecord(raw) || raw.t !== 'dir') return;
    const sn = s.snakes.find((x) => x.id === playerId);
    const d = Math.round(Number(raw.d));
    if (!sn || !Number.isInteger(d) || d < 0 || d > 3) return;
    if (d === (sn.dir + 2) % 4) return;
    sn.next = d;
  },

  // Der Takt ist fein; das Tempo bestimmt, wie oft ein Schritt passiert.
  tickMs: 20,
  onTick(ctx, s, dt) {
    s.sendNow = false;
    if (s.phase === 'play') {
      s.acc += dt;
      if (s.acc >= s.stepMs) {
        s.acc = Math.min(s.acc - s.stepMs, s.stepMs);
        step(ctx, s);
      }
    } else if (s.phase === 'countdown') {
      // Vor dem Start ab und zu ein Bild, damit alle die Arena sehen.
      s.idle = (s.idle ?? 0) + 1;
      if (s.idle % 25 === 1) s.sendNow = true;
    }
    if (s.lastSent !== s.tick) {
      s.lastSent = s.tick;
      s.sendNow = true;
    }
  },

  frame(s) {
    if (!s.sendNow) return null;
    const snakes: number[][] = [];
    s.snakes.forEach((sn, i) => {
      if (sn.alive) snakes.push([i, sn.dir, ...sn.body.flat()]);
    });
    return { tick: s.tick, step: s.stepMs, snakes, food: s.food.flat() };
  },

  onTimer(ctx, s, id) {
    if (id !== 'phase') return;
    if (s.phase === 'countdown') {
      s.phase = 'play';
      s.deadline = ctx.setTimer('phase', s.durationMs);
    } else if (s.phase === 'play') {
      s.phase = 'over';
      s.deadline = null;
    }
  },

  onPlayerLeave(_ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
  },
  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((id) => id !== playerId);
  },

  view(s, playerId) {
    return {
      phase: s.phase,
      deadline: s.deadline,
      cols: s.cols,
      rows: s.rows,
      meIndex: playerId ? s.snakes.findIndex((x) => x.id === playerId) : -1,
      snakes: s.snakes.map((x) => ({ id: x.id, name: x.name, color: x.color, avatar: x.avatar, bot: x.bot, best: x.best, kills: x.kills, alive: x.alive, len: x.body.length })),
      feed: s.feed,
    };
  },

  isOver(s) {
    return s.phase === 'over';
  },
  results(s) {
    return s.snakes.filter((x) => !x.bot).map((x) => ({ playerId: x.id, points: x.best }));
  },
};

export default schlaengli;
