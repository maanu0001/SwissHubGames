import {
  type GameContext,
  type GameModule,
  type GamePlayer,
  type PlayerId,
  type Settings,
  boolSetting,
  isRecord,
  numberSetting,
  shuffle,
} from '../../packages/shared/src/game-sdk.ts';
import { cleanText, filterWords, firstLetter, foldAnswer } from '../../packages/shared/src/text.ts';
import { ALL_LETTERS, CATEGORY_SUGGESTIONS, DEFAULT_CATEGORIES, HARD_LETTERS } from './content.ts';

export type SlfPhase = 'countdown' | 'writing' | 'stopping' | 'review' | 'roundEnd' | 'over';

export interface SlfState {
  players: GamePlayer[];
  absent: PlayerId[];
  categories: string[];
  totalRounds: number;
  roundSeconds: number;
  reviewSeconds: number;
  letters: string[];
  round: number;
  phase: SlfPhase;
  letter: string;
  deadline: number | null;
  answers: Record<PlayerId, string[]>;
  stoppedBy: PlayerId | null;
  /** Schlüssel `${kategorie}:${spieler}` → Spieler, die ablehnen. */
  rejections: Record<string, PlayerId[]>;
  ready: PlayerId[];
  scores: Record<PlayerId, number>;
  /** Punkte der letzten Runde je Spieler und Kategorie. */
  roundPoints: Record<PlayerId, number[]>;
  rounds: { letter: string; points: Record<PlayerId, number> }[];
}

export type SlfAction =
  | { type: 'answer'; index: number; value: string }
  | { type: 'stop' }
  | { type: 'reject'; index: number; target: PlayerId }
  | { type: 'ready' };

const COUNTDOWN_MS = 3200;
const STOP_GRACE_MS = 3000;
const ROUND_END_MS = 12000;
const ANSWER_MAX = 40;

function startRound(ctx: GameContext, s: SlfState) {
  s.round += 1;
  s.letter = s.letters[s.round - 1];
  s.phase = 'countdown';
  s.answers = Object.fromEntries(s.players.map((p) => [p.id, s.categories.map(() => '')]));
  s.stoppedBy = null;
  s.rejections = {};
  s.ready = [];
  s.roundPoints = {};
  s.deadline = ctx.setTimer('phase', COUNTDOWN_MS);
}

function present(s: SlfState) {
  return s.players.filter((p) => !s.absent.includes(p.id));
}

function rejectKey(index: number, target: PlayerId) {
  return `${index}:${target}`;
}

/** Abgelehnt, wenn mehr als die Hälfte der anderen Spieler dagegen ist. */
export function isRejected(s: SlfState, index: number, target: PlayerId): boolean {
  const votes = s.rejections[rejectKey(index, target)]?.length ?? 0;
  const others = Math.max(1, s.players.length - 1);
  return votes * 2 > others;
}

/** Formal gültig: nicht leer und mit dem richtigen Buchstaben. */
export function isFormallyValid(answer: string, letter: string): boolean {
  const trimmed = answer.trim();
  return foldAnswer(trimmed).length >= 2 && firstLetter(trimmed) === letter;
}

export function scoreRound(s: SlfState): Record<PlayerId, number[]> {
  const result: Record<PlayerId, number[]> = Object.fromEntries(s.players.map((p) => [p.id, s.categories.map(() => 0)]));
  s.categories.forEach((_, index) => {
    const valid = s.players.filter((p) => {
      const answer = s.answers[p.id]?.[index] ?? '';
      return isFormallyValid(answer, s.letter) && !isRejected(s, index, p.id);
    });
    const counts = new Map<string, number>();
    for (const p of valid) {
      const key = foldAnswer(s.answers[p.id][index]);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const p of valid) {
      const key = foldAnswer(s.answers[p.id][index]);
      result[p.id][index] = valid.length === 1 ? 20 : counts.get(key) === 1 ? 10 : 5;
    }
  });
  return result;
}

function enterReview(ctx: GameContext, s: SlfState) {
  s.phase = 'review';
  s.ready = [];
  s.deadline = ctx.setTimer('phase', s.reviewSeconds * 1000);
}

