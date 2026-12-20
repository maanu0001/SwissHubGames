import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord, numberSetting } from '../../packages/shared/src/game-sdk.ts';

/**
 * Schlängle – Schlangen-Arena für alle gleichzeitig (à la Slither.io).
 * Die Schlange folgt frei der Maus, Klick (oder Leertaste) gibt Schub und
 * kostet Länge. Wer mit dem Kopf in eine andere Schlange oder an den Rand
 * fährt, zerfällt zu leuchtenden Punkten – die anderen fressen sie auf.
 * Es zählt die grösste Länge.
 *
 * Läuft in Echtzeit: 30 Takte pro Sekunde, jeder Browser bekommt nur, was
 * in seiner Nähe liegt.
 */

const TICK_MS = 33;
const COUNTDOWN_MS = 3000;
const RESPAWN_MS = 2500;
export const START_MASS = 18;
const MAX_MASS = 5000;
export const BASE_SPEED = 185;
export const BOOST_SPEED = 410;
/** Ab dieser Masse darf man Schub geben. */
export const BOOST_MIN = 14;
/** So viel Masse kostet Schub pro Sekunde (fällt als Punkte hinten raus). */
const BOOST_COST = 5;
const FOOD_COLORS = 8;

export const bodyRadius = (mass: number) => Math.min(42, 9 + Math.sqrt(mass) * 0.75);
export const bodyLength = (mass: number) => Math.min(5200, 70 + mass * 4.2);
/** Wendigkeit in rad/s: Grosse Schlangen drehen träger. */
export const turnRate = (mass: number) => 7.2 / (1 + mass / 1400);
/** Sichtweite in Weltpunkten (Breite). */
export const viewWidth = (r: number) => 950 + r * 22;

export interface Snake {
  id: string;
  name: string;
  color: string;
  avatar: string;
  bot: boolean;
  /** Spur des Kopfs, Kopf zuerst: x0, y0, x1, y1, … */
  trail: number[];
  angle: number;
  /** Wohin die Maus zeigt. */
  target: number;
  boosting: boolean;
  /** Spieler drückt Schub (wirkt nur ab BOOST_MIN). */
  wantBoost: boolean;
  /** Angesammelte Masse, die beim Schub als Punkt hinten rausfällt. */
  boostDebt: number;
  mass: number;
  alive: boolean;
  respawnAt: number;
  best: number;
  kills: number;
  /** Bot: wann neu entscheiden. */
  thinkAt: number;
}

export interface Food {
  x: number;
  y: number;
  /** Nährwert */
  v: number;
  /** Farbindex */
  c: number;
}

export interface SnakeState {
  phase: 'countdown' | 'play' | 'over';
  /** Radius der runden Arena. */
  radius: number;
  snakes: Snake[];
  food: Food[];
  foodTarget: number;
  deadline: number | null;
  durationMs: number;
  absent: PlayerId[];
  feed: { id: number; text: string }[];
  feedId: number;
  tick: number;
  now: number;
}

const BOT_NAMES = ['Ringelnatter', 'Blindschleiche', 'Äskulap', 'Kreuzotter', 'Würfelnatter', 'Schlingnatter'];
const BOT_COLORS = ['#a3e635', '#2dd4bf', '#e879f9', '#facc15', '#fb923c', '#60a5fa'];

function feedLine(s: SnakeState, text: string) {
  s.feed.push({ id: ++s.feedId, text });
  if (s.feed.length > 6) s.feed.shift();
}

function randomFood(ctx: GameContext, s: SnakeState): Food {
  const a = ctx.random() * Math.PI * 2;
  const d = Math.sqrt(ctx.random()) * (s.radius - 40);
  return { x: Math.cos(a) * d, y: Math.sin(a) * d, v: ctx.random() < 0.06 ? 3 : 1, c: Math.floor(ctx.random() * FOOD_COLORS) };
}

