import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import spion, { POINTS, currentTurn } from './server.ts';

function toClues(h: ReturnType<typeof harness<any>>) {
  for (const p of h.players) h.act(p.id, { type: 'ready' });
  expect(h.state.phase).toBe('clue');
}

describe('Spion', () => {
  it('nur der Spion kennt das Wort nicht', () => {
    const h = harness(spion, 4, { ...spion.defaultSettings, rounds: 1 });
    const spy = h.state.spy;
    const agent = h.players.find((p) => p.id !== spy)!.id;
    expect(h.view(spy).me.word).toBeNull();
    expect(h.view(spy).me.role).toBe('spy');
    expect(h.view(agent).me.word).toBe(h.state.word);
    expect(h.view(null).me).toBeNull();
    // Der Spion beginnt nie
    expect(h.state.order[0]).not.toBe(spy);
  });

  it('Hinweise reihum, Spion erwischt, Agenten bekommen Punkte', () => {
    const h = harness(spion, 4, { ...spion.defaultSettings, rounds: 1, clueRounds: 1 });
    toClues(h);
    const spy = h.state.spy;
    // Das Wort selbst wird abgelehnt
    const first = currentTurn(h.state)!;
    h.act(first, { type: 'clue', text: `Das ist ${h.state.word}` });
    expect(h.state.clues).toHaveLength(0);
    for (let i = 0; i < 4; i++) h.act(currentTurn(h.state)!, { type: 'clue', text: `Hinweis ${i}` });
    expect(h.state.phase).toBe('vote');
    for (const p of h.players) h.act(p.id, { type: 'vote', target: p.id === spy ? h.players.find((x) => x.id !== spy)!.id : spy });
    expect(h.state.phase).toBe('guess');
    expect(h.view(spy).options).toContain(h.state.word);
    expect(h.view(h.players.find((x) => x.id !== spy)!.id).options).toBeNull();
    const wrong = h.state.options.find((w: string) => w !== h.state.word)!;
    h.act(spy, { type: 'guess', word: wrong });
    expect(h.state.phase).toBe('result');
    for (const p of h.players) expect(h.state.scores[p.id]).toBe(p.id === spy ? 0 : POINTS.agentCatches);
    h.tick();
    expect(h.state.phase).toBe('over');
  });

  it('Spion entkommt bei Gleichstand und bekommt Punkte', () => {
    const h = harness(spion, 4, { ...spion.defaultSettings, rounds: 1 });
    toClues(h);
    while (h.state.phase === 'clue') h.tick();
    expect(h.state.clues.every((c: { text: string }) => c.text === '…')).toBe(true);
    const ids = h.players.map((p) => p.id);
    h.act(ids[0], { type: 'vote', target: ids[1] });
    h.act(ids[1], { type: 'vote', target: ids[0] });
    h.tick(); // Abstimmung läuft ab
    expect(h.state.phase).toBe('result');
    expect(h.state.caught).toBe(false);
    expect(h.state.scores[h.state.spy]).toBe(POINTS.spyEscapes);
  });

  it('jede Runde ein neues Wort und reihum andere Spione', () => {
    const h = harness(spion, 3, { ...spion.defaultSettings, rounds: 3 });
    const spies = new Set<string>();
    const words = new Set<string>();
    while (h.state.phase !== 'over') {
      spies.add(h.state.spy);
      words.add(h.state.word);
      h.tick();
    }
    expect(spies.size).toBe(3);
    expect(words.size).toBe(3);
    expect(spion.results(h.state)).toHaveLength(3);
  });
});
