import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import zack from './server.ts';

describe('Zack!', () => {
  it('gibt dem Schnellsten am meisten Punkte und bestraft zu frühes Tippen', () => {
    const h = harness(zack, 3, { rounds: 5 });
    h.tick(); // Intro -> Runde 1 (immer echt grün)
    expect(h.state.phase).toBe('wait');
    h.act('p3', { type: 'tap' }); // zu früh
    h.tick(); // go
    expect(h.state.phase).toBe('go');
    h.run(300);
    h.act('p2', { type: 'tap', ms: 260 });
    h.act('p1', { type: 'tap', ms: 200 });
    expect(h.state.phase).toBe('result');
    expect(h.state.scores).toEqual({ p1: 5, p2: 3, p3: -2 });
    expect(h.state.best.p1).toBe(200);
  });

  it('lehnt unmöglich schnelle Zeiten ab', () => {
    const h = harness(zack, 1, { rounds: 5 });
    h.tick();
    h.tick();
    h.act('p1', { type: 'tap', ms: 40 });
    expect(h.state.scores.p1).toBe(-2);
  });

  it('endet nach allen Runden', () => {
    const h = harness(zack, 2, { rounds: 5 });
    let guard = 0;
    while (!zack.isOver(h.state) && guard++ < 100) h.tick();
    expect(h.state.phase).toBe('over');
    expect(zack.results(h.state)).toHaveLength(2);
  });
});
