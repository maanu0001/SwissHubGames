import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord, numberSetting } from '../../packages/shared/src/game-sdk.ts';

/**
 * Fondue.io – alle sind Käsekugeln im Caquelon. Brotwürfel fressen, wachsen,
 * kleinere Kugeln schlucken, grösseren ausweichen. Wer am Ende die grösste
 * Masse erreicht hat, gewinnt.
 *
 * Läuft in Echtzeit: Der Server rechnet 20-mal pro Sekunde und schickt jedem
 * Browser nur, was in seiner Nähe liegt.
 */

export const START_MASS = 20;
const TICK_MS = 50;
const COUNTDOWN_MS = 3000;
const RESPAWN_MS = 3000;
const BOOST_MS = 380;
const BOOST_COOLDOWN_MS = 2200;
const EAT_RATIO = 1.2;
const MAX_MASS = 6000;

export const radius = (mass: number) => 6 * Math.sqrt(mass);
export const speed = (mass: number) => 480 * Math.pow(mass, -0.25);
/** Sichtweite in Weltpunkten (Breite), wächst mit der Grösse. */
export const viewWidth = (r: number) => 1100 + r * 4;

export interface Blob {
  id: string;
  name: string;
  color: string;
  avatar: string;
  bot: boolean;
  x: number;
  y: number;
  mass: number;
  dx: number;
  dy: number;
  alive: boolean;
  respawnAt: number;
  boostUntil: number;
  boostReady: number;
  best: number;
  kills: number;
  /** Bot: wann neu entscheiden. */
  thinkAt: number;
}

export interface Pellet {
  x: number;
  y: number;
  /** 0 = Brotwürfel (1), 1 = Kartoffel (2), 2 = Cornichon (4) */
  k: number;
}

export interface FondueState {
  phase: 'countdown' | 'playing' | 'over';
  size: number;
  blobs: Blob[];
  pellets: Pellet[];
  deadline: number | null;
  durationMs: number;
  absent: PlayerId[];
  feed: { id: number; text: string }[];
  feedId: number;
  now: number;
}

const BOT_NAMES = ['Raclette-Bot', 'Gruyère-Bot', 'Emmentaler-Bot', 'Appenzeller-Bot', 'Tilsiter-Bot', 'Sbrinz-Bot', 'Vacherin-Bot', 'Tête-de-Moine-Bot'];
const BOT_COLORS = ['#ffd166', '#f4a261', '#e9c46a', '#f7b267', '#ffe066', '#f6bd60', '#fcbf49', '#eec170'];
const BOT_AVATARS = ['kaese', 'roboter', 'kaese', 'roboter', 'kaese', 'roboter', 'kaese', 'roboter'];
const PELLET_VALUE = [1, 2, 4];

function pelletValue(p: Pellet) {
  return PELLET_VALUE[p.k] ?? 1;
}

function randomPellet(ctx: GameContext, size: number): Pellet {
  const roll = ctx.random();
  return { x: 20 + ctx.random() * (size - 40), y: 20 + ctx.random() * (size - 40), k: roll < 0.04 ? 2 : roll < 0.2 ? 1 : 0 };
}

/** Freier Platz: möglichst weit weg von grossen Kugeln. */
function spawnPoint(ctx: GameContext, s: FondueState) {
  let best = { x: s.size / 2, y: s.size / 2, d: -1 };
  for (let i = 0; i < 12; i++) {
    const x = 80 + ctx.random() * (s.size - 160);
    const y = 80 + ctx.random() * (s.size - 160);
    let d = Infinity;
    for (const b of s.blobs) if (b.alive) d = Math.min(d, Math.hypot(b.x - x, b.y - y) - radius(b.mass));
    if (d > best.d) best = { x, y, d };
  }
  return best;
}

function feed(s: FondueState, text: string) {
  s.feed.push({ id: ++s.feedId, text });
  if (s.feed.length > 8) s.feed.splice(0, s.feed.length - 8);
}

function botThink(ctx: GameContext, s: FondueState, b: Blob) {
  const r = radius(b.mass);
  let threat: Blob | null = null;
  let threatD = Infinity;
  let prey: Blob | null = null;
  let preyD = Infinity;
  for (const o of s.blobs) {
    if (o === b || !o.alive) continue;
    const d = Math.hypot(o.x - b.x, o.y - b.y);
    if (o.mass >= b.mass * EAT_RATIO && d < 260 + radius(o.mass) + r && d < threatD) {
      threat = o;
      threatD = d;
    }
    if (b.mass >= o.mass * EAT_RATIO && d < 420 + r && d < preyD) {
      prey = o;
      preyD = d;
    }
  }
  let tx = 0;
  let ty = 0;
  if (threat) {
    tx = b.x - threat.x;
    ty = b.y - threat.y;
    // Nicht in die Wand fliehen
    if (b.x < 120) tx += 200;
    if (b.x > s.size - 120) tx -= 200;
    if (b.y < 120) ty += 200;
    if (b.y > s.size - 120) ty -= 200;
    if (threatD < radius(threat.mass) + r + 60 && s.now >= b.boostReady && b.mass > 40) boost(s, b);
  } else if (prey && ctx.random() < 0.85) {
    tx = prey.x - b.x;
    ty = prey.y - b.y;
    if (preyD < r + 90 && s.now >= b.boostReady && b.mass > 60 && ctx.random() < 0.3) boost(s, b);
  } else {
    let near: Pellet | null = null;
    let nd = Infinity;
    for (const p of s.pellets) {
      const d = Math.abs(p.x - b.x) + Math.abs(p.y - b.y) - pelletValue(p) * 30;
      if (d < nd) {
        nd = d;
        near = p;
      }
    }
    if (near) {
      tx = near.x - b.x;
      ty = near.y - b.y;
    }
  }
  const len = Math.hypot(tx, ty) || 1;
  b.dx = tx / len;
  b.dy = ty / len;
  b.thinkAt = s.now + 180 + ctx.random() * 160;
}

