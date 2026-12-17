import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import tippRennen from './server.ts';

describe('Tipp-Rennen', () => {
  it('wertet die Zielreihenfolge und sendet Fortschritt als Frame', () => {
    const h = harness(tippRennen, 2, { rounds: 1, seconds: 60 });
    h.tick(); // Countdown -> Rennen
    expect(h.state.phase).toBe('race');
    const len = h.state.texts[0].length;
    h.run(20_000);
    h.input('p1', { t: 'p', n: 10 });
    h.run(100);
    expect(h.frame('p1').progress.p1).toBe(10);
    h.run(100);
    expect(h.frame('p1')).toBeNull(); // nichts Neues
    h.input('p2', { t: 'p', n: len });
    h.input('p1', { t: 'p', n: len });
    expect(h.state.phase).toBe('result');
    expect(h.state.roundPoints.p2).toBeGreaterThan(h.state.roundPoints.p1);
    expect(h.state.wpm.p2).toBeGreaterThan(0);
  });

  it('lehnt zu schnelles oder rückwärts Tippen ab', () => {
    const h = harness(tippRennen, 1, { rounds: 1, seconds: 60 });
    h.tick();
    h.input('p1', { t: 'p', n: 80 }); // 80 Zeichen in 0 s
    expect(h.state.progress.p1).toBe(0);
    h.run(2000);
    h.input('p1', { t: 'p', n: 20 });
    h.input('p1', { t: 'p', n: 5 });
    expect(h.state.progress.p1).toBe(20);
  });
});
