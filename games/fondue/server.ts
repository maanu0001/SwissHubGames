import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord, numberSetting } from '../../packages/shared/src/game-sdk.ts';

/**
 * Fondue.io – alle sind flüssiger Käse im Caquelon (à la Agar.io). Brot
 * fressen, wachsen, kleinere Käse schlucken, grösseren ausweichen. Mit der
 * Leertaste teilt sich dein Käse: Jede Hälfte schiesst Richtung Zeiger –
 * so erwischst du Fliehende, bist aber selbst verletzlicher. Nach einer
 * Weile fliessen deine Teile wieder zusammen.
 *
 * Läuft in Echtzeit: Der Server rechnet 20-mal pro Sekunde und schickt jedem
 * Browser nur, was in seiner Nähe liegt.
 */

export const START_MASS = 20;
const TICK_MS = 50;
const COUNTDOWN_MS = 3000;
const RESPAWN_MS = 3000;
const EAT_RATIO = 1.25;
const MAX_CELL_MASS = 6000;
/** Höchstens so viele Teile pro Spieler. */
export const MAX_CELLS = 16;
/** Ab dieser Masse kann sich ein Teil teilen. */
export const SPLIT_MIN = 36;
const SPLIT_SPEED = 900;
/** Bremsweg des Teil-Schusses (pro Sekunde verbleibender Anteil). */
const SPLIT_DECAY = 0.04;
const SPLIT_COOLDOWN_MS = 350;
/** Wann Teile wieder zusammenfliessen dürfen. */
/** Füttern (W): Teile ab dieser Masse spucken einen Klecks aus. */
export const FEED_MIN = 32;
export const FEED_COST = 14;
export const FEED_MASS = 12;
const FEED_SPEED = 780;
const FEED_COOLDOWN_MS = 90;
/** Ausgespuckte Kleckse verschwinden nach dieser Zeit wieder (sonst füllt sich die Arena). */
const FEED_TTL_MS = 45_000;
export const mergeDelay = (mass: number) => 9000 + mass * 25;

export const radius = (mass: number) => 6 * Math.sqrt(mass);
export const speed = (mass: number) => 480 * Math.pow(mass, -0.25);
/** Sichtweite in Weltpunkten (Breite), wächst mit der Grösse. */
export const viewWidth = (r: number) => 1100 + r * 4;

export interface Cell {
  /** Eindeutig im Spiel, damit der Browser Teile weich nachführen kann. */
  id: number;
  x: number;
  y: number;
  mass: number;
  /** Schwung nach dem Teilen. */
  vx: number;
  vy: number;
  /** Ab dann darf dieser Teil mit Geschwistern verschmelzen. */
  mergeAt: number;
}

export interface Blob {
  id: string;
  name: string;
  color: string;
  avatar: string;
  bot: boolean;
  cells: Cell[];
  /** Richtung zum Zeiger, Länge 0..1 (Abstand vom Zentrum). */
  dx: number;
  dy: number;
  alive: boolean;
  respawnAt: number;
  splitReady: number;
  feedReady: number;
  best: number;
  kills: number;
  /** Bot: wann neu entscheiden. */
  thinkAt: number;
}

/** Ausgespuckter Käse (W) – alle dürfen ihn fressen. */
export interface Glob {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  mass: number;
  /** Index des Spielers, der ihn ausgespuckt hat (Farbe). */
  owner: number;
  born: number;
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
  globs: Glob[];
  deadline: number | null;
  durationMs: number;
  absent: PlayerId[];
  feed: { id: number; text: string }[];
  feedId: number;
  cellId: number;
  now: number;
}

const BOT_NAMES = ['Raclette-Bot', 'Gruyère-Bot', 'Emmentaler-Bot', 'Appenzeller-Bot', 'Tilsiter-Bot', 'Sbrinz-Bot', 'Vacherin-Bot', 'Tête-de-Moine-Bot'];
const BOT_COLORS = ['#ffd166', '#f4a261', '#e9c46a', '#f7b267', '#ffe066', '#f6bd60', '#fcbf49', '#eec170'];
const BOT_AVATARS = ['kaese', 'roboter', 'kaese', 'roboter', 'kaese', 'roboter', 'kaese', 'roboter'];
const PELLET_VALUE = [1, 2, 4];

