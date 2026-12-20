import {
  type GameContext,
  type GameModule,
  type GamePlayer,
  type PlayerId,
  type Settings,
  isRecord,
  numberSetting,
  shuffle,
} from '../../packages/shared/src/game-sdk.ts';
import { cleanText, filterWords, foldAnswer } from '../../packages/shared/src/text.ts';
import { WORDS_EASY, WORDS_HARD, WORDS_MEDIUM } from './words.ts';

/**
 * Chribble – einer zeichnet, alle anderen raten.
 *
 * Die Zeichnung ist ein Protokoll von Operationen (Striche, Füllungen).
 * Neue Striche gehen als Echtzeit-Frames an alle; Rückgängig und Löschen
 * schicken das ganze Protokoll neu. Alle paar Sekunden kommt es ohnehin
 * vollständig, damit Zuschauer und Nachzügler aufholen.
 */

export const CANVAS_W = 800;
export const CANVAS_H = 600;
export const PALETTE = [
  '#111318', '#ffffff', '#8a90a0', '#c81219', '#ff6b70', '#fb923c', '#facc15', '#a3e635',
  '#2f9e5f', '#2dd4bf', '#4ea8ff', '#3c4fd0', '#c084fc', '#f472b6', '#8b5a2b', '#f1c9a5',
];
export const SIZES = [4, 10, 22, 44];

export type CzOp =
  | { t: 's'; id: number; c: number; w: number; p: number[] }
  | { t: 'f'; id: number; c: number; x: number; y: number };

export type CzPhase = 'choosing' | 'drawing' | 'reveal' | 'over';

export interface FeedEntry {
  id: number;
  kind: 'guess' | 'close' | 'correct' | 'solved' | 'system';
  playerId?: PlayerId;
  text: string;
  /** Nur für diese Person sichtbar (z. B. «knapp daneben»). */
  to?: PlayerId;
  /** Nur für Zeichner und alle, die es schon haben. */
  solvedOnly?: boolean;
}

export interface CzState {
  players: GamePlayer[];
  absent: PlayerId[];
  totalRounds: number;
  drawSeconds: number;
  wordPool: string[];
  round: number;
  queue: PlayerId[];
  phase: CzPhase;
  turn: number;
  drawer: PlayerId | null;
  options: string[];
  word: string;
  deadline: number | null;
  turnStart: number;
  guessed: PlayerId[];
  hints: number[];
  scores: Record<PlayerId, number>;
  turnPoints: Record<PlayerId, number>;
  feed: FeedEntry[];
  feedId: number;
  // Zeichnung
  ops: CzOp[];
  ver: number;
  sentVer: number;
  sentLen: number;
  frameFrom: number;
  frameFull: boolean;
  resync: PlayerId[];
  frameResync: PlayerId[];
  sinceFull: number;
}

const CHOOSE_MS = 15_000;
const REVEAL_MS = 7_000;
const MAX_OPS = 6000;
const MAX_POINTS = 160;
const FULL_EVERY_MS = 4000;

function present(s: CzState) {
  return s.players.filter((p) => !s.absent.includes(p.id));
}

function guessers(s: CzState) {
  return present(s).filter((p) => p.id !== s.drawer);
}

function nameOf(s: CzState, id: PlayerId | null) {
  return s.players.find((p) => p.id === id)?.name ?? 'Jemand';
}

function feed(s: CzState, entry: Omit<FeedEntry, 'id'>) {
  s.feed.push({ ...entry, id: ++s.feedId });
  if (s.feed.length > 60) s.feed.splice(0, s.feed.length - 60);
}

function clearDrawing(s: CzState) {
  s.ops = [];
  s.ver++;
}

function drawWords(ctx: GameContext, s: CzState, n: number) {
  if (s.wordPool.length < n) s.wordPool = shuffle(defaultPool(), ctx.random);
  return s.wordPool.splice(0, n);
}

function defaultPool() {
  return [...new Set([...WORDS_EASY, ...WORDS_MEDIUM, ...WORDS_HARD])];
}

/** Nächster Zug: nächste Person in der Reihe, sonst nächste Runde. */
function nextTurn(ctx: GameContext, s: CzState) {
  ctx.clearTimer('hint');
  while (true) {
    if (s.queue.length === 0) {
      if (s.round >= s.totalRounds) {
        s.phase = 'over';
        s.deadline = null;
        s.drawer = null;
        ctx.clearTimer('phase');
        return;
      }
      s.round += 1;
      s.queue = present(s).map((p) => p.id);
      if (s.queue.length === 0) {
        s.phase = 'over';
        return;
      }
    }
    const next = s.queue.shift()!;
    if (!s.absent.includes(next)) {
      s.drawer = next;
      break;
    }
  }
  s.turn += 1;
  s.phase = 'choosing';
  s.options = drawWords(ctx, s, 3);
  s.word = '';
  s.guessed = [];
  s.hints = [];
  s.turnPoints = {};
  clearDrawing(s);
  s.deadline = ctx.setTimer('phase', CHOOSE_MS);
}