function finishReview(ctx: GameContext, s: SlfState) {
  s.roundPoints = scoreRound(s);
  const summary: Record<PlayerId, number> = {};
  for (const p of s.players) {
    const sum = s.roundPoints[p.id].reduce((a, b) => a + b, 0);
    s.scores[p.id] = (s.scores[p.id] ?? 0) + sum;
    summary[p.id] = sum;
  }
  s.rounds.push({ letter: s.letter, points: summary });
  s.ready = [];
  if (s.round >= s.totalRounds) {
    s.phase = 'over';
    s.deadline = null;
    ctx.clearTimer('phase');
  } else {
    s.phase = 'roundEnd';
    s.deadline = ctx.setTimer('phase', ROUND_END_MS);
  }
}

function advance(ctx: GameContext, s: SlfState) {
  switch (s.phase) {
    case 'countdown':
      s.phase = 'writing';
      s.deadline = ctx.setTimer('phase', s.roundSeconds * 1000);
      break;
    case 'writing':
    case 'stopping':
      enterReview(ctx, s);
      break;
    case 'review':
      finishReview(ctx, s);
      break;
    case 'roundEnd':
      startRound(ctx, s);
      break;
  }
}

function allReady(s: SlfState) {
  const here = present(s);
  return here.length > 0 && here.every((p) => s.ready.includes(p.id));
}