function pelletValue(p: Pellet) {
  return PELLET_VALUE[p.k] ?? 1;
}

export function totalMass(b: Blob) {
  let m = 0;
  for (const c of b.cells) m += c.mass;
  return m;
}

/** Schwerpunkt aller Teile. */
export function centroid(b: Blob) {
  let x = 0;
  let y = 0;
  let m = 0;
  for (const c of b.cells) {
    x += c.x * c.mass;
    y += c.y * c.mass;
    m += c.mass;
  }
  return m > 0 ? { x: x / m, y: y / m } : { x: 0, y: 0 };
}

function randomPellet(ctx: GameContext, size: number): Pellet {
  const roll = ctx.random();
  return { x: 20 + ctx.random() * (size - 40), y: 20 + ctx.random() * (size - 40), k: roll < 0.04 ? 2 : roll < 0.2 ? 1 : 0 };
}

/** Freier Platz: möglichst weit weg von grossen Käsen. */
function spawnPoint(ctx: GameContext, s: FondueState) {
  let best = { x: s.size / 2, y: s.size / 2, d: -1 };
  for (let i = 0; i < 12; i++) {
    const x = 80 + ctx.random() * (s.size - 160);
    const y = 80 + ctx.random() * (s.size - 160);
    let d = Infinity;
    for (const b of s.blobs) for (const c of b.cells) d = Math.min(d, Math.hypot(c.x - x, c.y - y) - radius(c.mass));
    if (d > best.d) best = { x, y, d };
  }
  return best;
}

function feed(s: FondueState, text: string) {
  s.feed.push({ id: ++s.feedId, text });
  if (s.feed.length > 8) s.feed.splice(0, s.feed.length - 8);
}

function newCell(s: FondueState, x: number, y: number, mass: number): Cell {
  return { id: ++s.cellId, x, y, mass, vx: 0, vy: 0, mergeAt: 0 };
}

/**
 * Teilt jeden Teil, der gross genug ist. Die neue Hälfte schiesst in
 * Zeigerrichtung los.
 */
export function split(s: FondueState, b: Blob): boolean {
  if (!b.alive || s.now < b.splitReady || b.cells.length >= MAX_CELLS) return false;
  let len = Math.hypot(b.dx, b.dy);
  let ux = b.dx;
  let uy = b.dy;
  if (len < 0.01) {
    ux = 1;
    uy = 0;
    len = 1;
  }
  ux /= len;
  uy /= len;
  const born: Cell[] = [];
  for (const c of [...b.cells].sort((p, q) => q.mass - p.mass)) {
    if (b.cells.length + born.length >= MAX_CELLS) break;
    if (c.mass < SPLIT_MIN) continue;
    const half = c.mass / 2;
    c.mass = half;
    const r = radius(half);
    const n = newCell(s, c.x + ux * r * 0.5, c.y + uy * r * 0.5, half);
    n.vx = ux * SPLIT_SPEED;
    n.vy = uy * SPLIT_SPEED;
    c.mergeAt = n.mergeAt = s.now + mergeDelay(half * 2);
    born.push(n);
  }
  if (!born.length) return false;
  b.cells.push(...born);
  b.splitReady = s.now + SPLIT_COOLDOWN_MS;
  return true;
}

