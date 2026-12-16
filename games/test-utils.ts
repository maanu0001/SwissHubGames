import type { GameContext, GameModule, GamePlayer } from '../packages/shared/src/game-sdk.ts';

/** Testumgebung: Timer werden gesammelt und von Hand ausgelöst, Zufall ist fix. */
export function harness<S>(module: GameModule<S>, count: number, settings = module.defaultSettings, seed = 42) {
  let t = 1_000_000;
  let r = seed;
  const timers = new Map<string, number>();
  const announcements: string[] = [];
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
  };
  const players: GamePlayer[] = Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler ${i + 1}`, color: '#fff' }));
  const state = module.setup(ctx, players, settings);
  return {
    ctx,
    state,
    players,
    announcements,
    act: (playerId: string, action: unknown) => module.onAction(ctx, state, playerId, action),
    /** Spult bis zum nächsten Timer vor und löst ihn aus. */
    tick() {
      const [id, at] = [...timers.entries()].sort((a, b) => a[1] - b[1])[0] ?? [];
      if (!id) return false;
      t = at!;
      timers.delete(id);
      module.onTimer?.(ctx, state, id);
      return true;
    },
    view: (playerId: string | null) => module.view(state, playerId) as any,
  };
}
