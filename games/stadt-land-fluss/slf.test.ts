import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import slf, { isFormallyValid } from './server.ts';

const settings = { ...slf.defaultSettings, categories: ['Stadt', 'Land', 'Fluss'], rounds: 2 };

describe('Stadt-Land-Fluss', () => {
  it('prüft den Anfangsbuchstaben, auch mit Umlaut', () => {
    expect(isFormallyValid('Zürich', 'Z')).toBe(true);
    expect(isFormallyValid('Österreich', 'O')).toBe(true);
    expect(isFormallyValid('Bern', 'Z')).toBe(false);
    expect(isFormallyValid(' ', 'B')).toBe(false);
  });

  it('verrät während des Schreibens keine fremden Antworten', () => {
    const h = harness(slf, 3, settings);
    h.tick(); // Countdown vorbei
    h.act('p1', { type: 'answer', index: 0, value: 'Geheim' });
    const other = h.view('p2');
    expect(JSON.stringify(other)).not.toContain('Geheim');
    expect(other.players.find((p: any) => p.id === 'p1').filled).toBe(1);
  });

  it('vergibt 20 / 10 / 5 Punkte und zählt Ablehnungen', () => {
    const h = harness(slf, 3, settings);
    h.tick();
    const L = h.state.letter;
    const fill = (id: string, values: string[]) => values.forEach((value, index) => h.act(id, { type: 'answer', index, value }));
    fill('p1', [`${L}aaa`, `${L}xxx`, `${L}same`]);
    fill('p2', [`${L}bbb`, '', `${L}same`]);
    fill('p3', [`${L}ccc`, '', `${L.toLowerCase()}SAME `]);
    h.act('p1', { type: 'stop' });
    expect(h.state.phase).toBe('stopping');
    h.tick(); // Gnadenfrist → Prüfen
    expect(h.state.phase).toBe('review');
    // p2 und p3 lehnen p1s erste Antwort ab
    h.act('p2', { type: 'reject', index: 0, target: 'p1' });
    h.act('p3', { type: 'reject', index: 0, target: 'p1' });
    for (const p of h.players) h.act(p.id, { type: 'ready' });
    expect(h.state.phase).toBe('roundEnd');
    expect(h.state.roundPoints.p1).toEqual([0, 20, 5]);
    expect(h.state.roundPoints.p2).toEqual([10, 0, 5]);
    expect(h.state.scores.p3).toBe(15);
  });

  it('endet nach der letzten Runde', () => {
    const h = harness(slf, 2, settings);
    let guard = 0;
    while (!slf.isOver(h.state) && guard++ < 50) h.tick();
    expect(slf.isOver(h.state)).toBe(true);
    expect(h.state.rounds).toHaveLength(2);
    expect(slf.results(h.state)).toHaveLength(2);
  });
});