/** W: Jeder grosse Teil spuckt einen Klecks Käse in Zeigerrichtung. */
export function feedMass(s: FondueState, b: Blob): boolean {
  if (!b.alive || s.now < b.feedReady) return false;
  let ux = b.dx;
  let uy = b.dy;
  const len = Math.hypot(ux, uy);
  if (len < 0.01) {
    ux = 1;
    uy = 0;
  } else {
    ux /= len;
    uy /= len;
  }
  const owner = s.blobs.indexOf(b);
  let fed = false;
  for (const c of b.cells) {
    if (c.mass < FEED_MIN) continue;
    c.mass -= FEED_COST;
    const r = radius(c.mass);
    // Leicht gestreut, wie bei Agar.io
    const spread = ((s.cellId % 7) - 3) * 0.02;
    const vx = ux * Math.cos(spread) - uy * Math.sin(spread);
    const vy = ux * Math.sin(spread) + uy * Math.cos(spread);
    s.globs.push({ id: ++s.cellId, x: c.x + vx * (r + 14), y: c.y + vy * (r + 14), vx: vx * FEED_SPEED, vy: vy * FEED_SPEED, mass: FEED_MASS, owner, born: s.now });
    fed = true;
  }
  if (fed) b.feedReady = s.now + FEED_COOLDOWN_MS;
  return fed;
}

function botThink(ctx: GameContext, s: FondueState, b: Blob) {
  const main = [...b.cells].sort((p, q) => q.mass - p.mass)[0];
  if (!main) return;
  const r = radius(main.mass);
  let threat: Cell | null = null;
  let threatD = Infinity;
  let prey: Cell | null = null;
  let preyD = Infinity;
  for (const o of s.blobs) {
    if (o === b || !o.alive) continue;
    for (const c of o.cells) {
      const d = Math.hypot(c.x - main.x, c.y - main.y);
      if (c.mass >= main.mass * EAT_RATIO && d < 260 + radius(c.mass) + r && d < threatD) {
        threat = c;
        threatD = d;
      }
      if (main.mass >= c.mass * EAT_RATIO && d < 420 + r && d < preyD) {
        prey = c;
        preyD = d;
      }
    }
  }
  let tx = 0;
  let ty = 0;
  if (threat) {
    tx = main.x - threat.x;
    ty = main.y - threat.y;
    // Nicht in die Wand fliehen
    if (main.x < 120) tx += 200;
    if (main.x > s.size - 120) tx -= 200;
    if (main.y < 120) ty += 200;
    if (main.y > s.size - 120) ty -= 200;
  } else if (prey && ctx.random() < 0.85) {
    tx = prey.x - main.x;
    ty = prey.y - main.y;
    // Teilen, wenn die halbe Masse noch reicht und die Beute nah ist
    const len = Math.hypot(tx, ty) || 1;
    b.dx = tx / len;
    b.dy = ty / len;
    if (preyD < r + 260 && main.mass / 2 >= prey.mass * EAT_RATIO && b.cells.length < 4 && ctx.random() < 0.35) split(s, b);
  } else {
    let near: Pellet | null = null;
    let nd = Infinity;
    for (const p of s.pellets) {
      const d = Math.abs(p.x - main.x) + Math.abs(p.y - main.y) - pelletValue(p) * 30;
      if (d < nd) {
        nd = d;
        near = p;
      }
    }
    if (near) {
      tx = near.x - main.x;
      ty = near.y - main.y;
    }
  }
  const len = Math.hypot(tx, ty) || 1;
  b.dx = tx / len;
  b.dy = ty / len;
  b.thinkAt = s.now + 180 + ctx.random() * 160;
}

