import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord, numberSetting, shuffle } from '../../packages/shared/src/game-sdk.ts';
import { TEXTS } from './texts.ts';

/**
 * Tipp-Rennen – alle tippen denselben Satz, das Auto fährt mit jedem
 * richtigen Zeichen. Ein falsches Zeichen bremst, bis es korrigiert ist.
 */

export type TrPhase = 'countdown' | 'race' | 'result' | 'over';

export interface TrState {
  players: GamePlayer[];
  absent: PlayerId[];
  texts: string[];
  round: number;
  totalRounds: number;
  phase: TrPhase;
  deadline: number | null;
  raceStart: number;
  raceSeconds: number;
  progress: Record<PlayerId, number>;
  finished: Record<PlayerId, number>;
  scores: Record<PlayerId, number>;
  roundPoints: Record<PlayerId, number>;
  wpm: Record<PlayerId, number>;
  bestWpm: Record<PlayerId, number>;
  changed: boolean;
  /** In diesem Takt senden (gesetzt in onTick, gelesen pro Spieler in frame). */
  sendNow?: boolean;
}

const COUNTDOWN_MS = 3500;
const RESULT_MS = 7000;
/** Mehr als 25 Zeichen pro Sekunde (≈ 300 WPM) schafft niemand. */
const MAX_CPS = 25;
const PLACE_POINTS = [100, 80, 65, 55, 50, 45];

export function wpmFor(chars: number, ms: number) {
  return Math.round(chars / 5 / Math.max(0.001, ms / 60_000));
}

function present(s: TrState) {
  return s.players.filter((p) => !s.absent.includes(p.id));
}

function startCountdown(ctx: GameContext, s: TrState) {
  s.round += 1;
  s.phase = 'countdown';
  s.progress = Object.fromEntries(s.players.map((p) => [p.id, 0]));
  s.finished = {};
  s.roundPoints = {};
  s.wpm = {};
  s.deadline = ctx.setTimer('phase', COUNTDOWN_MS);
}

function endRace(ctx: GameContext, s: TrState) {
  const text = s.texts[s.round - 1];
  const order = Object.entries(s.finished).sort((a, b) => a[1] - b[1]);
  order.forEach(([id], i) => {
    s.roundPoints[id] = PLACE_POINTS[i] ?? 40;
  });
  for (const p of s.players) {
    if (s.finished[p.id] === undefined) {
      s.roundPoints[p.id] = Math.round(((s.progress[p.id] ?? 0) / text.length) * 35);
      const ms = ctx.now() - s.raceStart;
      if (s.progress[p.id]) s.wpm[p.id] = wpmFor(s.progress[p.id], ms);
    }
    s.scores[p.id] = (s.scores[p.id] ?? 0) + (s.roundPoints[p.id] ?? 0);
    if (s.wpm[p.id]) s.bestWpm[p.id] = Math.max(s.bestWpm[p.id] ?? 0, s.wpm[p.id]);
  }
  ctx.clearTimer('phase');
  s.phase = 'result';
  s.deadline = ctx.setTimer('phase', RESULT_MS);
}