function boost(s: FondueState, b: Blob) {
  if (s.now < b.boostReady || b.mass < 30) return false;
  b.mass *= 0.94;
  b.boostUntil = s.now + BOOST_MS;
  b.boostReady = s.now + BOOST_COOLDOWN_MS;
  return true;
}

function respawn(ctx: GameContext, s: FondueState, b: Blob) {
  const p = spawnPoint(ctx, s);
  b.x = p.x;
  b.y = p.y;
  b.mass = START_MASS;
  b.alive = true;
  b.dx = 0;
  b.dy = 0;
}

export function step(ctx: GameContext, s: FondueState, dt: number) {
  s.now = ctx.now();
  if (s.phase !== 'playing') return;
  const sec = dt / 1000;
  let refresh = false;

  for (const b of s.blobs) {
    if (!b.alive) {
      if (s.now >= b.respawnAt) respawn(ctx, s, b);
      continue;
    }
    if (b.bot && s.now >= b.thinkAt) botThink(ctx, s, b);
    const frozen = !b.bot && s.absent.includes(b.id);
    const mag = frozen ? 0 : Math.min(1, Math.hypot(b.dx, b.dy));
    const boostFactor = s.now < b.boostUntil ? 2.6 : 1;
    const v = speed(b.mass) * mag * boostFactor;
    const len = Math.hypot(b.dx, b.dy) || 1;
    const r = radius(b.mass);
    b.x = Math.min(s.size - r * 0.5, Math.max(r * 0.5, b.x + (b.dx / len) * v * sec));
    b.y = Math.min(s.size - r * 0.5, Math.max(r * 0.5, b.y + (b.dy / len) * v * sec));
    // Grosse schmelzen langsam – sonst wird es nie wieder spannend.
    if (b.mass > 120) b.mass -= b.mass * 0.0025 * sec;
  }

  // Brot fressen
  for (const b of s.blobs) {
    if (!b.alive) continue;
    const r = radius(b.mass);
    const r2 = r * r;
    for (let i = 0; i < s.pellets.length; i++) {
      const p = s.pellets[i];
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      if (dx * dx + dy * dy < r2) {
        b.mass = Math.min(MAX_MASS, b.mass + pelletValue(p));
        s.pellets[i] = randomPellet(ctx, s.size);
      }
    }
  }

  // Kugeln schlucken
  const alive = s.blobs.filter((b) => b.alive).sort((a, b) => b.mass - a.mass);
  for (const big of alive) {
    if (!big.alive) continue;
    const rb = radius(big.mass);
    for (const small of alive) {
      if (small === big || !small.alive || big.mass < small.mass * EAT_RATIO) continue;
      const d = Math.hypot(small.x - big.x, small.y - big.y);
      if (d < rb - radius(small.mass) * 0.4) {
        big.mass = Math.min(MAX_MASS, big.mass + small.mass * 0.85);
        big.kills += 1;
        small.alive = false;
        small.respawnAt = s.now + RESPAWN_MS;
        feed(s, `${big.name} hat ${small.name} geschluckt`);
        refresh = true;
      }
    }
  }

  for (const b of s.blobs) b.best = Math.max(b.best, Math.round(b.mass));
  if (refresh) ctx.refresh();
}

