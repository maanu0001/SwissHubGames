import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, boolSetting, isRecord, numberSetting } from '../../packages/shared/src/game-sdk.ts';

/**
 * Ludo – wie Ludo King, für bis zu vier. Mit einer 6 kommst du raus und
 * darfst nochmals würfeln, wer jemanden schlägt oder ins Ziel kommt, auch.
 * Drei Sechser hintereinander: Zug verfällt. Sterne und Startfelder sind
 * sicher. Leere Plätze füllen Bots.
 *
 * Fortschritt einer Figur: -1 = Haus, 0–50 = Runde, 51–55 = Zielgerade,
 * 56 = im Ziel.
 */

export const TRACK = 52;
export const HOME_START = 51;
export const GOAL = 56;
export const SEAT_COLORS = ['red', 'green', 'yellow', 'blue'] as const;
export type SeatColor = (typeof SEAT_COLORS)[number];
export const START = [0, 13, 26, 39];
/** Sichere Felder (absolut): Startfelder und Sterne. */
export const SAFE = [0, 8, 13, 21, 26, 34, 39, 47];

/** So lange rollt der Würfel im Browser. */
const ROLL_MS = 700;
const BOT_MS = 850;
const AUTO_MS = 550;
/** Ein Hüpfer pro Feld im Browser – der nächste Zug wartet, bis die Figur steht. */
export const HOP_MS = 150;
export const OUT_MS = 300;
export const CAPTURE_MS = 650;
export const OUTRO_MS = 3500;

export interface Seat {
  color: SeatColor;
  /** Index in START/Farben (0–3). */
  slot: number;
  playerId: PlayerId | null;
  name: string;
  bot: boolean;
  tokens: number[];
  sixes: number;
  /** Platz im Ziel (1 = erster), 0 = noch im Spiel. */
  place: number;
  captures: number;
}

export interface LudoState {
  players: GamePlayer[];
  seats: Seat[];
  turn: number;
  phase: 'roll' | 'move' | 'over';
  dice: number | null;
  rollId: number;
  movable: number[];
  deadline: number | null;
  turnSeconds: number;
  endAtFirst: boolean;
  last: { seat: number; token: number; from: number; to: number; captured: { seat: number; token: number; from: number }[]; id: number } | null;
  moveId: number;
  /** Wie lange die letzte Zug-Animation im Browser dauert. */
  animMs: number;
  /** Ende gezeigt, jetzt dürfen die Resultate kommen. */
  outroDone: boolean;
  feed: { id: number; text: string }[];
  feedId: number;
  absent: PlayerId[];
}

/** Absolute Feldnummer auf der Runde oder -1 (Haus, Zielgerade, Ziel). */
export function absolute(slot: number, progress: number): number {
  return progress >= 0 && progress < HOME_START ? (START[slot] + progress) % TRACK : -1;
}

export function canMove(token: number, dice: number): boolean {
  if (token === GOAL) return false;
  if (token < 0) return dice === 6;
  return token + dice <= GOAL;
}

function say(s: LudoState, text: string) {
  s.feed.push({ id: ++s.feedId, text });
  if (s.feed.length > 6) s.feed.shift();
}

const activeSeats = (s: LudoState) => s.seats.filter((x) => x.place === 0);

function nextTurn(ctx: GameContext, s: LudoState, again: boolean) {
  if (s.phase === 'over') return;
  const seat = s.seats[s.turn];
  if (!again || seat.place > 0) {
    seat.sixes = 0;
    for (let i = 1; i <= s.seats.length; i++) {
      const k = (s.turn + i) % s.seats.length;
      if (s.seats[k].place === 0) {
        s.turn = k;
        break;
      }
    }
  }
  s.phase = 'roll';
  s.dice = null;
  s.movable = [];
  schedule(ctx, s);
}

function schedule(ctx: GameContext, s: LudoState) {
  const seat = s.seats[s.turn];
  ctx.clearTimer('turn');
  ctx.clearTimer('bot');
  ctx.clearTimer('auto');
  // Erst weiter, wenn die Figur im Browser fertig gehüpft ist.
  const wait = s.animMs;
  s.animMs = 0;
  if (seat.bot || (seat.playerId && s.absent.includes(seat.playerId))) {
    s.deadline = null;
    ctx.setTimer('bot', (s.phase === 'roll' ? BOT_MS : BOT_MS * 0.8) + wait);
  } else {
    s.deadline = ctx.setTimer('turn', s.turnSeconds * 1000 + wait);
  }
}