function spawn(ctx: GameContext, s: SnakeState, sn: Snake) {
  let best = { x: 0, y: 0, d: -1 };
  for (let i = 0; i < 14; i++) {
    const a = ctx.random() * Math.PI * 2;
    const dist = Math.sqrt(ctx.random()) * (s.radius * 0.7);
    const x = Math.cos(a) * dist;
    const y = Math.sin(a) * dist;
    let d = Infinity;
    for (const o of s.snakes) {
      if (!o.alive || o === sn) continue;
      for (let k = 0; k < o.trail.length; k += 8) d = Math.min(d, Math.hypot(o.trail[k] - x, o.trail[k + 1] - y));
    }
    if (d > best.d) best = { x, y, d };
  }
  // Richtung Mitte starten, damit niemand gleich an den Rand fährt.
  sn.angle = sn.target = Math.atan2(-best.y, -best.x) + (ctx.random() - 0.5);
  sn.mass = START_MASS;
  const len = bodyLength(sn.mass);
  const n = Math.ceil(len / 8);
  sn.trail = [];
  for (let i = 0; i <= n; i++) sn.trail.push(best.x - Math.cos(sn.angle) * i * 8, best.y - Math.sin(sn.angle) * i * 8);
  sn.alive = true;
  sn.boosting = false;
  sn.wantBoost = false;
  sn.boostDebt = 0;
}

/** Kürzt die Spur auf die Länge, die zur Masse passt. */
function trim(sn: Snake) {
  const want = bodyLength(sn.mass);
  const t = sn.trail;
  let acc = 0;
  for (let i = 2; i < t.length; i += 2) {
    const seg = Math.hypot(t[i] - t[i - 2], t[i + 1] - t[i - 1]);
    if (acc + seg >= want) {
      const k = seg > 0 ? (want - acc) / seg : 0;
      t[i] = t[i - 2] + (t[i] - t[i - 2]) * k;
      t[i + 1] = t[i - 1] + (t[i + 1] - t[i - 1]) * k;
      t.length = i + 2;
      return;
    }
    acc += seg;
  }
}

/** Punkte entlang der Spur in festem Abstand – für Kollision, Zerfall und Anzeige. */
export function samples(sn: Snake, spacing: number, skipHead = 0): number[] {
  const out: number[] = [];
  const t = sn.trail;
  if (t.length < 2) return out;
  let need = skipHead;
  let px = t[0];
  let py = t[1];
  if (need <= 0) {
    out.push(px, py);
    need = spacing;
  }
  for (let i = 2; i < t.length; i += 2) {
    const x = t[i];
    const y = t[i + 1];
    let seg = Math.hypot(x - px, y - py);
    while (seg >= need && seg > 0) {
      const k = need / seg;
      px += (x - px) * k;
      py += (y - py) * k;
      out.push(px, py);
      seg -= need;
      need = spacing;
    }
    need -= seg;
    px = x;
    py = y;
  }
  const lx = t[t.length - 2];
  const ly = t[t.length - 1];
  if (out.length < 2 || out[out.length - 2] !== lx || out[out.length - 1] !== ly) out.push(lx, ly);
  return out;
}

function die(ctx: GameContext, s: SnakeState, sn: Snake, by: Snake | null) {
  sn.alive = false;
  sn.respawnAt = s.now + RESPAWN_MS;
  sn.boosting = false;
  // Zerfällt zu Punkten entlang des Körpers – grosse Schlangen zu fetten Punkten.
  const r = bodyRadius(sn.mass);
  const pts = samples(sn, Math.max(10, r * 0.9));
  const count = pts.length / 2;
  const total = sn.mass * 0.85;
  const each = Math.max(1, Math.round((total / Math.max(1, count)) * 10) / 10);
  for (let i = 0; i < pts.length; i += 2) {
    const jx = (ctx.random() - 0.5) * r * 1.2;
    const jy = (ctx.random() - 0.5) * r * 1.2;
    s.food.push({ x: pts[i] + jx, y: pts[i + 1] + jy, v: each, c: Math.floor(ctx.random() * FOOD_COLORS) });
  }
  sn.trail = [];
  if (by && by.alive) {
    by.kills++;
    feedLine(s, `${sn.name} ist in ${by.name} gekracht`);
  } else feedLine(s, `${sn.name} ist an den Rand geknallt`);
}

