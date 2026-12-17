import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord, numberSetting } from '../../packages/shared/src/game-sdk.ts';

/**
 * Zack! – Reaktionsduell. Warten … warten … ZACK! Wer zuerst tippt, gewinnt
 * die Runde. Wer zu früh tippt oder auf eine Finte hereinfällt, verliert Punkte.
 *
 * Die Reaktionszeit misst der Browser (ab dem Moment, in dem das Signal
 * sichtbar wird) – so zählt das Netz nicht. Unter 90 ms gilt als geraten.
 */

export type ZackKind = 'green' | 'murmeli' | 'number';
export type ZackPhase = 'intro' | 'wait' | 'go' | 'result' | 'over';

export interface ZackRound {
  kind: ZackKind;
  /** Finte: Sieht aus wie das Signal, ist es aber nicht. */
  fake: boolean;
  /** Bei `number`: Zahl, bei der man tippen soll. */
  target?: number;
}

export interface ZackState {
  players: GamePlayer[];
  absent: PlayerId[];
  totalRounds: number;
  round: number;
  phase: ZackPhase;
  current: ZackRound | null;
  /** Bei `number`: angezeigte Zahlen in Reihenfolge. */
  sequence: number[];
  deadline: number | null;
  goAt: number;
  waitStart: number;
  taps: Record<PlayerId, { ms: number | null; early: boolean }>;
  scores: Record<PlayerId, number>;
  best: Record<PlayerId, number>;
  lastPoints: Record<PlayerId, number>;
}

export const MIN_HUMAN_MS = 90;
const MAX_MS = 2500;
const INTRO_MS = 3000;
const RESULT_MS = 3500;
const POINTS = [5, 3, 2];

function present(s: ZackState) {
  return s.players.filter((p) => !s.absent.includes(p.id));
}

function nextRound(ctx: GameContext, s: ZackState) {
  s.round += 1;
  if (s.round > s.totalRounds) {
    s.phase = 'over';
    s.deadline = null;
    s.current = null;
    return;
  }
  const r = ctx.random();
  const kind: ZackKind = s.round <= 2 ? 'green' : r < 0.45 ? 'green' : r < 0.75 ? 'murmeli' : 'number';
  const fake = s.round > 2 && kind !== 'number' && ctx.random() < 0.25;
  s.current = { kind, fake };
  s.sequence = [];
  if (kind === 'number') {
    const target = 1 + Math.floor(ctx.random() * 9);
    s.current.target = target;
    const len = 3 + Math.floor(ctx.random() * 4);
    for (let i = 0; i < len; i++) {
      let n = 1 + Math.floor(ctx.random() * 9);
      if (n === target) n = (n % 9) + 1;
      s.sequence.push(n);
    }
    s.sequence.push(target);
  }
  s.taps = {};
  s.lastPoints = {};
  s.phase = 'wait';
  // Bei Zahlen läuft die Folge im Browser; das Signal kommt nach der Folge.
  const wait = kind === 'number' ? s.sequence.length * 650 : 1500 + ctx.random() * 3500;
  s.goAt = 0;
  s.waitStart = ctx.now();
  s.deadline = null;
  ctx.setTimer('go', wait);
}

function finishRound(ctx: GameContext, s: ZackState) {
  ctx.clearTimer('go');
  ctx.clearTimer('limit');
  const fake = s.current?.fake ?? false;
  const valid = Object.entries(s.taps)
    .filter(([, t]) => !t.early && t.ms !== null && !fake)
    .sort((a, b) => a[1].ms! - b[1].ms!);
  valid.forEach(([id, t], i) => {
    const pts = POINTS[i] ?? 1;
    s.scores[id] = (s.scores[id] ?? 0) + pts;
    s.lastPoints[id] = pts;
    s.best[id] = Math.min(s.best[id] ?? Infinity, t.ms!);
  });
  for (const [id, t] of Object.entries(s.taps)) {
    if (t.early || fake) {
      s.scores[id] = (s.scores[id] ?? 0) - 2;
      s.lastPoints[id] = -2;
    }
  }
  s.phase = 'result';
  s.deadline = ctx.setTimer('next', RESULT_MS);
}