export const stadtLandFluss: GameModule<SlfState> = {
  meta: {
    id: 'stadt-land-fluss',
    name: 'Stadt-Land-Fluss',
    tagline: 'Ein Buchstabe, sechs Kategorien, ein Wettlauf gegen die Uhr.',
    description:
      'Alle schreiben gleichzeitig. Wer zuerst alles ausgefüllt hat, ruft «Stopp». Danach stimmt die Runde über zweifelhafte Antworten ab. Einzigartige Antworten geben mehr Punkte.',
    minPlayers: 2,
    maxPlayers: 16,
    durationMin: 15,
    version: '1.0.0',
    enabled: true,
    accent: '#3c7fd0',
    tags: ['Schreiben', 'Schnell', 'Wissen'],
  },
  settingsFields: [
    { key: 'categories', label: 'Kategorien', type: 'tags', suggestions: CATEGORY_SUGGESTIONS, maxItems: 10, hint: 'Eigene Kategorien kannst du eintippen.' },
    { key: 'rounds', label: 'Runden', type: 'number', min: 1, max: 10 },
    { key: 'roundSeconds', label: 'Zeit pro Runde', type: 'number', min: 30, max: 300, step: 15, unit: 's' },
    { key: 'reviewSeconds', label: 'Zeit fürs Prüfen', type: 'number', min: 20, max: 180, step: 10, unit: 's' },
    { key: 'noHardLetters', label: 'Ohne C, Q, X und Y', type: 'toggle' },
  ],
  defaultSettings: {
    categories: DEFAULT_CATEGORIES,
    rounds: 4,
    roundSeconds: 90,
    reviewSeconds: 60,
    noHardLetters: true,
  },

  setup(ctx, players, settings: Settings) {
    const rawCategories = Array.isArray(settings.categories) ? settings.categories : DEFAULT_CATEGORIES;
    let categories = rawCategories.map((c) => filterWords(cleanText(c, 28))).filter(Boolean).slice(0, 10);
    categories = [...new Set(categories)];
    if (categories.length === 0) categories = [...DEFAULT_CATEGORIES];

    const pool = boolSetting(settings, 'noHardLetters', true) ? ALL_LETTERS.filter((l) => !HARD_LETTERS.includes(l)) : ALL_LETTERS;
    const totalRounds = numberSetting(settings, 'rounds', 4, 1, 10);
    const state: SlfState = {
      players,
      absent: [],
      categories,
      totalRounds,
      roundSeconds: numberSetting(settings, 'roundSeconds', 90, 30, 300),
      reviewSeconds: numberSetting(settings, 'reviewSeconds', 60, 20, 180),
      letters: shuffle(pool, ctx.random).slice(0, totalRounds),
      round: 0,
      phase: 'countdown',
      letter: '',
      deadline: null,
      answers: {},
      stoppedBy: null,
      rejections: {},
      ready: [],
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      roundPoints: {},
      rounds: [],
    };
    startRound(ctx, state);
    return state;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw) || typeof raw.type !== 'string') return;
    if (!s.players.some((p) => p.id === playerId)) return;
    const action = raw as SlfAction;

    switch (action.type) {
      case 'answer': {
        if (s.phase !== 'writing' && s.phase !== 'stopping') return;
        const index = Number(action.index);
        if (!Number.isInteger(index) || index < 0 || index >= s.categories.length) return;
        s.answers[playerId][index] = filterWords(cleanText(action.value, ANSWER_MAX));
        return;
      }
      case 'stop': {
        if (s.phase !== 'writing') return;
        const mine = s.answers[playerId];
        if (!mine.every((a) => a.trim().length > 0)) return;
        s.phase = 'stopping';
        s.stoppedBy = playerId;
        s.deadline = ctx.setTimer('phase', STOP_GRACE_MS);
        const name = s.players.find((p) => p.id === playerId)?.name ?? 'Jemand';
        ctx.announce(`${name} ruft STOPP!`);
        return;
      }
      case 'reject': {
        if (s.phase !== 'review') return;
        const index = Number(action.index);
        const target = String(action.target);
        if (!Number.isInteger(index) || index < 0 || index >= s.categories.length) return;
        if (target === playerId || !s.players.some((p) => p.id === target)) return;
        const key = rejectKey(index, target);
        const list = s.rejections[key] ?? [];
        s.rejections[key] = list.includes(playerId) ? list.filter((id) => id !== playerId) : [...list, playerId];
        return;
      }
      case 'ready': {
        if (s.phase !== 'review' && s.phase !== 'roundEnd') return;
        if (!s.ready.includes(playerId)) s.ready.push(playerId);
        if (allReady(s)) advance(ctx, s);
        return;
      }
    }
  },

  onTimer(ctx, s, timerId) {
    if (timerId === 'phase') advance(ctx, s);
  },

  onPlayerLeave(ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
    if ((s.phase === 'review' || s.phase === 'roundEnd') && allReady(s)) advance(ctx, s);
  },

  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((id) => id !== playerId);
  },

  view(s, playerId) {
    const revealAnswers = s.phase === 'review' || s.phase === 'roundEnd' || s.phase === 'over';
    const isPlayer = playerId !== null && s.players.some((p) => p.id === playerId);
    return {
      phase: s.phase,
      round: s.round,
      totalRounds: s.totalRounds,
      letter: s.phase === 'countdown' ? null : s.letter,
      deadline: s.deadline,
      categories: s.categories,
      stoppedBy: s.stoppedBy,
      isPlayer,
      players: s.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        score: s.scores[p.id] ?? 0,
        ready: s.ready.includes(p.id),
        absent: s.absent.includes(p.id),
        // Während des Schreibens nur der Fortschritt, nie die Antworten.
        filled: (s.answers[p.id] ?? []).filter((a) => a.trim().length > 0).length,
      })),
      myAnswers: isPlayer ? s.answers[playerId!] : null,
      board: revealAnswers
        ? s.categories.map((_, index) =>
            s.players.map((p) => {
              const answer = s.answers[p.id]?.[index] ?? '';
              const votes = s.rejections[rejectKey(index, p.id)] ?? [];
              return {
                playerId: p.id,
                answer,
                formal: isFormallyValid(answer, s.letter),
                rejectVotes: votes.length,
                rejectedByMe: playerId !== null && votes.includes(playerId),
                rejected: isRejected(s, index, p.id),
                points: s.roundPoints[p.id]?.[index] ?? null,
              };
            }),
          )
        : null,
      rounds: s.rounds,
    };
  },

  isOver(s) {
    return s.phase === 'over';
  },

  results(s) {
    return s.players.map((p) => ({ playerId: p.id, points: s.scores[p.id] ?? 0 }));
  },
};

export default stadtLandFluss;