function angleDiff(a: number, b: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Raster für Körperpunkte, damit Kollisionen schnell gehen. */
const CELL = 64;
type Grid = Map<number, { sn: Snake; x: number; y: number; r: number }[]>;
const cellKey = (x: number, y: number) => (Math.floor(x / CELL) + 1000) * 4096 + (Math.floor(y / CELL) + 1000);

function buildGrid(s: SnakeState): Grid {
  const grid: Grid = new Map();
  for (const sn of s.snakes) {
    if (!sn.alive) continue;
    const r = bodyRadius(sn.mass);
    const pts = samples(sn, Math.max(6, r * 0.5));
    for (let i = 0; i < pts.length; i += 2) {
      const k = cellKey(pts[i], pts[i + 1]);
      let list = grid.get(k);
      if (!list) grid.set(k, (list = []));
      list.push({ sn, x: pts[i], y: pts[i + 1], r });
    }
  }
  return grid;
}

function hits(grid: Grid, sn: Snake, x: number, y: number, r: number): Snake | null {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  for (let gx = cx - 1; gx <= cx + 1; gx++) {
    for (let gy = cy - 1; gy <= cy + 1; gy++) {
      const list = grid.get((gx + 1000) * 4096 + (gy + 1000));
      if (!list) continue;
      for (const p of list) {
        if (p.sn === sn) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < r * 0.8 + p.r * 0.8) return p.sn;
      }
    }
  }
  return null;
}

function botThink(ctx: GameContext, s: SnakeState, sn: Snake, grid: Grid) {
  const hx = sn.trail[0];
  const hy = sn.trail[1];
  const r = bodyRadius(sn.mass);
  // Gefahr voraus? Mehrere Richtungen abtasten und die sicherste nehmen.
  let food: Food | null = null;
  let fd = Infinity;
  for (const f of s.food) {
    const d = Math.abs(f.x - hx) + Math.abs(f.y - hy) - f.v * 25;
    if (d < fd) {
      fd = d;
      food = f;
    }
  }
  const want = food ? Math.atan2(food.y - hy, food.x - hx) : sn.angle;
  let bestA = want;
  let bestScore = -Infinity;
  for (const off of [0, -0.5, 0.5, -1, 1, -1.6, 1.6, -2.3, 2.3, Math.PI]) {
    const a = sn.angle + off;
    let free = 0;
    for (let k = 1; k <= 6; k++) {
      const px = hx + Math.cos(a) * k * (r + 18);
      const py = hy + Math.sin(a) * k * (r + 18);
      if (Math.hypot(px, py) > s.radius - r - 10 || hits(grid, sn, px, py, r)) break;
      free++;
    }
    const score = free * 4 - Math.abs(angleDiff(a, want)) * 1.5 + ctx.random() * 0.5;
    if (score > bestScore) {
      bestScore = score;
      bestA = a;
    }
  }
  sn.target = bestA;
  sn.wantBoost = Boolean(food && fd < 220 && food.v > 2 && sn.mass > 40 && ctx.random() < 0.3);
  sn.thinkAt = s.now + 120 + ctx.random() * 120;
}