function startDrawing(ctx: GameContext, s: CzState, word: string) {
  s.word = word;
  s.options = [];
  s.phase = 'drawing';
  s.turnStart = ctx.now();
  s.deadline = ctx.setTimer('phase', s.drawSeconds * 1000);
  scheduleHint(ctx, s);
  feed(s, { kind: 'system', text: `${nameOf(s, s.drawer)} zeichnet.` });
}

/** Buchstaben-Tipps nach 50 % und 75 % der Zeit (bei kurzen Wörtern nur einer). */
function scheduleHint(ctx: GameContext, s: CzState) {
  const letters = [...s.word].filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
  const maxHints = letters <= 3 ? 0 : letters <= 5 ? 1 : 2;
  if (s.hints.length >= maxHints) return;
  const fraction = s.hints.length === 0 ? 0.5 : 0.75;
  const at = s.turnStart + s.drawSeconds * 1000 * fraction;
  ctx.setTimer('hint', Math.max(0, at - ctx.now()));
}

function revealHint(ctx: GameContext, s: CzState) {
  const candidates = [...s.word].map((c, i) => ({ c, i })).filter(({ c, i }) => /[\p{L}\p{N}]/u.test(c) && !s.hints.includes(i));
  if (candidates.length > 1) s.hints.push(candidates[Math.floor(ctx.random() * candidates.length)].i);
  scheduleHint(ctx, s);
}

function endTurn(ctx: GameContext, s: CzState) {
  ctx.clearTimer('hint');
  s.phase = 'reveal';
  s.deadline = ctx.setTimer('phase', REVEAL_MS);
  const count = s.guessed.length;
  feed(s, { kind: 'system', text: count === 0 ? `Niemand hat «${s.word}» erraten.` : `Das Wort war «${s.word}».` });
}

/** Für Tippfehler: höchstens ein Zeichen daneben (ab fünf Buchstaben). */
export function isClose(a: string, b: string): boolean {
  if (b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length] === 1;
}

function guess(ctx: GameContext, s: CzState, playerId: PlayerId, raw: unknown) {
  const text = filterWords(cleanText(raw, 60));
  if (!text) return;
  const solved = playerId === s.drawer || s.guessed.includes(playerId);
  const folded = foldAnswer(text);
  const target = foldAnswer(s.word);
  if (s.phase !== 'drawing') {
    feed(s, { kind: 'guess', playerId, text });
    return;
  }
  if (solved) {
    // Wer es schon weiss, schreibt nur für Eingeweihte – und nie das Wort.
    if (folded.includes(target)) return;
    feed(s, { kind: 'solved', playerId, text, solvedOnly: true });
    return;
  }
  if (folded === target) {
    const total = s.drawSeconds * 1000;
    const left = Math.max(0, (s.deadline ?? ctx.now()) - ctx.now());
    const first = s.guessed.length === 0;
    const points = Math.max(50, Math.round(300 * (left / total))) + (first ? 50 : 0);
    s.guessed.push(playerId);
    s.scores[playerId] = (s.scores[playerId] ?? 0) + points;
    s.turnPoints[playerId] = (s.turnPoints[playerId] ?? 0) + points;
    if (s.drawer) {
      const bonus = 60;
      s.scores[s.drawer] = (s.scores[s.drawer] ?? 0) + bonus;
      s.turnPoints[s.drawer] = (s.turnPoints[s.drawer] ?? 0) + bonus;
    }
    feed(s, { kind: 'correct', playerId, text: `${nameOf(s, playerId)} hat es erraten!` });
    if (guessers(s).every((p) => s.guessed.includes(p.id))) endTurn(ctx, s);
    return;
  }
  if (isClose(folded, target)) feed(s, { kind: 'close', playerId, text, to: playerId });
  else feed(s, { kind: 'guess', playerId, text });
}

function mask(s: CzState) {
  return [...s.word].map((c, i) => (/[\p{L}\p{N}]/u.test(c) && !s.hints.includes(i) ? '_' : c)).join('');
}