function allDone(s: ZackState) {
  return present(s).every((p) => s.taps[p.id]);
}

export const zack: GameModule<ZackState> = {
  meta: {
    id: 'zack',
    name: 'Zack!',
    tagline: 'Warten … warten … ZACK! Wer zuerst tippt, gewinnt – wer zu früh tippt, verliert.',
    description:
      'Das schnellste Spiel im Magazin: Sobald das Signal kommt, tippen. Grün, das Murmeli oder die richtige Zahl – aber Vorsicht vor Finten. Zu früh oder auf die Finte reingefallen kostet zwei Punkte. Deine beste Reaktionszeit wird gemessen.',
    minPlayers: 1,
    maxPlayers: 24,
    durationMin: 3,
    version: '1.0.0',
    enabled: true,
    accent: '#3ddc97',
    tags: ['Reaktion', 'Blitz', 'Solo'],
  },
  settingsFields: [{ key: 'rounds', label: 'Runden', type: 'number', min: 5, max: 20 }],
  defaultSettings: { rounds: 10 },

  setup(ctx, players, settings: Settings) {
    const s: ZackState = {
      players,
      absent: [],
      totalRounds: numberSetting(settings, 'rounds', 10, 5, 20),
      round: 0,
      phase: 'intro',
      current: null,
      sequence: [],
      deadline: null,
      goAt: 0,
      waitStart: 0,
      taps: {},
      scores: Object.fromEntries(players.map((p) => [p.id, 0])),
      best: {},
      lastPoints: {},
    };
    s.deadline = ctx.setTimer('next', INTRO_MS);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw) || raw.type !== 'tap') return;
    if (s.taps[playerId] || (s.phase !== 'wait' && s.phase !== 'go')) return;
    if (s.phase === 'wait') {
      s.taps[playerId] = { ms: null, early: true };
    } else {
      const ms = Math.round(Number(raw.ms));
      // Unmöglich schnell oder unsinnig: wie zu früh.
      const plausible = Number.isFinite(ms) && ms >= MIN_HUMAN_MS && ms <= MAX_MS + 500 && ctx.now() - s.goAt >= ms - 400;
      s.taps[playerId] = plausible ? { ms, early: false } : { ms: null, early: true };
    }
    if (allDone(s)) finishRound(ctx, s);
  },

  onTimer(ctx, s, id) {
    if (id === 'next') nextRound(ctx, s);
    else if (id === 'go') {
      s.phase = 'go';
      s.goAt = ctx.now();
      s.deadline = ctx.setTimer('limit', s.current?.fake ? 1600 : MAX_MS);
    } else if (id === 'limit') finishRound(ctx, s);
  },

  onPlayerLeave(ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
    if ((s.phase === 'go' || s.phase === 'wait') && present(s).length > 0 && allDone(s)) finishRound(ctx, s);
  },
  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((id) => id !== playerId);
  },

  view(s, playerId) {
    const show = s.phase === 'result' || s.phase === 'over';
    return {
      phase: s.phase,
      round: s.round,
      totalRounds: s.totalRounds,
      deadline: s.phase === 'go' ? null : s.deadline,
      // Art der Runde ist bekannt; ob Finte, erst bei «go» (sonst wäre es keine).
      kind: s.current?.kind ?? null,
      target: s.current?.target ?? null,
      sequence: s.current?.kind === 'number' && s.phase !== 'intro' ? s.sequence : null,
      waitStart: s.waitStart,
      fake: s.phase === 'go' || show ? (s.current?.fake ?? false) : false,
      myTap: playerId ? (s.taps[playerId] ?? null) : null,
      tapped: Object.keys(s.taps).length,
      players: s.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        avatar: p.avatar,
        score: s.scores[p.id] ?? 0,
        best: Number.isFinite(s.best[p.id]) ? s.best[p.id] : null,
        tap: show ? (s.taps[p.id] ?? null) : s.taps[p.id] ? { ms: null, early: false } : null,
        points: show ? (s.lastPoints[p.id] ?? 0) : null,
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

export default zack;