export function step(ctx: GameContext, s: SnakeState, dt: number) {
  s.now = ctx.now();
  s.tick++;
  if (s.phase !== 'play') return;
  const sec = dt / 1000;
  let refresh = false;

  for (const sn of s.snakes) if (!sn.alive && sn.respawnAt > 0 && s.now >= sn.respawnAt) spawn(ctx, s, sn);

  const before = buildGrid(s);
  for (const sn of s.snakes) {
    if (!sn.alive) continue;
    if (sn.bot && s.now >= sn.thinkAt) botThink(ctx, s, sn, before);
    const frozen = !sn.bot && s.absent.includes(sn.id);
    if (frozen) {
      sn.boosting = false;
      continue;
    }
    const turn = turnRate(sn.mass) * sec;
    const diff = angleDiff(sn.angle, sn.target);
    sn.angle += Math.max(-turn, Math.min(turn, diff));
    sn.boosting = sn.wantBoost && sn.mass > BOOST_MIN;
    const v = sn.boosting ? BOOST_SPEED : BASE_SPEED;
    const hx = sn.trail[0] + Math.cos(sn.angle) * v * sec;
    const hy = sn.trail[1] + Math.sin(sn.angle) * v * sec;
    sn.trail.unshift(hx, hy);
    if (sn.boosting) {
      const cost = BOOST_COST * sec;
      sn.mass = Math.max(BOOST_MIN - 1, sn.mass - cost);
      sn.boostDebt += cost;
      if (sn.boostDebt >= 1.5) {
        const tx = sn.trail[sn.trail.length - 2];
        const ty = sn.trail[sn.trail.length - 1];
        s.food.push({ x: tx, y: ty, v: Math.round(sn.boostDebt * 10) / 10, c: Math.floor(ctx.random() * FOOD_COLORS) });
        sn.boostDebt = 0;
      }
    }
    trim(sn);
  }

  // Kollisionen nach allen Zügen: Kopf gegen fremden Körper oder Rand.
  const grid = buildGrid(s);
  const dead: { sn: Snake; by: Snake | null }[] = [];
  for (const sn of s.snakes) {
    if (!sn.alive) continue;
    const hx = sn.trail[0];
    const hy = sn.trail[1];
    const r = bodyRadius(sn.mass);
    if (Math.hypot(hx, hy) > s.radius - r * 0.5) {
      dead.push({ sn, by: null });
      continue;
    }
    const by = hits(grid, sn, hx, hy, r);
    if (by) dead.push({ sn, by });
  }
  for (const { sn, by } of dead) {
    if (!sn.alive) continue;
    die(ctx, s, sn, by);
    refresh = true;
  }

  // Fressen
  for (const sn of s.snakes) {
    if (!sn.alive) continue;
    const hx = sn.trail[0];
    const hy = sn.trail[1];
    const reach = bodyRadius(sn.mass) + 16;
    const reach2 = reach * reach;
    for (let i = s.food.length - 1; i >= 0; i--) {
      const f = s.food[i];
      const dx = f.x - hx;
      const dy = f.y - hy;
      if (dx * dx + dy * dy < reach2) {
        sn.mass = Math.min(MAX_MASS, sn.mass + f.v);
        s.food[i] = s.food[s.food.length - 1];
        s.food.pop();
      }
    }
    sn.best = Math.max(sn.best, Math.round(sn.mass));
  }

  // Nachschub und Obergrenze
  const cap = Math.max(400, s.foodTarget * 4);
  if (s.food.length > cap) s.food.splice(0, s.food.length - cap);
  let add = Math.min(20, s.foodTarget - s.food.length);
  while (add-- > 0) s.food.push(randomFood(ctx, s));
  if (refresh) ctx.refresh();
}

