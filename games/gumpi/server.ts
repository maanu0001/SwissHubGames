import { type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord, numberSetting } from '../../packages/shared/src/game-sdk.ts';
import { maxScore } from './physics.ts';

/**
 * Gumpi – ein Murmeli gumpt durch Slalomstangen. Gespielt wird im Browser,
 * der Server prüft nur, ob die Punkte in der Zeit überhaupt möglich sind.
 * Unbegrenzt viele Versuche, es zählt der beste. Die anderen fliegen als
 * Geister mit.
 */

export interface GumpiState {
  players: GamePlayer[];
  seed: number;
  phase: 'intro' | 'play' | 'over';
  deadline: number | null;
  endAt: number;
  attemptStart: Record<PlayerId, number>;
  best: Record<PlayerId, number>;
  last: Record<PlayerId, number>;
  tries: Record<PlayerId, number>;
  pos: Record<PlayerId, [number, number, number]>;
  changed: boolean;
  /** In diesem Takt senden (gesetzt in onTick, gelesen pro Spieler in frame). */
  sendNow?: boolean;
  feed: { id: number; text: string }[];
  feedId: number;
}

const INTRO_MS = 3000;

export const gumpi: GameModule<GumpiState> = {
  meta: {
    id: 'gumpi',
    name: 'Gumpi',
    tagline: 'Tippen, gumpe, nicht anstossen. Nur noch ein Versuch … nur noch einer …',
    description:
      'Ein Murmeli gumpt durch die Slalomstangen. Tippen oder Leertaste lässt es hüpfen. Alle fliegen denselben Parcours, die anderen siehst du als Geister. Bis die Zeit um ist, hast du unbegrenzt Versuche – es zählt dein bester.',
    minPlayers: 1,
    maxPlayers: 24,
    durationMin: 3,
    version: '1.0.0',
    enabled: false,
    accent: '#60a5fa',
    tags: ['Arcade', 'Geschick', 'Solo'],
  },
  settingsFields: [{ key: 'minutes', label: 'Spielzeit', type: 'number', min: 1, max: 6, unit: 'min' }],
  defaultSettings: { minutes: 2 },

  setup(ctx, players, settings: Settings) {
    const s: GumpiState = {
      players,
      seed: Math.floor(ctx.random() * 1e9),
      phase: 'intro',
      deadline: null,
      endAt: 0,
      attemptStart: {},
      best: Object.fromEntries(players.map((p) => [p.id, 0])),
      last: {},
      tries: {},
      pos: {},
      changed: false,
      feed: [],
      feedId: 0,
    };
    s.deadline = ctx.setTimer('intro', INTRO_MS);
    s.endAt = ctx.setTimer('end', INTRO_MS + numberSetting(settings, 'minutes', 2, 1, 6) * 60_000);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw) || s.phase !== 'play') return;
    if (raw.type === 'start') {
      s.attemptStart[playerId] = ctx.now();
      s.tries[playerId] = (s.tries[playerId] ?? 0) + 1;
    } else if (raw.type === 'dead') {
      const start = s.attemptStart[playerId];
      if (!start) return;
      delete s.attemptStart[playerId];
      const score = Math.max(0, Math.round(Number(raw.score)));
      if (!Number.isFinite(score) || score > maxScore(ctx.now() - start + 300)) return;
      s.last[playerId] = score;
      if (score > (s.best[playerId] ?? 0)) {
        const before = Math.max(0, ...Object.entries(s.best).filter(([id]) => id !== playerId).map(([, v]) => v));
        s.best[playerId] = score;
        if (score > before && score >= 3) {
          const name = s.players.find((p) => p.id === playerId)?.name ?? 'Jemand';
          s.feed.push({ id: ++s.feedId, text: `${name} führt mit ${score}!` });
          if (s.feed.length > 5) s.feed.shift();
        }
      }
    }
  },

  onInput(_ctx, s, playerId, raw) {
    if (!isRecord(raw) || raw.t !== 'pos' || s.phase !== 'play') return;
    const d = Number(raw.d);
    const y = Number(raw.y);
    if (!Number.isFinite(d) || !Number.isFinite(y)) return;
    s.pos[playerId] = [Math.round(d), Math.round(y), raw.a ? 1 : 0];
    s.changed = true;
  },

  tickMs: 100,
  onTick(_ctx, s) {
    s.sendNow = s.changed;
    s.changed = false;
  },
  frame(s) {
    if (s.phase !== 'play' || !s.sendNow) return null;
    return { pos: s.pos };
  },

  onTimer(_ctx, s, id) {
    if (id === 'intro') {
      s.phase = 'play';
      s.deadline = s.endAt;
    } else if (id === 'end') {
      s.phase = 'over';
      s.deadline = null;
    }
  },

  view(s) {
    return {
      phase: s.phase,
      seed: s.seed,
      deadline: s.deadline,
      feed: s.feed,
      players: s.players.map((p) => ({ id: p.id, name: p.name, color: p.color, avatar: p.avatar, best: s.best[p.id] ?? 0, last: s.last[p.id] ?? null, tries: s.tries[p.id] ?? 0 })),
    };
  },

  isOver(s) {
    return s.phase === 'over';
  },
  results(s) {
    return s.players.map((p) => ({ playerId: p.id, points: s.best[p.id] ?? 0 }));
  },
};

export default gumpi;
