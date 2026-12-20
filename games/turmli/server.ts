import { type GameModule, type GamePlayer, type PlayerId, type Settings, isRecord, numberSetting } from '../../packages/shared/src/game-sdk.ts';
import { maxBlocks } from './physics.ts';

/**
 * Turmli – Blöcke stapeln, so hoch es geht. Gespielt wird im Browser,
 * der Server prüft nur, ob die Punkte in der Zeit überhaupt möglich sind.
 * Unbegrenzt viele Versuche, es zählt der beste. Die anderen fliegen als
 * Live-Höhe mit.
 */

export interface TurmliState {
  players: GamePlayer[];
  seed: number;
  phase: 'intro' | 'play' | 'over';
  deadline: number | null;
  endAt: number;
  attemptStart: Record<PlayerId, number>;
  best: Record<PlayerId, number>;
  last: Record<PlayerId, number>;
  tries: Record<PlayerId, number>;
  /** Aktuelle Höhe im laufenden Versuch (live). */
  height: Record<PlayerId, number>;
  changed: boolean;
  /** In diesem Takt senden (gesetzt in onTick, gelesen pro Spieler in frame). */
  sendNow?: boolean;
  feed: { id: number; text: string }[];
  feedId: number;
}

const INTRO_MS = 3000;

export const turmli: GameModule<TurmliState> = {
  meta: {
    id: 'turmli',
    name: 'Turmli',
    tagline: 'Ein Tipp, ein Block. Wer baut den höchsten Turm der Schweiz?',
    description:
      'Ein Block schwebt hin und her. Tippen lässt ihn fallen – was übersteht, wird abgeschnitten. Perfekte Treffer geben Kombo und Breite zurück. Unbegrenzt Versuche, bis die Zeit um ist; es zählt dein höchster Turm.',
    minPlayers: 1,
    maxPlayers: 24,
    durationMin: 3,
    version: '1.0.0',
    enabled: false,
    accent: '#f472b6',
    tags: ['Arcade', 'Geschick', 'Solo'],
  },
  settingsFields: [{ key: 'minutes', label: 'Spielzeit', type: 'number', min: 1, max: 6, unit: 'min' }],
  defaultSettings: { minutes: 2 },

  setup(ctx, players, settings: Settings) {
    const s: TurmliState = {
      players,
      seed: Math.floor(ctx.random() * 1e9),
      phase: 'intro',
      deadline: null,
      endAt: 0,
      attemptStart: {},
      best: Object.fromEntries(players.map((p) => [p.id, 0])),
      last: {},
      tries: {},
      height: {},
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
      s.height[playerId] = 0;
      s.changed = true;
      const score = Math.max(0, Math.round(Number(raw.score)));
      if (!Number.isFinite(score) || score > maxBlocks(ctx.now() - start + 300)) return;
      s.last[playerId] = score;
      if (score > (s.best[playerId] ?? 0)) {
        const before = Math.max(0, ...Object.entries(s.best).filter(([id]) => id !== playerId).map(([, v]) => v));
        s.best[playerId] = score;
        if (score > before && score >= 3) {
          const name = s.players.find((p) => p.id === playerId)?.name ?? 'Jemand';
          s.feed.push({ id: ++s.feedId, text: `${name} führt mit ${score} Blöcken!` });
          if (s.feed.length > 5) s.feed.shift();
        }
      }
    }
  },

  onInput(_ctx, s, playerId, raw) {
    if (!isRecord(raw) || raw.t !== 'h' || s.phase !== 'play') return;
    const n = Math.round(Number(raw.n));
    if (!Number.isFinite(n) || n < 0 || n > 9999) return;
    if (s.height[playerId] === n) return;
    s.height[playerId] = n;
    s.changed = true;
  },

  tickMs: 150,
  onTick(_ctx, s) {
    s.sendNow = s.changed;
    s.changed = false;
  },
  frame(s) {
    if (s.phase !== 'play' || !s.sendNow) return null;
    return { height: s.height };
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

export default turmli;