export const schlaengle: GameModule<SnakeState> = {
  meta: {
    id: 'schlaengle',
    name: 'Schlängle',
    tagline: 'Die Schlange folgt deiner Maus. Klick für Schub – und lass die anderen in dich reinkrachen.',
    description:
      'Schlangen-Arena für alle gleichzeitig (à la Slither.io): Deine Schlange folgt frei der Maus oder deinem Finger. Klick, Leertaste oder der Schub-Knopf machen dich schnell, kosten aber Länge. Wer mit dem Kopf in eine andere Schlange oder an den Rand fährt, zerfällt zu leuchtenden Punkten, die alle fressen können. Es zählt deine grösste Länge.',
    minPlayers: 1,
    maxPlayers: 16,
    durationMin: 3,
    version: '2.0.0',
    enabled: true,
    accent: '#a3e635',
    tags: ['Echtzeit', 'Arena', 'Solo'],
  },
  settingsFields: [
    { key: 'minutes', label: 'Spieldauer', type: 'number', min: 1, max: 6, unit: 'min' },
    { key: 'bots', label: 'Bot-Schlangen', type: 'number', min: 0, max: 6 },
  ],
  defaultSettings: { minutes: 3, bots: 4 },

  setup(ctx, players: GamePlayer[], settings: Settings) {
    const botCount = numberSetting(settings, 'bots', 4, 0, 6);
    const n = players.length + botCount;
    const radius = Math.round(Math.min(3200, 1100 + n * 160));
    const s: SnakeState = {
      phase: 'countdown',
      radius,
      snakes: [],
      food: [],
      foodTarget: Math.round((Math.PI * radius * radius) / 9000),
      deadline: null,
      durationMs: numberSetting(settings, 'minutes', 3, 1, 6) * 60_000,
      absent: [],
      feed: [],
      feedId: 0,
      tick: 0,
      now: ctx.now(),
    };
    const make = (id: string, name: string, color: string, avatar: string, bot: boolean): Snake => ({
      id, name, color, avatar, bot, trail: [], angle: 0, target: 0, boosting: false, wantBoost: false, boostDebt: 0,
      mass: START_MASS, alive: false, respawnAt: 0, best: START_MASS, kills: 0, thinkAt: 0,
    });
    for (const p of players) s.snakes.push(make(p.id, p.name, p.color, p.avatar, false));
    for (let i = 0; i < botCount; i++) s.snakes.push(make(`bot-${i + 1}`, BOT_NAMES[i % BOT_NAMES.length], BOT_COLORS[i % BOT_COLORS.length], 'drache', true));
    for (const sn of s.snakes) spawn(ctx, s, sn);
    for (let i = 0; i < s.foodTarget; i++) s.food.push(randomFood(ctx, s));
    s.deadline = ctx.setTimer('phase', COUNTDOWN_MS);
    return s;
  },

  onAction() {},

  onInput(_ctx, s, playerId, raw) {
    if (!isRecord(raw)) return;
    const sn = s.snakes.find((x) => x.id === playerId);
    if (!sn) return;
    if (raw.t === 'aim') {
      const a = raw.a === null ? NaN : Number(raw.a);
      if (Number.isFinite(a)) sn.target = a;
      if (typeof raw.b === 'boolean') sn.wantBoost = raw.b;
    } else if (raw.t === 'boost') {
      sn.wantBoost = raw.on === true;
    }
  },

  tickMs: TICK_MS,
  onTick(ctx, s, dt) {
    step(ctx, s, dt);
  },

  frame(s, playerId) {
    if (s.phase === 'over') return null;
    let focus = playerId ? s.snakes.find((x) => x.id === playerId) : undefined;
    if (!focus || (!focus.alive && !playerId)) focus = [...s.snakes].filter((x) => x.alive).sort((a, b) => b.mass - a.mass)[0];
    const fx = focus?.alive ? focus.trail[0] : 0;
    const fy = focus?.alive ? focus.trail[1] : 0;
    const reach = viewWidth(bodyRadius(focus?.mass ?? START_MASS)) * 0.65;
    // Pro Schlange: Index, Radius·10, Schub, dann Punkte (x, y) …
    const snakes: number[][] = [];
    s.snakes.forEach((sn, i) => {
      if (!sn.alive) return;
      const r = bodyRadius(sn.mass);
      const pts = samples(sn, Math.max(7, r * 0.55));
      let near = false;
      for (let k = 0; k < pts.length; k += 6) {
        if (Math.abs(pts[k] - fx) < reach + r && Math.abs(pts[k + 1] - fy) < reach + r) {
          near = true;
          break;
        }
      }
      if (!near) return;
      const row = [i, Math.round(r * 10), sn.boosting ? 1 : 0];
      for (const p of pts) row.push(Math.round(p));
      snakes.push(row);
    });
    // Futter nur jeden zweiten Takt – es bewegt sich ja nicht.
    let food: number[] | undefined;
    if (s.tick % 2 === 0) {
      food = [];
      for (const f of s.food) {
        if (Math.abs(f.x - fx) < reach && Math.abs(f.y - fy) < reach) food.push(Math.round(f.x), Math.round(f.y), Math.round(f.v * 10) / 10, f.c);
      }
    }
    const me = playerId ? s.snakes.find((x) => x.id === playerId) : undefined;
    return {
      t: s.now,
      f: focus ? s.snakes.indexOf(focus) : -1,
      s: snakes,
      food,
      me: me ? { alive: me.alive, mass: Math.round(me.mass), respawnAt: me.respawnAt, canBoost: me.mass > BOOST_MIN } : null,
      // Kleine Karte: Köpfe aller lebenden Schlangen
      // Aktuelle Längen aller Schlangen für die Rangliste
      l: s.snakes.map((sn) => (sn.alive ? Math.round(sn.mass) : 0)),
      map: s.snakes.flatMap((sn, i) => (sn.alive ? [i, Math.round(sn.trail[0]), Math.round(sn.trail[1])] : [])),
    };
  },

  onTimer(ctx, s, id) {
    if (id !== 'phase') return;
    if (s.phase === 'countdown') {
      s.phase = 'play';
      s.now = ctx.now();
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
      radius: s.radius,
      meIndex: playerId ? s.snakes.findIndex((x) => x.id === playerId) : -1,
      snakes: s.snakes.map((x) => ({ id: x.id, name: x.name, color: x.color, avatar: x.avatar, bot: x.bot, best: x.best, kills: x.kills, alive: x.alive, len: Math.round(x.mass) })),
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

export default schlaengle;