export function roll(ctx: GameContext, s: LudoState) {
  if (s.phase !== 'roll') return;
  const seat = s.seats[s.turn];
  const d = 1 + Math.floor(ctx.random() * 6);
  s.dice = d;
  s.rollId += 1;
  if (d === 6) seat.sixes += 1;
  if (seat.sixes >= 3) {
    say(s, `${seat.name} würfelt drei Sechser – Zug verfällt!`);
    seat.sixes = 0;
    s.phase = 'move';
    s.movable = [];
    ctx.clearTimer('turn');
    ctx.setTimer('pass', ROLL_MS + 500);
    return;
  }
  s.movable = seat.tokens.map((t, i) => (canMove(t, d) ? i : -1)).filter((i) => i >= 0);
  s.phase = 'move';
  if (!s.movable.length) {
    ctx.clearTimer('turn');
    s.deadline = null;
    ctx.setTimer('pass', ROLL_MS + 500);
    return;
  }
  // Nur eine Möglichkeit (oder alle Figuren gleich): automatisch ziehen
  const distinct = new Set(s.movable.map((i) => seat.tokens[i]));
  if (distinct.size === 1 && !seat.bot) {
    ctx.clearTimer('turn');
    s.deadline = null;
    ctx.setTimer('auto', ROLL_MS + AUTO_MS);
    return;
  }
  schedule(ctx, s);
}

export function move(ctx: GameContext, s: LudoState, token: number) {
  if (s.phase !== 'move' || !s.movable.includes(token) || s.dice === null) return;
  const seat = s.seats[s.turn];
  const from = seat.tokens[token];
  const to = from < 0 ? 0 : from + s.dice;
  seat.tokens[token] = to;
  const captured: { seat: number; token: number; from: number }[] = [];
  const abs = absolute(seat.slot, to);
  if (abs >= 0 && !SAFE.includes(abs)) {
    s.seats.forEach((other, k) => {
      if (k === s.turn) return;
      other.tokens.forEach((t, i) => {
        if (absolute(other.slot, t) === abs) {
          captured.push({ seat: k, token: i, from: t });
          other.tokens[i] = -1;
        }
      });
    });
  }
  s.last = { seat: s.turn, token, from, to, captured, id: ++s.moveId };
  s.animMs = (from < 0 ? OUT_MS : (to - from) * HOP_MS) + (captured.length ? CAPTURE_MS : 0);
  let bonus = s.dice === 6;
  if (captured.length) {
    seat.captures += captured.length;
    bonus = true;
    say(s, `${seat.name} schlägt ${captured.map((c) => s.seats[c.seat].name).join(' und ')}!`);
  }
  if (to === GOAL) {
    bonus = true;
    if (seat.tokens.every((t) => t === GOAL)) {
      seat.place = Math.max(0, ...s.seats.map((x) => x.place)) + 1;
      say(s, `${seat.name} hat alle Figuren im Ziel – Platz ${seat.place}!`);
      const left = activeSeats(s);
      if (s.endAtFirst || left.length <= 1) {
        for (const x of left) x.place = s.seats.length;
        s.phase = 'over';
        s.deadline = null;
        ctx.clearTimer('turn');
        ctx.clearTimer('bot');
        // Letzter Hüpfer, Jubel und Konfetti im Spiel – dann die Resultate
        ctx.setTimer('outro', s.animMs + OUTRO_MS);
        return;
      }
      bonus = false;
    } else say(s, `${seat.name} bringt eine Figur ins Ziel.`);
  }
  nextTurn(ctx, s, bonus);
}

