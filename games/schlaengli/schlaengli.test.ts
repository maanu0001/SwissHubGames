import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import schlaengli, { DIRS } from './server.ts';

describe('Schlängli.io', () => {
  it('bewegt Schlangen, lässt sie fressen und Bots spielen mit', () => {
    const h = harness(schlaengli, 2, { minutes: 1, bots: 3, speed: 'normal' });
    expect(h.state.snakes).toHaveLength(5);
    h.tick(); // Countdown
    expect(h.state.phase).toBe('play');
    const me = h.state.snakes[0];
    const head = [...me.body[0]];
    h.run(h.state.stepMs + 5);
    expect(me.body[0]).toEqual([head[0] + DIRS[me.dir][0], head[1] + DIRS[me.dir][1]]);
    const f = h.frame('p1');
    expect(f.snakes.length).toBeGreaterThan(0);
    expect(h.frame('p1')).not.toBeNull(); // pro Spieler gleich
    h.run(60_000);
    expect(h.state.phase).toBe('over');
    expect(schlaengli.results(h.state)).toHaveLength(2);
    expect(Math.max(...h.state.snakes.filter((s) => s.bot).map((s) => s.best))).toBeGreaterThan(4);
  });

  it('Kopf gegen Wand: Schlange stirbt und taucht wieder auf', () => {
    const h = harness(schlaengli, 1, { minutes: 1, bots: 0, speed: 'normal' });
    h.tick();
    const me = h.state.snakes[0];
    me.dir = me.next = 0;
    me.body = [[h.state.cols - 1, 5], [h.state.cols - 2, 5], [h.state.cols - 3, 5], [h.state.cols - 4, 5]];
    h.run(h.state.stepMs + 5);
    expect(me.alive).toBe(false);
    expect(h.state.food.length).toBeGreaterThan(0);
    h.run(2500);
    expect(me.alive).toBe(true);
  });
});
