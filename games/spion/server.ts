import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, boolSetting, isRecord, numberSetting, shuffle } from '../../packages/shared/src/game-sdk.ts';
import { cleanText, filterWords, foldAnswer } from '../../packages/shared/src/text.ts';
import { CATEGORIES, CATEGORY_IDS } from './words.ts';

/**
 * Spion – alle kennen das geheime Wort, nur der Spion nicht (à la Imposter).
 * Reihum gibt jede Person einen Hinweis, dann wird abgestimmt: Wer ist der
 * Spion? Wird er erwischt, darf er noch das Wort erraten und sich so retten.
 */

export type SpPhase = 'reveal' | 'clue' | 'vote' | 'guess' | 'result' | 'over';

export interface SpState {
  players: GamePlayer[];
  phase: SpPhase;
  deadline: number | null;
  round: number;
  rounds: number;
  clueRounds: number;
  clueSeconds: number;
  voteSeconds: number;
  spyKnowsCategory: boolean;
  categories: string[];
  usedWords: string[];
  category: string;
  word: string;
  spy: PlayerId;
  /** Reihenfolge der Hinweise in dieser Runde. */
  order: PlayerId[];
  /** Index in `order` (über alle Hinweis-Runden hinweg). */
  turn: number;
  clues: { playerId: PlayerId; text: string; lap: number }[];
  ready: PlayerId[];
  votes: Record<PlayerId, PlayerId>;
  /** Wer die meisten Stimmen bekam (null = Gleichstand oder niemand). */
  accused: PlayerId | null;
  caught: boolean;
  options: string[];
  guess: string | null;
  guessedRight: boolean;
  scores: Record<PlayerId, number>;
  gained: Record<PlayerId, number>;
  absent: PlayerId[];
  history: { round: number; spy: PlayerId; word: string; caught: boolean; guessedRight: boolean }[];
}

const REVEAL_MS = 12_000;
const GUESS_MS = 25_000;
const RESULT_MS = 10_000;
const CLUE_MAX = 28;

export const POINTS = {
  /** Spion bleibt unentdeckt. */
  spyEscapes: 4,
  /** Spion wird erwischt, errät aber das Wort. */
  spyGuesses: 3,
  /** Pro Person, die richtig auf den Spion getippt hat (wenn er erwischt wird). */
  agentCatches: 2,
};

const present = (s: SpState) => s.players.filter((p) => !s.absent.includes(p.id));

function pickRound(ctx: GameContext, s: SpState) {
  const category = s.categories[Math.floor(ctx.random() * s.categories.length)] ?? CATEGORY_IDS[0];
  const pool = CATEGORIES[category].words.filter((w) => !s.usedWords.includes(w));
  const words = pool.length ? pool : CATEGORIES[category].words;
  const word = words[Math.floor(ctx.random() * words.length)];
  s.usedWords.push(word);
  s.category = category;
  s.word = word;
  // Jede Person ist höchstens einmal mehr Spion als die anderen.
  const counts = new Map<PlayerId, number>();
  for (const h of s.history) counts.set(h.spy, (counts.get(h.spy) ?? 0) + 1);
  const candidates = present(s).length ? present(s) : s.players;
  const min = Math.min(...candidates.map((p) => counts.get(p.id) ?? 0));
  const fair = candidates.filter((p) => (counts.get(p.id) ?? 0) === min);
  s.spy = fair[Math.floor(ctx.random() * fair.length)].id;
  // Der Spion beginnt nie – sonst hätte er gar keinen Anhaltspunkt.
  const order = shuffle(s.players.map((p) => p.id), ctx.random);
  if (order[0] === s.spy && order.length > 1) order.push(order.shift()!);
  s.order = order;
  // Antwortmöglichkeiten für den Rateversuch: das Wort und elf aus der gleichen Kategorie
  const others = shuffle(CATEGORIES[category].words.filter((w) => w !== word), ctx.random).slice(0, 11);
  s.options = shuffle([word, ...others], ctx.random);
}