const intIn = (v: unknown, min: number, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

export const chribble: GameModule<CzState> = {
  meta: {
    id: 'chribble',
    name: 'Chribble',
    tagline: 'Eine Person chritzlet, alle anderen raten – wer schneller ist, holt mehr.',
    description:
      'Reihum zeichnet eine Person einen Begriff, die anderen tippen ihre Tipps. Je schneller du richtig liegst, desto mehr Punkte. Die Zeichnerin bekommt Punkte für jede Person, die es errät.',
    minPlayers: 2,
    maxPlayers: 16,
    durationMin: 15,
    version: '1.0.0',
    enabled: true,
    accent: '#f472b6',
    tags: ['Zeichnen', 'Raten', 'Kreativ'],
  },
  settingsFields: [
    { key: 'rounds', label: 'Runden', type: 'number', min: 1, max: 5 },
    { key: 'drawSeconds', label: 'Zeit zum Zeichnen', type: 'number', min: 40, max: 180, step: 10, unit: 's' },
    {
      key: 'words',
      label: 'Begriffe',
      type: 'select',
      options: [
        { value: 'mixed', label: 'Gemischt' },
        { value: 'easy', label: 'Einfach' },
        { value: 'swiss', label: 'Schweiz & Gaming' },
        { value: 'hard', label: 'Knifflig' },
      ],
    },
    { key: 'custom', label: 'Eigene Begriffe', type: 'tags', suggestions: ['SwissHub', 'Discord-Server', 'Zockabend', 'Ragequit'], maxItems: 40, hint: 'Werden zusätzlich in die Auswahl gemischt.' },
  ],
  defaultSettings: { rounds: 2, drawSeconds: 80, words: 'mixed', custom: [] },

  setup(ctx, players, settings: Settings) {
    const kind = String(settings.words ?? 'mixed');
    let base: string[] =
      kind === 'easy' ? WORDS_EASY : kind === 'hard' ? [...WORDS_HARD, ...WORDS_MEDIUM.slice(0, 30)] : kind === 'swiss' ? [...WORDS_MEDIUM, ...WORDS_HARD] : defaultPool();
    const custom = Array.isArray(settings.custom) ? settings.custom.map((w) => filterWords(cleanText(w, 28))).filter((w) => w.length >= 2) : [];
    base = [...new Set([...base, ...custom, ...custom])];
    const s: CzState = {
      players,
      absent: [],
      totalRounds: numberSetting(settings, 'rounds', 2, 1, 5),
      drawSeconds: numberSetting(settings, 'drawSeconds', 80, 40, 180),
      wordPool: shuffle(base, ctx.random),
      round: 0,
      queue: [],
      phase: 'choosing',
      turn: 0,
      drawer: null,
      options: [],
      word: '',
      deadline: null,
      turnStart: 0,
      guessed: [],
      hints: [],
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      turnPoints: {},
      feed: [],
      feedId: 0,
      ops: [],
      ver: 0,
      sentVer: 0,
      sentLen: 0,
      frameFrom: 0,
      frameFull: false,
      resync: [],
      frameResync: [],
      sinceFull: 0,
    };
    nextTurn(ctx, s);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw)) return;
    switch (raw.type) {
      case 'choose': {
        if (s.phase !== 'choosing' || playerId !== s.drawer) return;
        const index = intIn(raw.index, 0, s.options.length - 1);
        if (index === null) return;
        startDrawing(ctx, s, s.options[index]);
        return;
      }
      case 'guess':
        if (s.phase === 'over') return;
        guess(ctx, s, playerId, raw.text);
        return;
      case 'skip': {
        // Zeichner gibt auf.
        if (s.phase !== 'drawing' || playerId !== s.drawer) return;
        endTurn(ctx, s);
        return;
      }
    }
  },

  onInput(ctx, s, playerId, raw) {
    if (!isRecord(raw)) return;
    if (raw.t === 'sync') {
      if (!s.resync.includes(playerId)) s.resync.push(playerId);
      return;
    }
    if (s.phase !== 'drawing' || playerId !== s.drawer) return;
    const id = intIn(raw.id, 0, 1e9);
    switch (raw.t) {
      case 's': {
        if (s.ops.length >= MAX_OPS || id === null || !Array.isArray(raw.p)) return;
        const c = intIn(raw.c, 0, PALETTE.length - 1);
        const w = intIn(raw.w, 0, SIZES.length - 1);
        if (c === null || w === null) return;
        const p: number[] = [];
        for (let i = 0; i + 1 < Math.min(raw.p.length, MAX_POINTS); i += 2) {
          const x = intIn(raw.p[i], 0, CANVAS_W);
          const y = intIn(raw.p[i + 1], 0, CANVAS_H);
          if (x === null || y === null) return;
          p.push(x, y);
        }
        if (p.length < 2) return;
        s.ops.push({ t: 's', id, c, w, p });
        return;
      }
      case 'f': {
        if (s.ops.length >= MAX_OPS || id === null) return;
        const c = intIn(raw.c, 0, PALETTE.length - 1);
        const x = intIn(raw.x, 0, CANVAS_W - 1);
        const y = intIn(raw.y, 0, CANVAS_H - 1);
        if (c === null || x === null || y === null) return;
        s.ops.push({ t: 'f', id, c, x, y });
        return;
      }
      case 'u': {
        const last = s.ops.at(-1);
        if (!last) return;
        s.ops = s.ops.filter((o) => o.id !== last.id);
        s.ver++;
        return;
      }
      case 'c':
        if (s.ops.length) clearDrawing(s);
        return;
    }
  },

  tickMs: 50,

  onTick(_ctx, s, dt) {
    s.sinceFull += dt;
    const periodic = s.sinceFull >= FULL_EVERY_MS && s.ops.length > 0;
    s.frameFull = s.ver !== s.sentVer || periodic;
    if (s.frameFull) s.sinceFull = 0;
    s.sentVer = s.ver;
    s.frameFrom = s.frameFull ? s.ops.length : Math.min(s.sentLen, s.ops.length);
    s.sentLen = s.ops.length;
    s.frameResync = s.resync;
    s.resync = [];
  },

  frame(s, playerId) {
    if (s.frameFull || (playerId && s.frameResync.includes(playerId))) return { turn: s.turn, full: true, ops: s.ops };
    if (s.frameFrom < s.sentLen) return { turn: s.turn, from: s.frameFrom, ops: s.ops.slice(s.frameFrom, s.sentLen) };
    return null;
  },

  onTimer(ctx, s, id) {
    if (id === 'hint') {
      if (s.phase === 'drawing') revealHint(ctx, s);
      return;
    }
    if (id !== 'phase') return;
    if (s.phase === 'choosing') startDrawing(ctx, s, s.options[Math.floor(ctx.random() * s.options.length)] ?? 'Haus');
    else if (s.phase === 'drawing') endTurn(ctx, s);
    else if (s.phase === 'reveal') nextTurn(ctx, s);
  },

  onPlayerLeave(ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
    if (playerId === s.drawer && (s.phase === 'drawing' || s.phase === 'choosing')) {
      feed(s, { kind: 'system', text: `${nameOf(s, playerId)} ist weg – nächster Zug.` });
      if (s.phase === 'drawing') endTurn(ctx, s);
      else nextTurn(ctx, s);
      return;
    }
    if (s.phase === 'drawing' && guessers(s).length > 0 && guessers(s).every((p) => s.guessed.includes(p.id))) endTurn(ctx, s);
  },

  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((id) => id !== playerId);
    if (!s.resync.includes(playerId)) s.resync.push(playerId);
  },

  chat(s, playerId) {
    if (s.phase !== 'drawing') return { write: 'all', read: ['all', 'solved'] };
    const insider = playerId !== null && (playerId === s.drawer || s.guessed.includes(playerId));
    if (insider) return { write: 'solved', read: ['all', 'solved'], hint: 'Du kennst das Wort – nur Eingeweihte lesen mit.' };
    return { write: 'all', read: ['all'] };
  },

  view(s, playerId) {
    const isDrawer = playerId !== null && playerId === s.drawer;
    const insider = isDrawer || (playerId !== null && s.guessed.includes(playerId));
    const showWord = s.phase === 'reveal' || s.phase === 'over' || (s.phase === 'drawing' && insider);
    return {
      phase: s.phase,
      round: s.round,
      totalRounds: s.totalRounds,
      turn: s.turn,
      deadline: s.deadline,
      drawSeconds: s.drawSeconds,
      drawer: s.drawer,
      isDrawer,
      options: isDrawer && s.phase === 'choosing' ? s.options : null,
      word: showWord ? s.word : null,
      mask: s.phase === 'drawing' ? mask(s) : null,
      guessed: s.guessed,
      turnPoints: s.turnPoints,
      players: s.players.map((p) => ({ id: p.id, name: p.name, color: p.color, avatar: p.avatar, score: s.scores[p.id] ?? 0, absent: s.absent.includes(p.id) })),
      feed: s.feed
        .filter((f) => (!f.to || f.to === playerId) && (!f.solvedOnly || insider || s.phase !== 'drawing'))
        .slice(-40)
        .map(({ id, kind, playerId: pid, text }) => ({ id, kind, playerId: pid, text })),
    };
  },

  isOver(s) {
    return s.phase === 'over';
  },

  results(s) {
    return s.players.map((p) => ({ playerId: p.id, points: s.scores[p.id] ?? 0 }));
  },
};

export default chribble;