export const fondue: GameModule<FondueState> = {
  meta: {
    id: 'fondue',
    name: 'Fondue.io',
    tagline: 'Du bist eine Käsekugel. Friss Brot, schluck die Kleinen, flieh vor den Grossen.',
    description:
      'Echtzeit-Arena im Caquelon: Steuere deine Käsekugel mit Maus oder Finger, sammle Brotwürfel und schluck kleinere Kugeln. Mit Schwung (Leertaste oder Knopf) machst du einen Satz nach vorn. Am Ende zählt die grösste Masse, die du erreicht hast.',
    minPlayers: 1,
    maxPlayers: 24,
    durationMin: 4,
    version: '1.0.0',
    enabled: true,
    accent: '#f6bd60',
    tags: ['Echtzeit', 'Action', 'Arena'],
  },
  settingsFields: [
    { key: 'minutes', label: 'Spieldauer', type: 'number', min: 1, max: 8, unit: 'min' },
    { key: 'bots', label: 'Käse-Bots', type: 'number', min: 0, max: 8, hint: 'Computer-Gegner, damit die Arena lebt.' },
  ],
  defaultSettings: { minutes: 3, bots: 4 },

  setup(ctx, players: GamePlayer[], settings: Settings) {
    const botCount = numberSetting(settings, 'bots', 4, 0, 8);
    const total = players.length + botCount;
    const size = Math.round(Math.min(4400, Math.max(1800, 1400 + 260 * total)));
    const s: FondueState = {
      phase: 'countdown',
      size,
      blobs: [],
      pellets: [],
      deadline: null,
      durationMs: numberSetting(settings, 'minutes', 3, 1, 8) * 60_000,
      absent: [],
      feed: [],
      feedId: 0,
      now: ctx.now(),
    };
    const make = (id: string, name: string, color: string, avatar: string, bot: boolean): Blob => ({
      id, name, color, avatar, bot, x: 0, y: 0, mass: START_MASS, dx: 0, dy: 0, alive: true,
      respawnAt: 0, boostUntil: 0, boostReady: 0, best: START_MASS, kills: 0, thinkAt: 0,
    });
    for (const p of players) s.blobs.push(make(p.id, p.name, p.color, p.avatar, false));
    for (let i = 0; i < botCount; i++) s.blobs.push(make(`bot-${i + 1}`, BOT_NAMES[i % BOT_NAMES.length], BOT_COLORS[i % BOT_COLORS.length], BOT_AVATARS[i % BOT_AVATARS.length], true));
    for (const b of s.blobs) {
      const p = spawnPoint(ctx, s);
      b.x = p.x;
      b.y = p.y;
    }
    const count = Math.round(Math.min(700, (size * size) / 9000));
    for (let i = 0; i < count; i++) s.pellets.push(randomPellet(ctx, size));
    s.deadline = ctx.setTimer('phase', COUNTDOWN_MS);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw)) return;
    if (raw.type === 'boost' && s.phase === 'playing') {
      const b = s.blobs.find((x) => x.id === playerId);
      if (b?.alive) {
        s.now = ctx.now();
        boost(s, b);
      }
    }
  },

  onInput(ctx, s, playerId, raw) {
    if (!isRecord(raw)) return;
    const b = s.blobs.find((x) => x.id === playerId);
    if (!b) return;
    if (raw.t === 'aim') {
      const dx = Number(raw.x);
      const dy = Number(raw.y);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      const len = Math.hypot(dx, dy);
      const k = len > 1 ? 1 / len : 1;
      b.dx = dx * k;
      b.dy = dy * k;
    } else if (raw.t === 'boost' && s.phase === 'playing' && b.alive) {
      s.now = ctx.now();
      if (boost(s, b)) ctx.refresh();
    }
  },

  tickMs: TICK_MS,
  onTick(ctx, s, dt) {
    step(ctx, s, dt);
  },

  frame(s, playerId) {
    if (s.phase === 'over') return null;
    let focus = playerId ? s.blobs.find((b) => b.id === playerId) : undefined;
    if (!focus || (!focus.alive && !playerId)) focus = [...s.blobs].filter((b) => b.alive).sort((a, b) => b.mass - a.mass)[0];
    const fx = focus?.x ?? s.size / 2;
    const fy = focus?.y ?? s.size / 2;
    const reach = viewWidth(radius(focus?.mass ?? START_MASS)) * 0.62;
    const pellets: number[] = [];
    for (const p of s.pellets) {
      if (Math.abs(p.x - fx) < reach && Math.abs(p.y - fy) < reach) pellets.push(Math.round(p.x), Math.round(p.y), p.k);
    }
    const blobs: number[] = [];
    s.blobs.forEach((b, i) => {
      if (b.alive) blobs.push(i, Math.round(b.x), Math.round(b.y), Math.round(b.mass * 10) / 10, s.now < b.boostUntil ? 1 : 0);
    });
    const me = playerId ? s.blobs.find((b) => b.id === playerId) : undefined;
    return {
      t: s.now,
      f: focus ? s.blobs.indexOf(focus) : -1,
      b: blobs,
      p: pellets,
      me: me ? { alive: me.alive, respawnAt: me.respawnAt, boostReady: me.boostReady, mass: Math.round(me.mass) } : null,
    };
  },

  onTimer(ctx, s, id) {
    if (id !== 'phase') return;
    if (s.phase === 'countdown') {
      s.phase = 'playing';
      s.now = ctx.now();
      s.deadline = ctx.setTimer('phase', s.durationMs);
    } else if (s.phase === 'playing') {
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
      size: s.size,
      meIndex: playerId ? s.blobs.findIndex((b) => b.id === playerId) : -1,
      blobs: s.blobs.map((b) => ({ id: b.id, name: b.name, color: b.color, avatar: b.avatar, bot: b.bot, best: b.best, kills: b.kills, mass: Math.round(b.mass), alive: b.alive })),
      feed: s.feed,
    };
  },

  isOver(s) {
    return s.phase === 'over';
  },

  results(s) {
    return s.blobs.filter((b) => !b.bot).map((b) => ({ playerId: b.id, points: b.best }));
  },
};

export default fondue;
