import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord, numberSetting, shuffle } from '../../packages/shared/src/game-sdk.ts';
import { QUESTIONS, type Question } from './questions.ts';

/**
 * Quizle – Fragen mit vier Antworten, alle gleichzeitig. Wer richtig und
 * schnell antwortet, holt bis zu 1000 Punkte; Serien bringen Zuschlag.
 */

export type QzPhase = 'intro' | 'question' | 'reveal' | 'over';

export interface QzState {
  players: GamePlayer[];
  absent: PlayerId[];
  questions: { q: string; cat: Question['cat']; answers: string[]; correct: number }[];
  index: number;
  phase: QzPhase;
  deadline: number | null;
  askedAt: number;
  seconds: number;
  answers: Record<PlayerId, { choice: number; at: number }>;
  scores: Record<PlayerId, number>;
  streaks: Record<PlayerId, number>;
  gained: Record<PlayerId, number>;
}

const INTRO_MS = 3500;
const REVEAL_MS = 6500;

/** 500–1000 Punkte je nach Tempo, plus 100 pro Serie (max. 500). */
export function pointsFor(elapsedMs: number, totalMs: number, streak: number) {
  const base = Math.round(1000 * (1 - Math.min(1, Math.max(0, elapsedMs / totalMs)) / 2));
  return base + Math.min(500, Math.max(0, streak - 1) * 100);
}

function present(s: QzState) {
  return s.players.filter((p) => !s.absent.includes(p.id));
}

function ask(ctx: GameContext, s: QzState) {
  s.index += 1;
  s.phase = 'question';
  s.answers = {};
  s.gained = {};
  s.askedAt = ctx.now();
  s.deadline = ctx.setTimer('phase', s.seconds * 1000);
}

function reveal(ctx: GameContext, s: QzState) {
  const q = s.questions[s.index];
  for (const p of s.players) {
    const a = s.answers[p.id];
    if (a && a.choice === q.correct) {
      s.streaks[p.id] = (s.streaks[p.id] ?? 0) + 1;
      const pts = pointsFor(a.at - s.askedAt, s.seconds * 1000, s.streaks[p.id]);
      s.scores[p.id] = (s.scores[p.id] ?? 0) + pts;
      s.gained[p.id] = pts;
    } else {
      s.streaks[p.id] = 0;
      s.gained[p.id] = 0;
    }
  }
  s.phase = 'reveal';
  s.deadline = ctx.setTimer('phase', REVEAL_MS);
}

function next(ctx: GameContext, s: QzState) {
  if (s.index + 1 >= s.questions.length) {
    s.phase = 'over';
    s.deadline = null;
    return;
  }
  ask(ctx, s);
}

export const quizle: GameModule<QzState> = {
  meta: {
    id: 'quizle',
    name: 'Quizle',
    tagline: 'Vier Antworten, eine stimmt – und wer schneller drückt, holt mehr.',
    description:
      'Das Schnellquiz für alle: Eine Frage erscheint, alle tippen gleichzeitig auf eine von vier Farben. Richtig und schnell gibt bis zu 1000 Punkte, Serien bringen Zuschlag. Fragen zu Schweiz, Gaming, Essen und Allgemeinwissen.',
    minPlayers: 1,
    maxPlayers: 24,
    durationMin: 8,
    version: '1.0.0',
    enabled: true,
    accent: '#3c7fd0',
    tags: ['Quiz', 'Tempo', 'Wissen'],
  },
  settingsFields: [
    {
      key: 'category',
      label: 'Thema',
      type: 'select',
      options: [
        { value: 'mixed', label: 'Gemischt' },
        { value: 'schweiz', label: 'Schweiz' },
        { value: 'gaming', label: 'Gaming' },
        { value: 'allgemein', label: 'Allgemeinwissen' },
        { value: 'essen', label: 'Essen & Trinken' },
      ],
    },
    { key: 'count', label: 'Fragen', type: 'number', min: 5, max: 25 },
    { key: 'seconds', label: 'Zeit pro Frage', type: 'number', min: 8, max: 40, step: 2, unit: 's' },
  ],
  defaultSettings: { category: 'mixed', count: 10, seconds: 20 },

  setup(ctx, players, settings: Settings) {
    const cat = String(settings.category ?? 'mixed');
    const pool = QUESTIONS.filter((q) => cat === 'mixed' || q.cat === cat);
    const count = Math.min(pool.length, numberSetting(settings, 'count', 10, 5, 25));
    const picked = shuffle(pool, ctx.random).slice(0, count);
    const s: QzState = {
      players,
      absent: [],
      questions: picked.map((q) => {
        const order = shuffle([0, 1, 2, 3], ctx.random);
        return { q: q.q, cat: q.cat, answers: order.map((i) => q.a[i]), correct: order.indexOf(0) };
      }),
      index: -1,
      phase: 'intro',
      deadline: null,
      askedAt: 0,
      seconds: numberSetting(settings, 'seconds', 20, 8, 40),
      answers: {},
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      streaks: {},
      gained: {},
    };
    s.deadline = ctx.setTimer('phase', INTRO_MS);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw)) return;
    if (raw.type === 'answer') {
      if (s.phase !== 'question' || s.answers[playerId]) return;
      const choice = Math.round(Number(raw.choice));
      if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
      s.answers[playerId] = { choice, at: ctx.now() };
      if (present(s).every((p) => s.answers[p.id])) {
        ctx.clearTimer('phase');
        reveal(ctx, s);
      }
    }
  },

  onTimer(ctx, s, id) {
    if (id !== 'phase') return;
    if (s.phase === 'intro') ask(ctx, s);
    else if (s.phase === 'question') reveal(ctx, s);
    else if (s.phase === 'reveal') next(ctx, s);
  },

  onPlayerLeave(ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
    if (s.phase === 'question' && present(s).length > 0 && present(s).every((p) => s.answers[p.id])) {
      ctx.clearTimer('phase');
      reveal(ctx, s);
    }
  },
  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((id) => id !== playerId);
  },

  view(s, playerId) {
    const q = s.questions[s.index];
    const revealed = s.phase === 'reveal' || s.phase === 'over';
    const counts = [0, 0, 0, 0];
    if (revealed) for (const a of Object.values(s.answers)) counts[a.choice]++;
    return {
      phase: s.phase,
      deadline: s.deadline,
      index: s.index,
      total: s.questions.length,
      seconds: s.seconds,
      question: q && s.phase !== 'intro' ? { q: q.q, cat: q.cat, answers: q.answers } : null,
      correct: revealed && q ? q.correct : null,
      counts: revealed ? counts : null,
      answered: Object.keys(s.answers).length,
      myChoice: playerId ? (s.answers[playerId]?.choice ?? null) : null,
      players: s.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        score: s.scores[p.id] ?? 0,
        gained: revealed ? (s.gained[p.id] ?? 0) : null,
        streak: s.streaks[p.id] ?? 0,
        answered: Boolean(s.answers[p.id]),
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

export default quizle;