function respawn(ctx: GameContext, s: FondueState, b: Blob) {
  const p = spawnPoint(ctx, s);
  b.cells = [newCell(s, p.x, p.y, START_MASS)];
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
    const center = centroid(b);
    // Ziel wie bei Agar.io: Alle Teile laufen auf den Zeiger zu.
    const tx = center.x + b.dx * 420;
    const ty = center.y + b.dy * 420;
    for (const c of b.cells) {
      const r = radius(c.mass);
      const mx = tx - c.x;
      const my = ty - c.y;
      const dist = Math.hypot(mx, my) || 1;
      const slow = Math.min(1, dist / Math.max(20, r));
      const v = speed(c.mass) * mag * slow;
      c.x += (mx / dist) * v * sec + c.vx * sec;
      c.y += (my / dist) * v * sec + c.vy * sec;
      // Zusammenhalt: Teile fliessen langsam zur Mitte, auch ohne Steuern.
      if (b.cells.length > 1) {
        const cx = center.x - c.x;
        const cy = center.y - c.y;
        const cd = Math.hypot(cx, cy);
        if (cd > 1) {
          const pull = speed(c.mass) * (s.now >= c.mergeAt ? 0.45 : 0.12) * Math.min(1, cd / Math.max(20, r));
          c.x += (cx / cd) * pull * sec;
          c.y += (cy / cd) * pull * sec;
        }
      }
      const decay = Math.pow(SPLIT_DECAY, sec);
      c.vx *= decay;
      c.vy *= decay;
      if (Math.abs(c.vx) < 2) c.vx = 0;
      if (Math.abs(c.vy) < 2) c.vy = 0;
      c.x = Math.min(s.size - r * 0.5, Math.max(r * 0.5, c.x));
      c.y = Math.min(s.size - r * 0.5, Math.max(r * 0.5, c.y));
      // Grosse schmelzen langsam – sonst wird es nie wieder spannend.
      if (c.mass > 120) c.mass -= c.mass * 0.0025 * sec;
    }

    // Eigene Teile: abstossen, bis sie verschmelzen dürfen – dann zusammenfliessen.
    for (let i = 0; i < b.cells.length; i++) {
      for (let j = i + 1; j < b.cells.length; j++) {
        const a = b.cells[i];
        const c = b.cells[j];
        const ra = radius(a.mass);
        const rc = radius(c.mass);
        let dx = c.x - a.x;
        let dy = c.y - a.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const canMerge = s.now >= a.mergeAt && s.now >= c.mergeAt;
        if (canMerge) {
          if (d < Math.max(ra, rc) * 0.9) {
            const [big, small] = a.mass >= c.mass ? [a, c] : [c, a];
            big.mass = Math.min(MAX_CELL_MASS, big.mass + small.mass);
            small.mass = 0;
          }
          continue;
        }
        const overlap = ra + rc - d;
        if (overlap > 0 && !a.vx && !a.vy && !c.vx && !c.vy) {
          dx /= d;
          dy /= d;
          const push = overlap * 0.5;
          const total = a.mass + c.mass;
          a.x -= dx * push * (c.mass / total);
          a.y -= dy * push * (c.mass / total);
          c.x += dx * push * (a.mass / total);
          c.y += dy * push * (a.mass / total);
        }
      }
    }
    b.cells = b.cells.filter((c) => c.mass > 0);
  }

  // Ausgespuckter Käse gleitet aus und bleibt liegen
  for (const g of s.globs) {
    if (!g.vx && !g.vy) continue;
    g.x = Math.min(s.size - 10, Math.max(10, g.x + g.vx * sec));
    g.y = Math.min(s.size - 10, Math.max(10, g.y + g.vy * sec));
    const decay = Math.pow(0.004, sec);
    g.vx *= decay;
    g.vy *= decay;
    if (Math.hypot(g.vx, g.vy) < 12) g.vx = g.vy = 0;
  }
  if (s.globs.length) {
    s.globs = s.globs.filter((g) => s.now - g.born < FEED_TTL_MS);
    for (const [bi, b] of s.blobs.entries()) {
      if (!b.alive) continue;
      for (const c of b.cells) {
        if (c.mass < FEED_MASS * 1.1) continue;
        const r = radius(c.mass);
        for (const g of s.globs) {
          if (g.mass <= 0) continue;
          // Eigene Kleckse erst nach kurzer Zeit wieder fressbar – sonst schluckt man sie sofort.
          if (g.owner === bi && s.now - g.born < 700) continue;
          if (Math.hypot(g.x - c.x, g.y - c.y) < r) {
            c.mass = Math.min(MAX_CELL_MASS, c.mass + g.mass);
            g.mass = 0;
          }
        }
      }
    }
    s.globs = s.globs.filter((g) => g.mass > 0);
  }

  // Brot fressen
  for (const b of s.blobs) {
    if (!b.alive) continue;
    for (const c of b.cells) {
      const r = radius(c.mass);
      const r2 = r * r;
      for (let i = 0; i < s.pellets.length; i++) {
        const p = s.pellets[i];
        const dx = p.x - c.x;
        const dy = p.y - c.y;
        if (dx * dx + dy * dy < r2) {
          c.mass = Math.min(MAX_CELL_MASS, c.mass + pelletValue(p));
          s.pellets[i] = randomPellet(ctx, s.size);
        }
      }
    }
  }

  // Käse schlucken (nur fremde Teile)
  const all: { owner: Blob; cell: Cell }[] = [];
  for (const b of s.blobs) if (b.alive) for (const c of b.cells) all.push({ owner: b, cell: c });
  all.sort((p, q) => q.cell.mass - p.cell.mass);
  for (const big of all) {
    if (big.cell.mass <= 0) continue;
    const rb = radius(big.cell.mass);
    for (const small of all) {
      if (small.owner === big.owner || small.cell.mass <= 0 || big.cell.mass < small.cell.mass * EAT_RATIO) continue;
      const d = Math.hypot(small.cell.x - big.cell.x, small.cell.y - big.cell.y);
      if (d < rb - radius(small.cell.mass) * 0.4) {
        big.cell.mass = Math.min(MAX_CELL_MASS, big.cell.mass + small.cell.mass * 0.9);
        small.cell.mass = 0;
        small.owner.cells = small.owner.cells.filter((c) => c.mass > 0);
        if (small.owner.cells.length === 0) {
          small.owner.alive = false;
          small.owner.respawnAt = s.now + RESPAWN_MS;
          big.owner.kills += 1;
          feed(s, `${big.owner.name} hat ${small.owner.name} geschluckt`);
          refresh = true;
        }
      }
    }
  }

  for (const b of s.blobs) if (b.alive) b.best = Math.max(b.best, Math.round(totalMass(b)));
  if (refresh) ctx.refresh();
}

