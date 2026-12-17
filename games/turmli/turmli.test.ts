import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import turmli from './server.ts';

describe('Turmli', () => {
  it('zählt den höchsten Turm und meldet die Live-Höhe', () => {
    const h = harness(turmli, 2, { minutes: 1 });
    h.tick();
    h.act('p1', { type: 'start' });
    h.input('p1', { t: 'h', n: 3 });
    h.run(150);
    expect(h.frame('p2').height.p1).toBe(3);
    h.run(10_000);
    h.act('p1', { type: 'dead', score: 12 });
    expect(h.state.best.p1).toBe(12);
    expect(h.state.height.p1).toBe(0);
    h.act('p2', { type: 'start' });
    h.run(1000);
    h.act('p2', { type: 'dead', score: 40 }); // in 1 s unmöglich
    expect(h.state.best.p2).toBe(0);
  });
});
