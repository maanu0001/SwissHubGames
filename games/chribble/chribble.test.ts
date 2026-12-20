import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import cz, { isClose } from './server.ts';

const settings = { ...cz.defaultSettings, rounds: 1, drawSeconds: 60 };

describe('Chribble', () => {
  it('erkennt knappe Tipps', () => {
    expect(isClose('fondu', 'fondue')).toBe(true);
    expect(isClose('matterhron', 'matterhorn')).toBe(false); // zwei Zeichen vertauscht = 2 Änderungen
    expect(isClose('ei', 'ex')).toBe(false); // zu kurz
  });

  it('zeigt das Wort nur Zeichner und Erratenden', () => {
    const h = harness(cz, 3, settings);
    const drawer = h.state.drawer!;
    const others = h.players.map((p) => p.id).filter((id) => id !== drawer);
    expect(h.view(drawer).options).toHaveLength(3);
    expect(h.view(others[0]).options).toBeNull();
    h.act(drawer, { type: 'choose', index: 0 });
    const word = h.state.word;
    expect(h.view(drawer).word).toBe(word);
    expect(JSON.stringify(h.view(others[0]))).not.toContain(`"${word}"`);
    expect(JSON.stringify(h.view(null))).not.toContain(`"${word}"`);
    h.act(others[0], { type: 'guess', text: word.toUpperCase() });
    expect(h.view(others[0]).word).toBe(word);
    expect(h.state.scores[others[0]]).toBeGreaterThan(0);
    expect(h.state.scores[drawer]).toBeGreaterThan(0);
    // Wer es weiss, kann das Wort nicht in den Feed schreiben
    h.act(others[0], { type: 'guess', text: `es ist ${word}` });
    expect(JSON.stringify(h.view(others[1]))).not.toContain(word);
  });

  it('beendet den Zug, wenn alle es haben, und spielt alle Züge durch', () => {
    const h = harness(cz, 3, settings);
    for (let turn = 0; turn < 3; turn++) {
      const drawer = h.state.drawer!;
      h.act(drawer, { type: 'choose', index: 1 });
      for (const p of h.players) if (p.id !== drawer) h.act(p.id, { type: 'guess', text: h.state.word });
      expect(h.state.phase).toBe('reveal');
      h.tick();
    }
    expect(h.state.phase).toBe('over');
    expect(cz.isOver(h.state)).toBe(true);
  });

  it('nimmt Striche nur vom Zeichner an und schickt sie als Frames', () => {
    const h = harness(cz, 2, settings);
    const drawer = h.state.drawer!;
    const other = h.players.find((p) => p.id !== drawer)!.id;
    h.act(drawer, { type: 'choose', index: 0 });
    h.input(other, { t: 's', id: 1, c: 0, w: 0, p: [1, 1, 5, 5] });
    expect(h.state.ops).toHaveLength(0);
    h.input(drawer, { t: 's', id: 1, c: 0, w: 0, p: [1, 1, 5, 5, 99999, -4] });
    expect(h.state.ops).toHaveLength(1);
    expect((h.state.ops[0] as any).p).toEqual([1, 1, 5, 5, 800, 0]);
    cz.onTick!(h.ctx, h.state, 50);
    const f = h.frame(other);
    expect(f.ops).toHaveLength(1);
    cz.onTick!(h.ctx, h.state, 50);
    expect(h.frame(other)).toBeNull();
    h.input(drawer, { t: 'u' });
    cz.onTick!(h.ctx, h.state, 50);
    expect(h.frame(other)).toMatchObject({ full: true, ops: [] });
  });
});