function startRound(ctx: GameContext, s: SpState) {
  s.round += 1;
  pickRound(ctx, s);
  s.phase = 'reveal';
  s.turn = 0;
  s.clues = [];
  s.ready = [];
  s.votes = {};
  s.accused = null;
  s.caught = false;
  s.guess = null;
  s.guessedRight = false;
  s.gained = {};
  s.deadline = ctx.setTimer('phase', REVEAL_MS);
}

/** Zum nächsten Hinweis – abwesende Personen werden übersprungen. */
function nextTurn(ctx: GameContext, s: SpState) {
  const total = s.order.length * s.clueRounds;
  while (s.turn < total && s.absent.includes(s.order[s.turn % s.order.length])) s.turn++;
  if (s.turn >= total) return startVote(ctx, s);
  s.phase = 'clue';
  s.deadline = ctx.setTimer('phase', s.clueSeconds * 1000);
}

function startVote(ctx: GameContext, s: SpState) {
  s.phase = 'vote';
  s.votes = {};
  s.deadline = ctx.setTimer('phase', s.voteSeconds * 1000);
}

export function currentTurn(s: SpState): PlayerId | null {
  if (s.phase !== 'clue') return null;
  return s.order[s.turn % s.order.length] ?? null;
}

function closeVote(ctx: GameContext, s: SpState) {
  const counts = new Map<PlayerId, number>();
  for (const target of Object.values(s.votes)) counts.set(target, (counts.get(target) ?? 0) + 1);
  const max = Math.max(0, ...counts.values());
  const top = [...counts.entries()].filter(([, c]) => c === max).map(([id]) => id);
  s.accused = max > 0 && top.length === 1 ? top[0] : null;
  s.caught = s.accused === s.spy;
  if (s.caught) {
    s.phase = 'guess';
    s.deadline = ctx.setTimer('phase', GUESS_MS);
    ctx.announce('Erwischt! Der Spion darf noch das Wort erraten.');
  } else {
    finishRound(ctx, s);
  }
}

function finishRound(ctx: GameContext, s: SpState) {
  const gained: Record<PlayerId, number> = {};
  const add = (id: PlayerId, n: number) => {
    gained[id] = (gained[id] ?? 0) + n;
    s.scores[id] = (s.scores[id] ?? 0) + n;
  };
  if (!s.caught) add(s.spy, POINTS.spyEscapes);
  else {
    for (const [voter, target] of Object.entries(s.votes)) if (target === s.spy && voter !== s.spy) add(voter, POINTS.agentCatches);
    if (s.guessedRight) add(s.spy, POINTS.spyGuesses);
  }
  s.gained = gained;
  s.history.push({ round: s.round, spy: s.spy, word: s.word, caught: s.caught, guessedRight: s.guessedRight });
  s.phase = 'result';
  s.deadline = ctx.setTimer('phase', RESULT_MS);
  const spyName = s.players.find((p) => p.id === s.spy)?.name ?? 'Der Spion';
  ctx.announce(
    !s.caught
      ? `${spyName} war der Spion und ist entkommen. Das Wort: ${s.word}.`
      : s.guessedRight
        ? `${spyName} wurde erwischt, hat aber «${s.word}» erraten.`
        : `${spyName} wurde erwischt! Das Wort war ${s.word}.`,
  );
}

function allVoted(s: SpState) {
  return present(s).every((p) => s.votes[p.id]);
}

