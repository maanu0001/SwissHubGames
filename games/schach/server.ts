import { type GameContext, type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord } from '../../packages/shared/src/game-sdk.ts';
import { type Color, type Outcome, START_FEN, applyMove, canMate, findMove, legalMoves, outcomeAfterMove, parseFen, repetitionKey, san, toFen } from './engine.ts';

/**
 * Schach – eins gegen eins, wie auf chess.com: Bedenkzeit mit Inkrement,
 * alle Regeln (Rochade, en passant, Umwandlung, Remis-Regeln),
 * Aufgeben, Remis anbieten. Die Uhr startet erst nach dem ersten Zug.
 */

export const TIME_CONTROLS: Record<string, { label: string; base: number; inc: number }> = {
  '1+0': { label: '1 min (Bullet)', base: 60, inc: 0 },
  '2+1': { label: '2 | 1 (Bullet)', base: 120, inc: 1 },
  '3+0': { label: '3 min (Blitz)', base: 180, inc: 0 },
  '3+2': { label: '3 | 2 (Blitz)', base: 180, inc: 2 },
  '5+0': { label: '5 min (Blitz)', base: 300, inc: 0 },
  '10+0': { label: '10 min (Rapid)', base: 600, inc: 0 },
  '15+10': { label: '15 | 10 (Rapid)', base: 900, inc: 10 },
  '30+0': { label: '30 min (Classic)', base: 1800, inc: 0 },
};
/** So lange hat man für den allerersten eigenen Zug Zeit. */
export const FIRST_MOVE_MS = 45_000;

export interface MoveRecord {
  san: string;
  from: number;
  to: number;
  /** Stellung nach dem Zug. */
  fen: string;
  /** Verbrauchte Zeit in ms. */
  spent: number;
}

export interface ChessState {
  players: GamePlayer[];
  white: PlayerId;
  black: PlayerId;
  fen: string;
  history: string[];
  moves: MoveRecord[];
  control: string;
  /** Restzeit in ms. */
  clock: Record<Color, number>;
  /** Wann der laufende Zug begann (Serverzeit). */
  turnStarted: number;
  drawOffer: Color | null;
  outcome: Outcome | null;
  /** Ende gezeigt, jetzt dürfen die Resultate kommen. */
  outroDone: boolean;
  absent: PlayerId[];
}

const colorOf = (s: ChessState, id: PlayerId): Color | null => (id === s.white ? 'w' : id === s.black ? 'b' : null);
const untimed = (s: ChessState) => !TIME_CONTROLS[s.control];
/** Läuft die Uhr schon? Erst wenn beide Seiten ihren ersten Zug gemacht haben. */
const clockRunning = (s: ChessState) => s.moves.length >= 2;

function armTimer(ctx: GameContext, s: ChessState) {
  if (s.outcome) return;
  const turn = parseFen(s.fen).turn;
  s.turnStarted = ctx.now();
  if (!clockRunning(s)) ctx.setTimer('flag', FIRST_MOVE_MS);
  else if (!untimed(s)) ctx.setTimer('flag', s.clock[turn]);
  else ctx.clearTimer('flag');
}

/** So lange bleibt das Brett nach dem Ende stehen (Matt-Animation), dann kommen die Resultate. */
export const OUTRO_MS = 3500;

function finish(ctx: GameContext, s: ChessState, o: Outcome) {
  s.outcome = o;
  s.drawOffer = null;
  ctx.clearTimer('flag');
  ctx.setTimer('outro', OUTRO_MS);
}

