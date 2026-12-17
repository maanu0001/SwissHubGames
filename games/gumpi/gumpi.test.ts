import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import gumpi from './server.ts';
import { maxScore } from './physics.ts';

describe('Gumpi', () => {
  it('zählt den besten Versuch und prüft die Punkte gegen die Zeit', () => {
    const h = harness(gumpi, 2, { minutes: 1 });
    h.tick(); // Intro vorbei
    expect(h.state.phase).toBe('play');
    h.act('p1', { type: 'start' });
    h.run(20_000);
    const possible = maxScore(20_000);
    h.act('p1', { type: 'dead', score: possible + 50 }); // geschummelt
    expect(h.state.best.p1).toBe(0);
    h.act('p1', { type: 'start' });
    h.run(20_000);
    h.act('p1', { type: 'dead', score: 7 });
    h.act('p1', { type: 'start' });
    h.run(5000);
    h.act('p1', { type: 'dead', score: 2 });
    expect(h.state.best.p1).toBe(7);
    expect(h.state.tries.p1).toBe(3);
    h.run(60_000);
    expect(gumpi.isOver(h.state)).toBe(true);
  });
});
