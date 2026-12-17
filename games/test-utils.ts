import type { GameContext, GameModule, GamePlayer } from '../packages/shared/src/game-sdk.ts';

/** Testumgebung: Timer werden gesammelt und von Hand ausgelöst, Zufall ist fix. */
export function harness<S>(module: GameModule<S>, count: number, settings = module.defaultSettings, seed = 42) {
  let t = 1_000_000;
  let r = seed;
  const timers = new Map<string, number>();
  const announcements: string[] = [];
  let refreshes = 0;
  const ctx: GameContext = {
    setTimer(id, ms) {
      timers.set(id, t + ms);
      return t + ms;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    now: () => t,
    random() {
      r = (r * 16807) % 2147483647;
      return (r - 1) / 2147483646;
    },
    announce: (text) => announcements.push(text),
    refresh: () => {
      refreshes++;
    },
  };
  const players: GamePlayer[] = Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler ${i + 1}`, color: '#fff', avatar: 'fuchs' }));
  const state = module.setup(ctx, players, settings);
  const api = {
    ctx,
    state,
    players,
    announcements,
    get refreshes() {
      return refreshes;
    },
    get now() {
      return t;
    },
    act: (playerId: string, action: unknown) => module.onAction(ctx, state, playerId, action),
    input: (playerId: string, input: unknown) => module.onInput?.(ctx, state, playerId, input),
    /** Spult bis zum nächsten Timer vor und löst ihn aus. */
    tick() {
      const [id, at] = [...timers.entries()].sort((a, b) => a[1] - b[1])[0] ?? [];
      if (!id) return false;
      t = at!;
      timers.delete(id);
      module.onTimer?.(ctx, state, id);
      return true;
    },
    /** Echtzeit: `ms` Millisekunden im Spieltakt vorspulen (Timer inklusive). */
    run(ms: number) {
      const step = module.tickMs ?? 50;
      const end = t + ms;
      while (t < end) {
        t += step;
        module.onTick?.(ctx, state, step);
        for (const [id, at] of [...timers.entries()].sort((a, b) => a[1] - b[1])) {
          if (at <= t) {
            timers.delete(id);
            module.onTimer?.(ctx, state, id);
          }
        }
        if (module.isOver(state)) break;
      }
    },
    view: (playerId: string | null) => module.view(state, playerId) as any,
    frame: (playerId: string | null) => module.frame?.(state, playerId) as any,
    timers,
  };
  return api;
}
