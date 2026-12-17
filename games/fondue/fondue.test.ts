import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import fondue, { START_MASS } from './server.ts';

describe('Fondue.io', () => {
  it('bewegt Kugeln, lässt sie wachsen und endet nach Ablauf der Zeit', () => {
    const h = harness(fondue, 2, { minutes: 1, bots: 3 });
    expect(h.state.blobs).toHaveLength(5);
    h.tick(); // Countdown
    expect(h.state.phase).toBe('playing');
    const me = h.state.blobs[0];
    const x0 = me.x;
    h.input('p1', { t: 'aim', x: me.x > h.state.size / 2 ? -1 : 1, y: 0 });
    h.run(1000);
    expect(Math.abs(me.x - x0)).toBeGreaterThan(100);
    h.run(60_000);
    expect(h.state.phase).toBe('over');
    const results = fondue.results(h.state);
    expect(results).toHaveLength(2); // Bots zählen nicht
    expect(Math.max(...h.state.blobs.filter((b) => b.bot).map((b) => b.best))).toBeGreaterThan(START_MASS);
  });

  it('grosse Kugeln schlucken kleine', () => {
    const h = harness(fondue, 2, { minutes: 1, bots: 0 });
    h.tick();
    const [a, b] = h.state.blobs;
    a.mass = 200;
    a.x = 500;
    a.y = 500;
    b.mass = 20;
    b.x = 510;
    b.y = 500;
    h.run(50);
    expect(b.alive).toBe(false);
    expect(a.mass).toBeGreaterThan(200);
    expect(a.kills).toBe(1);
    expect(h.refreshes).toBeGreaterThan(0);
    h.run(3100);
    expect(b.alive).toBe(true);
  });

  it('schickt nur Brot in der Nähe', () => {
    const h = harness(fondue, 1, { minutes: 1, bots: 0 });
    const f = h.frame('p1');
    expect(f.p.length / 3).toBeLessThan(h.state.pellets.length);
    expect(f.b.length).toBe(5);
  });
});