/** Einfache Bot-Taktik: schlagen > ins Ziel > raus > sicher > weitester. */
export function botChoice(s: LudoState): number {
  const seat = s.seats[s.turn];
  const d = s.dice ?? 0;
  let best = s.movable[0];
  let bestScore = -Infinity;
  for (const i of s.movable) {
    const from = seat.tokens[i];
    const to = from < 0 ? 0 : from + d;
    const abs = absolute(seat.slot, to);
    let score = to / 10;
    if (to === GOAL) score += 50;
    if (from < 0) score += 30;
    if (to >= HOME_START && from < HOME_START) score += 25;
    if (abs >= 0 && !SAFE.includes(abs) && s.seats.some((o, k) => k !== s.turn && o.tokens.some((t) => absolute(o.slot, t) === abs))) score += 60;
    if (abs >= 0 && SAFE.includes(abs)) score += 8;
    // Gefahr: Gegner 1–6 Felder dahinter
    if (abs >= 0 && !SAFE.includes(abs)) {
      for (const o of s.seats) {
        if (o === seat) continue;
        for (const t of o.tokens) {
          const oa = absolute(o.slot, t);
          if (oa >= 0 && ((abs - oa + TRACK) % TRACK) >= 1 && ((abs - oa + TRACK) % TRACK) <= 6) score -= 12;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

const ludo: GameModule<LudoState> = {
  meta: {
    id: 'ludo',
    name: 'Ludo',
    tagline: 'Würfeln, rauskommen, rauswerfen – wie Ludo King für vier.',
    description:
      'Das Brettspiel-Duell wie bei Ludo King: Mit einer Sechs kommst du raus, wer eine Figur schlägt oder ins Ziel bringt, würfelt nochmals. Sterne und Startfelder sind sicher. Bis zu vier Spieler, freie Plätze übernehmen Bots.',
    minPlayers: 1,
    maxPlayers: 4,
    durationMin: 20,
    version: '1.1.0',
    enabled: true,
    accent: '#f59e0b',
    tags: ['Brettspiel', 'Würfeln', 'Bis 4'],
  },
  settingsFields: [
    { key: 'bots', label: 'Freie Plätze mit Bots füllen', type: 'toggle', hint: 'Immer vier Farben im Spiel.' },
    { key: 'endAtFirst', label: 'Ende beim ersten Sieger', type: 'toggle', hint: 'Aus: weiterspielen, bis die Plätze verteilt sind.' },
    { key: 'turnSeconds', label: 'Zeit pro Zug', type: 'number', min: 5, max: 60, step: 5, unit: 's' },
  ],
  defaultSettings: { bots: true, endAtFirst: true, turnSeconds: 15 },

  setup(ctx, players, settings: Settings) {
    const withBots = boolSetting(settings, 'bots', true) || players.length < 2;
    const count = withBots ? 4 : Math.min(4, players.length);
    // Zwei Spieler sitzen sich gegenüber, wie bei Ludo King
    const slots = count === 2 ? [0, 2] : count === 3 ? [0, 1, 2] : [0, 1, 2, 3];
    const humanSlots = players.length === 2 && count === 4 ? [0, 2] : slots.slice(0, players.length);
    const botNames = ['Bot Rösti', 'Bot Zopf', 'Bot Raclette', 'Bot Biber'];
    const seats: Seat[] = slots.map((slot, k) => {
      const hi = humanSlots.indexOf(slot);
      const p = hi >= 0 ? players[hi] : undefined;
      return { color: SEAT_COLORS[slot], slot, playerId: p?.id ?? null, name: p?.name ?? botNames[k], bot: !p, tokens: [-1, -1, -1, -1], sixes: 0, place: 0, captures: 0 };
    });
    const s: LudoState = {
      players,
      seats,
      turn: Math.floor(ctx.random() * seats.length),
      phase: 'roll',
      dice: null,
      rollId: 0,
      movable: [],
      deadline: null,
      turnSeconds: numberSetting(settings, 'turnSeconds', 15, 5, 60),
      endAtFirst: boolSetting(settings, 'endAtFirst', true),
      last: null,
      moveId: 0,
      animMs: 0,
      outroDone: false,
      feed: [],
      feedId: 0,
      absent: [],
    };
    schedule(ctx, s);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw) || s.phase === 'over') return;
    const seat = s.seats[s.turn];
    if (seat.playerId !== playerId) return;
    if (raw.type === 'roll') roll(ctx, s);
    else if (raw.type === 'move') move(ctx, s, Number(raw.token));
  },

  onTimer(ctx, s, id) {
    if (id === 'outro') s.outroDone = true;
    if (s.phase === 'over') return;
    if (id === 'pass') {
      nextTurn(ctx, s, false);
    } else if (id === 'auto') {
      move(ctx, s, s.movable[0]);
    } else if (id === 'bot' || id === 'turn') {
      if (s.phase === 'roll') roll(ctx, s);
      else if (s.phase === 'move' && s.movable.length) move(ctx, s, botChoice(s));
      // Bot hat gewürfelt und muss gleich ziehen
      if (s.phase === 'move' && s.movable.length && (s.seats[s.turn].bot || id === 'turn')) {
        ctx.clearTimer('auto');
        ctx.clearTimer('turn');
        ctx.setTimer('bot', ROLL_MS + BOT_MS * 0.6);
      }
    }
  },

  onPlayerLeave(ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
    if (s.seats[s.turn].playerId === playerId && s.phase !== 'over') schedule(ctx, s);
  },
  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((x) => x !== playerId);
  },

  view(s, playerId) {
    return {
      phase: s.phase,
      turn: s.turn,
      dice: s.dice,
      rollId: s.rollId,
      movable: s.movable,
      deadline: s.deadline,
      seats: s.seats.map((x) => ({ color: x.color, slot: x.slot, playerId: x.playerId, name: x.name, bot: x.bot, tokens: x.tokens, place: x.place, captures: x.captures })),
      me: playerId ? s.seats.findIndex((x) => x.playerId === playerId) : -1,
      last: s.last,
      feed: s.feed,
    };
  },

  isOver(s) {
    return s.phase === 'over' && s.outroDone;
  },
  results(s) {
    return s.seats
      .filter((x) => x.playerId)
      .map((x) => ({
        playerId: x.playerId!,
        // Sieger klar vorne, sonst zählt der Fortschritt aller Figuren
        points: (x.place === 1 ? 1000 : 0) + (x.place > 0 ? (5 - x.place) * 100 : 0) + x.tokens.reduce((a, t) => a + Math.max(0, t + 1), 0),
      }));
  },
};

export default ludo;