const schach: GameModule<ChessState> = {
  meta: {
    id: 'schach',
    name: 'Schach',
    tagline: 'Der Klassiker – mit Uhr, Remis-Angebot und allem Drum und Dran.',
    description:
      'Schach für zwei, aufgebaut wie auf chess.com: Ziehen per Klick oder Drag-and-drop, mögliche Züge als Punkte, Vorauszug (Premove), Zugliste, geschlagene Figuren mit Materialvorteil und eine Schachuhr mit Inkrement. Alle Regeln inklusive Rochade, en passant, Umwandlung, Patt, dreifacher Wiederholung und 50-Züge-Regel.',
    minPlayers: 2,
    maxPlayers: 2,
    durationMin: 15,
    version: '1.1.0',
    enabled: true,
    accent: '#81b64c',
    tags: ['1 gegen 1', 'Strategie', 'Klassiker'],
  },
  settingsFields: [
    {
      key: 'control',
      label: 'Bedenkzeit',
      type: 'select',
      options: [...Object.entries(TIME_CONTROLS).map(([value, t]) => ({ value, label: t.label })), { value: 'none', label: 'Ohne Uhr' }],
    },
    {
      key: 'color',
      label: 'Farben',
      type: 'select',
      options: [
        { value: 'random', label: 'Zufällig' },
        { value: 'host', label: 'Gastgeber spielt Weiss' },
      ],
    },
  ],
  defaultSettings: { control: '10+0', color: 'random' },

  setup(ctx, players, settings: Settings) {
    const control = typeof settings.control === 'string' && (TIME_CONTROLS[settings.control] || settings.control === 'none') ? settings.control : '10+0';
    const flip = settings.color === 'host' ? false : ctx.random() < 0.5;
    const [a, b] = players;
    const base = (TIME_CONTROLS[control]?.base ?? 0) * 1000;
    const s: ChessState = {
      players,
      white: flip ? (b?.id ?? a.id) : a.id,
      black: flip ? a.id : (b?.id ?? a.id),
      fen: START_FEN,
      history: [repetitionKey(parseFen(START_FEN))],
      moves: [],
      control,
      clock: { w: base, b: base },
      turnStarted: ctx.now(),
      drawOffer: null,
      outcome: null,
      outroDone: false,
      absent: [],
    };
    armTimer(ctx, s);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw) || s.outcome) return;
    const me = colorOf(s, playerId);
    if (!me) return;
    const pos = parseFen(s.fen);
    switch (raw.type) {
      case 'move': {
        if (pos.turn !== me) return;
        const m = findMove(pos, Number(raw.from), Number(raw.to), typeof raw.promo === 'string' ? raw.promo : undefined);
        if (!m) return;
        const spent = ctx.now() - s.turnStarted;
        if (clockRunning(s) && !untimed(s)) {
          s.clock[me] -= spent;
          if (s.clock[me] <= 0) {
            s.clock[me] = 0;
            const them = me === 'w' ? 'b' : 'w';
            finish(ctx, s, canMate(pos.board, them) ? { result: 'timeout', winner: them } : { result: 'timeout-draw', winner: null });
            return;
          }
        }
        const notation = san(pos, m);
        const next = applyMove(pos, m);
        // Inkrement erst, wenn die Uhr läuft (wie auf chess.com nach dem ersten Zugpaar)
        if (clockRunning(s) && !untimed(s)) s.clock[me] += (TIME_CONTROLS[s.control]?.inc ?? 0) * 1000;
        s.fen = toFen(next);
        s.history.push(repetitionKey(next));
        s.moves.push({ san: notation, from: m.from, to: m.to, fen: s.fen, spent });
        // Ein offenes Remisangebot des Gegners verfällt mit dem eigenen Zug.
        if (s.drawOffer && s.drawOffer !== me) s.drawOffer = null;
        const o = outcomeAfterMove(next, s.history);
        if (o) finish(ctx, s, o);
        else armTimer(ctx, s);
        return;
      }
      case 'resign': {
        // Vor dem ersten Zug: Partie abbrechen statt aufgeben
        finish(ctx, s, { result: 'resign', winner: me === 'w' ? 'b' : 'w' });
        return;
      }
      case 'draw-offer': {
        if (s.drawOffer === me) return;
        if (s.drawOffer && s.drawOffer !== me) {
          finish(ctx, s, { result: 'agreement', winner: null });
          return;
        }
        s.drawOffer = me;
        return;
      }
      case 'draw-accept': {
        if (s.drawOffer && s.drawOffer !== me) finish(ctx, s, { result: 'agreement', winner: null });
        return;
      }
      case 'draw-decline': {
        if (s.drawOffer && s.drawOffer !== me) s.drawOffer = null;
        return;
      }
    }
  },

  onTimer(ctx, s, id) {
    if (id === 'outro') {
      s.outroDone = true;
      return;
    }
    if (id !== 'flag' || s.outcome) return;
    const pos = parseFen(s.fen);
    const me = pos.turn;
    const them = me === 'w' ? 'b' : 'w';
    if (!clockRunning(s)) {
      // Erster Zug nicht gemacht: verloren wegen Abwesenheit.
      finish(ctx, s, { result: 'abandon', winner: them });
      return;
    }
    s.clock[me] = 0;
    finish(ctx, s, canMate(pos.board, them) ? { result: 'timeout', winner: them } : { result: 'timeout-draw', winner: null });
  },

  onPlayerLeave(_ctx, s, playerId) {
    if (!s.absent.includes(playerId)) s.absent.push(playerId);
  },
  onPlayerReturn(_ctx, s, playerId) {
    s.absent = s.absent.filter((x) => x !== playerId);
  },

  view(s, playerId) {
    const me = playerId ? colorOf(s, playerId) : null;
    const pos = parseFen(s.fen);
    return {
      fen: s.fen,
      white: s.white,
      black: s.black,
      me,
      moves: s.moves.map((m) => ({ san: m.san, from: m.from, to: m.to, fen: m.fen, spent: m.spent })),
      control: s.control,
      increment: TIME_CONTROLS[s.control]?.inc ?? 0,
      clock: s.clock,
      running: s.outcome ? null : pos.turn,
      clockRunning: clockRunning(s) && !untimed(s) && !s.outcome,
      untimed: untimed(s),
      turnStarted: s.turnStarted,
      firstMoveMs: FIRST_MOVE_MS,
      drawOffer: s.drawOffer,
      outcome: s.outcome,
      absent: s.absent,
      legal: me === pos.turn && !s.outcome ? legalMoves(pos).length : 0,
    };
  },

  isOver(s) {
    return s.outcome !== null && s.outroDone;
  },
  results(s) {
    const pts = (c: Color) => (!s.outcome ? 0 : s.outcome.winner === c ? 2 : s.outcome.winner === null ? 1 : 0);
    return [
      { playerId: s.white, points: pts('w') },
      { playerId: s.black, points: pts('b') },
    ];
  },
};

export default schach;