export const spion: GameModule<SpState> = {
  meta: {
    id: 'spion',
    name: 'Spion',
    tagline: 'Alle kennen das Wort – nur einer nicht. Findet den Spion!',
    description:
      'Alle sehen das gleiche geheime Wort, nur der Spion nicht (à la Imposter). Reihum gibt jede Person einen kurzen Hinweis – genau genug, dass die anderen merken, dass du es kennst, aber nicht so genau, dass der Spion es errät. Dann wird abgestimmt. Wird der Spion erwischt, hat er noch einen Versuch, das Wort zu erraten.',
    minPlayers: 3,
    maxPlayers: 16,
    durationMin: 15,
    version: '1.0.0',
    enabled: true,
    accent: '#8b5cf6',
    tags: ['Bluffen', 'Reden', 'Gruppe'],
  },
  settingsFields: [
    { key: 'rounds', label: 'Runden', type: 'number', min: 1, max: 10, hint: 'Jede Runde: neues Wort, neuer Spion.' },
    { key: 'clueRounds', label: 'Hinweise pro Person', type: 'number', min: 1, max: 3 },
    { key: 'clueSeconds', label: 'Zeit pro Hinweis', type: 'number', min: 10, max: 90, step: 5, unit: 's' },
    { key: 'voteSeconds', label: 'Diskutieren und abstimmen', type: 'number', min: 30, max: 240, step: 10, unit: 's' },
    { key: 'spyKnowsCategory', label: 'Spion kennt die Kategorie', type: 'toggle', hint: 'Macht es für den Spion leichter.' },
    {
      key: 'categories',
      label: 'Kategorien',
      type: 'tags',
      suggestions: CATEGORY_IDS.map((id) => CATEGORIES[id].label),
      maxItems: CATEGORY_IDS.length,
      hint: 'Aus diesen Kategorien kommen die Wörter.',
    },
  ],
  defaultSettings: {
    rounds: 4,
    clueRounds: 1,
    clueSeconds: 30,
    voteSeconds: 90,
    spyKnowsCategory: true,
    categories: CATEGORY_IDS.map((id) => CATEGORIES[id].label),
  },

  setup(ctx, players, settings: Settings) {
    const labels = Array.isArray(settings.categories) ? settings.categories.map(String) : [];
    const chosen = CATEGORY_IDS.filter((id) => labels.some((l) => foldAnswer(l) === foldAnswer(CATEGORIES[id].label)));
    const s: SpState = {
      players,
      phase: 'reveal',
      deadline: null,
      round: 0,
      rounds: numberSetting(settings, 'rounds', 4, 1, 10),
      clueRounds: numberSetting(settings, 'clueRounds', 1, 1, 3),
      clueSeconds: numberSetting(settings, 'clueSeconds', 30, 10, 90),
      voteSeconds: numberSetting(settings, 'voteSeconds', 90, 30, 240),
      spyKnowsCategory: boolSetting(settings, 'spyKnowsCategory', true),
      categories: chosen.length ? chosen : CATEGORY_IDS,
      usedWords: [],
      category: '',
      word: '',
      spy: players[0].id,
      order: [],
      turn: 0,
      clues: [],
      ready: [],
      votes: {},
      accused: null,
      caught: false,
      options: [],
      guess: null,
      guessedRight: false,
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      gained: {},
      absent: [],
      history: [],
    };
    startRound(ctx, s);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw)) return;
    switch (raw.type) {
      case 'ready': {
        if (s.phase !== 'reveal' || s.ready.includes(playerId)) return;
        s.ready.push(playerId);
        if (present(s).every((p) => s.ready.includes(p.id))) nextTurn(ctx, s);
        return;
      }
      case 'clue': {
        if (currentTurn(s) !== playerId) return;
        const text = filterWords(cleanText(raw.text, CLUE_MAX));
        if (!text) return;
        // Das Wort selbst zu sagen, ist verboten.
        if (playerId !== s.spy && foldAnswer(text).includes(foldAnswer(s.word))) return;
        s.clues.push({ playerId, text, lap: Math.floor(s.turn / s.order.length) });
        s.turn += 1;
        nextTurn(ctx, s);
        return;
      }
      case 'vote': {
        if (s.phase !== 'vote') return;
        const target = String(raw.target ?? '');
        if (target === playerId || !s.players.some((p) => p.id === target)) return;
        s.votes[playerId] = target;
        if (allVoted(s)) {
          ctx.clearTimer('phase');
          closeVote(ctx, s);
        }
        return;
      }
      case 'guess': {
        if (s.phase !== 'guess' || playerId !== s.spy || s.guess !== null) return;
        const guess = String(raw.word ?? '');
        if (!s.options.includes(guess)) return;
        s.guess = guess;
        s.guessedRight = guess === s.word;
        ctx.clearTimer('phase');
        finishRound(ctx, s);
        return;
      }
    }
  },

  onTimer(ctx, s, id) {
    if (id !== 'phase') return;
    switch (s.phase) {
      case 'reveal':
        nextTurn(ctx, s);
        break;
      case 'clue':
        // Zu langsam: Hinweis fällt weg.
        s.clues.push({ playerId: currentTurn(s)!, text: '…', lap: Math.floor(s.turn / s.order.length) });
        s.turn += 1;
        nextTurn(ctx, s);
        break;
      case 'vote':
        closeVote(ctx, s);
        break;
      case 'guess':
        finishRound(ctx, s);
        break;
      case 'result':
        if (s.round >= s.rounds) {
          s.phase = 'over';
          s.deadline = null;
        } else startRound(ctx, s);
        break;
    }
  },

  onPlayerLeave(ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
    if (s.phase === 'clue' && currentTurn(s) === playerId) {
      s.clues.push({ playerId, text: '…', lap: Math.floor(s.turn / s.order.length) });
      s.turn += 1;
      nextTurn(ctx, s);
    } else if (s.phase === 'vote' && present(s).length && allVoted(s)) {
      ctx.clearTimer('phase');
      closeVote(ctx, s);
    } else if (s.phase === 'reveal' && present(s).length && present(s).every((p) => s.ready.includes(p.id))) {
      nextTurn(ctx, s);
    }
  },
  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((id) => id !== playerId);
  },

  view(s, playerId) {
    const isSpy = playerId === s.spy;
    const revealed = s.phase === 'result' || s.phase === 'over';
    const voteCounts: Record<PlayerId, number> = {};
    if (revealed || s.phase === 'guess') for (const t of Object.values(s.votes)) voteCounts[t] = (voteCounts[t] ?? 0) + 1;
    return {
      phase: s.phase,
      deadline: s.deadline,
      round: s.round,
      rounds: s.rounds,
      clueRounds: s.clueRounds,
      category: !playerId ? null : !isSpy || s.spyKnowsCategory || revealed ? CATEGORIES[s.category]?.label ?? null : null,
      me: playerId
        ? {
            role: isSpy ? 'spy' : 'agent',
            word: isSpy && !revealed ? null : s.word,
            ready: s.ready.includes(playerId),
            vote: s.votes[playerId] ?? null,
          }
        : null,
      turn: currentTurn(s),
      order: s.order,
      clues: s.clues,
      players: s.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        score: s.scores[p.id] ?? 0,
        gained: revealed ? (s.gained[p.id] ?? 0) : null,
        absent: s.absent.includes(p.id),
        voted: Boolean(s.votes[p.id]),
        ready: s.ready.includes(p.id),
      })),
      votesIn: Object.keys(s.votes).length,
      voteCounts: revealed || s.phase === 'guess' ? voteCounts : null,
      votes: revealed ? s.votes : null,
      accused: revealed || s.phase === 'guess' ? s.accused : null,
      spy: revealed || s.phase === 'guess' ? s.spy : null,
      word: revealed ? s.word : null,
      caught: revealed ? s.caught : null,
      guess: revealed ? s.guess : null,
      guessedRight: revealed ? s.guessedRight : null,
      // Nur der Spion sieht die Auswahl, alle anderen sehen nur, dass er rät.
      options: s.phase === 'guess' && isSpy ? s.options : null,
    };
  },

  isOver(s) {
    return s.phase === 'over';
  },

  results(s) {
    return s.players.map((p) => ({ playerId: p.id, points: s.scores[p.id] ?? 0 }));
  },
};

export default spion;