export const fondue: GameModule<FondueState> = {
  meta: {
    id: 'fondue',
    name: 'Fondue.io',
    tagline: 'Du bist flüssiger Käse. Friss Brot, teil dich, schluck die Kleinen.',
    description:
      'Echtzeit-Arena im Caquelon (à la Agar.io): Steuere deinen Käse mit Maus oder Finger, sammle Brotwürfel und schluck kleinere Käse. Mit der Leertaste teilst du dich – die Hälfte schiesst nach vorn und schnappt sich Fliehende. Mit W spuckst du Käse aus, um Teamkollegen zu füttern oder Gegner anzulocken. Nach ein paar Sekunden fliessen deine Teile wieder zusammen. Am Ende zählt die grösste Masse, die du erreicht hast.',
    minPlayers: 1,
    maxPlayers: 24,
    durationMin: 4,
    version: '2.0.0',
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
      globs: [],
      deadline: null,
      durationMs: numberSetting(settings, 'minutes', 3, 1, 8) * 60_000,
      absent: [],
      feed: [],
      feedId: 0,
      cellId: 0,
      now: ctx.now(),
    };
    const make = (id: string, name: string, color: string, avatar: string, bot: boolean): Blob => ({
      id, name, color, avatar, bot, cells: [], dx: 0, dy: 0, alive: true,
      respawnAt: 0, splitReady: 0, feedReady: 0, best: START_MASS, kills: 0, thinkAt: 0,
    });
    for (const p of players) s.blobs.push(make(p.id, p.name, p.color, p.avatar, false));
    for (let i = 0; i < botCount; i++) s.blobs.push(make(`bot-${i + 1}`, BOT_NAMES[i % BOT_NAMES.length], BOT_COLORS[i % BOT_COLORS.length], BOT_AVATARS[i % BOT_AVATARS.length], true));
    for (const b of s.blobs) {
      const p = spawnPoint(ctx, s);
      b.cells = [newCell(s, p.x, p.y, START_MASS)];
    }
    const count = Math.round(Math.min(700, (size * size) / 9000));
    for (let i = 0; i < count; i++) s.pellets.push(randomPellet(ctx, size));
    s.deadline = ctx.setTimer('phase', COUNTDOWN_MS);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw)) return;
    if (raw.type === 'feed' && s.phase === 'playing') {
      const b = s.blobs.find((x) => x.id === playerId);
      if (b?.alive) {
        s.now = ctx.now();
        const dx = Number(raw.x);
        const dy = Number(raw.y);
        if (Number.isFinite(dx) && Number.isFinite(dy) && Math.hypot(dx, dy) > 0.01) {
          const len = Math.hypot(dx, dy);
          const k = len > 1 ? 1 / len : 1;
          b.dx = dx * k;
          b.dy = dy * k;
        }
        feedMass(s, b);
      }
      return;
    }
    if (raw.type === 'split' && s.phase === 'playing') {
      const b = s.blobs.find((x) => x.id === playerId);
      if (b?.alive) {
        s.now = ctx.now();
        // Richtung im Moment des Tastendrucks, falls die letzte Zielangabe verloren ging
        const dx = Number(raw.x);
        const dy = Number(raw.y);
        if (Number.isFinite(dx) && Number.isFinite(dy) && Math.hypot(dx, dy) > 0.01) {
          const len = Math.hypot(dx, dy);
          const k = len > 1 ? 1 / len : 1;
          b.dx = dx * k;
          b.dy = dy * k;
        }
        split(s, b);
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
    } else if (raw.t === 'feed' && s.phase === 'playing' && b.alive) {
      s.now = ctx.now();
      feedMass(s, b);
    } else if (raw.t === 'split' && s.phase === 'playing' && b.alive) {
      s.now = ctx.now();
      split(s, b);
    }
  },

  tickMs: TICK_MS,
  onTick(ctx, s, dt) {
    step(ctx, s, dt);
  },

  frame(s, playerId) {
    if (s.phase === 'over') return null;
    let focus = playerId ? s.blobs.find((b) => b.id === playerId) : undefined;
    if (!focus || (!focus.alive && !playerId)) focus = [...s.blobs].filter((b) => b.alive).sort((a, b) => totalMass(b) - totalMass(a))[0];
    const c = focus && focus.cells.length ? centroid(focus) : { x: s.size / 2, y: s.size / 2 };
    let spread = 0;
    if (focus) for (const cell of focus.cells) spread = Math.max(spread, Math.hypot(cell.x - c.x, cell.y - c.y) + radius(cell.mass));
    const reach = viewWidth(Math.max(radius(focus ? totalMass(focus) : START_MASS), spread)) * 0.62;
    const pellets: number[] = [];
    for (const p of s.pellets) {
      if (Math.abs(p.x - c.x) < reach && Math.abs(p.y - c.y) < reach) pellets.push(Math.round(p.x), Math.round(p.y), p.k);
    }
    // Pro Teil: Besitzer, Teil-ID, x, y, Masse
    const cells: number[] = [];
    s.blobs.forEach((b, i) => {
      if (!b.alive) return;
      for (const cell of b.cells) cells.push(i, cell.id, Math.round(cell.x), Math.round(cell.y), Math.round(cell.mass * 10) / 10);
    });
    // Ausgespuckter Käse: ID, x, y, Besitzer
    const globs: number[] = [];
    for (const g of s.globs) {
      if (Math.abs(g.x - c.x) < reach && Math.abs(g.y - c.y) < reach) globs.push(g.id, Math.round(g.x), Math.round(g.y), g.owner);
    }
    const me = playerId ? s.blobs.find((b) => b.id === playerId) : undefined;
    return {
      t: s.now,
      f: focus ? s.blobs.indexOf(focus) : -1,
      c: cells,
      g: globs,
      p: pellets,
      me: me
        ? { alive: me.alive, respawnAt: me.respawnAt, mass: Math.round(totalMass(me)), parts: me.cells.length, canSplit: me.cells.length < MAX_CELLS && me.cells.some((x) => x.mass >= SPLIT_MIN) }
        : null,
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
      blobs: s.blobs.map((b) => ({ id: b.id, name: b.name, color: b.color, avatar: b.avatar, bot: b.bot, best: b.best, kills: b.kills, mass: Math.round(totalMass(b)), alive: b.alive })),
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