export const tippRennen: GameModule<TrState> = {
  meta: {
    id: 'tipp-rennen',
    name: 'Tipp-Rennen',
    tagline: 'Alle tippen denselben Satz – dein Auto fährt mit jedem richtigen Buchstaben.',
    description:
      'Das Tastatur-Rennen: Ein Satz erscheint, alle tippen los. Jeder richtige Buchstabe bringt dein Auto nach vorn, ein Tippfehler blockiert, bis du ihn korrigierst. Wer zuerst im Ziel ist, holt die meisten Punkte. Gemessen werden Wörter pro Minute.',
    minPlayers: 1,
    maxPlayers: 16,
    durationMin: 5,
    version: '1.0.0',
    enabled: true,
    accent: '#fb923c',
    tags: ['Tippen', 'Rennen', 'Solo'],
  },
  settingsFields: [
    { key: 'rounds', label: 'Rennen', type: 'number', min: 1, max: 8 },
    { key: 'seconds', label: 'Zeitlimit', type: 'number', min: 30, max: 120, step: 10, unit: 's' },
  ],
  defaultSettings: { rounds: 3, seconds: 60 },

  setup(ctx, players: GamePlayer[], settings: Settings) {
    const rounds = numberSetting(settings, 'rounds', 3, 1, 8);
    const s: TrState = {
      players,
      absent: [],
      texts: shuffle(TEXTS, ctx.random).slice(0, rounds),
      round: 0,
      totalRounds: rounds,
      phase: 'countdown',
      deadline: null,
      raceStart: 0,
      raceSeconds: numberSetting(settings, 'seconds', 60, 30, 120),
      progress: {},
      finished: {},
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      roundPoints: {},
      wpm: {},
      bestWpm: {},
      changed: false,
    };
    startCountdown(ctx, s);
    return s;
  },

  onAction() {},

  onInput(ctx, s, playerId, raw) {
    if (!isRecord(raw) || raw.t !== 'p' || s.phase !== 'race') return;
    if (s.finished[playerId] !== undefined) return;
    const text = s.texts[s.round - 1];
    const n = Math.round(Number(raw.n));
    if (!Number.isInteger(n) || n <= (s.progress[playerId] ?? 0) || n > text.length) return;
    const elapsed = ctx.now() - s.raceStart;
    if (n > ((elapsed + 400) / 1000) * MAX_CPS) return;
    s.progress[playerId] = n;
    s.changed = true;
    if (n === text.length) {
      s.finished[playerId] = elapsed;
      s.wpm[playerId] = wpmFor(text.length, elapsed);
      ctx.refresh();
      if (present(s).every((p) => s.finished[p.id] !== undefined)) endRace(ctx, s);
    }
  },

  tickMs: 100,
  onTick(_ctx, s) {
    s.sendNow = s.changed;
    s.changed = false;
  },

  frame(s) {
    if (s.phase !== 'race' || !s.sendNow) return null;
    return { round: s.round, progress: s.progress };
  },

  onTimer(ctx, s, id) {
    if (id !== 'phase') return;
    if (s.phase === 'countdown') {
      s.phase = 'race';
      s.raceStart = ctx.now();
      s.deadline = ctx.setTimer('phase', s.raceSeconds * 1000);
    } else if (s.phase === 'race') endRace(ctx, s);
    else if (s.phase === 'result') {
      if (s.round >= s.totalRounds) {
        s.phase = 'over';
        s.deadline = null;
      } else startCountdown(ctx, s);
    }
  },

  onPlayerLeave(ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
    if (s.phase === 'race' && present(s).length > 0 && present(s).every((p) => s.finished[p.id] !== undefined)) endRace(ctx, s);
  },
  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((id) => id !== playerId);
  },

  view(s) {
    return {
      phase: s.phase,
      round: s.round,
      totalRounds: s.totalRounds,
      deadline: s.deadline,
      raceStart: s.raceStart,
      text: s.phase === 'countdown' ? null : s.texts[s.round - 1],
      length: s.texts[s.round - 1]?.length ?? 0,
      progress: s.progress,
      players: s.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        score: s.scores[p.id] ?? 0,
        finished: s.finished[p.id] ?? null,
        wpm: s.wpm[p.id] ?? null,
        best: s.bestWpm[p.id] ?? null,
        points: s.phase === 'result' || s.phase === 'over' ? (s.roundPoints[p.id] ?? 0) : null,
        absent: s.absent.includes(p.id),
      })),
    };
  },

  isOver(s) {
    return s.phase === 'over';
  },
  results(s) {
    return s.players.map((p) => ({ playerId: p.id, points: s.scores[p.id] ?? 0 }));
  },
};

export default tippRennen;
