import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import werwolf from './server.ts';
import { roleList } from './roles.ts';

describe('Werwölfeln', () => {
  it('verteilt Rollen passend zur Spielerzahl', () => {
    expect(roleList(6, { seherin: true, hexe: true }).sort()).toEqual(['dorf', 'dorf', 'dorf', 'hexe', 'seherin', 'werwolf']);
    expect(roleList(12, { seherin: true, hexe: false }).filter((r) => r === 'werwolf')).toHaveLength(3);
  });

  it('zeigt Lebenden nie fremde Rollen (ausser Wölfen untereinander)', () => {
    const h = harness(werwolf, 8);
    for (const p of h.players) {
      const v = h.view(p.id);
      const mine = h.state.roles[p.id];
      for (const other of v.players) {
        if (other.id === p.id) continue;
        if (other.role === null) continue;
        expect(mine).toBe('werwolf');
        expect(other.role).toBe('werwolf');
      }
    }
  });

  it('Zuschauer sehen alles', () => {
    const h = harness(werwolf, 6);
    expect(h.view(null).players.every((p: any) => p.role !== null)).toBe(true);
  });

  it('spielt eine ganze Partie mit zufälligen Stimmen bis zum Ende', () => {
    const h = harness(werwolf, 9);
    for (const p of h.players) h.act(p.id, { type: 'ready' });
    let guard = 0;
    while (!werwolf.isOver(h.state) && guard++ < 400) {
      const s = h.state;
      const alive = h.players.filter((p) => s.alive[p.id]).map((p) => p.id);
      if (s.phase === 'night' && s.step === 'wolves') {
        const prey = alive.find((id) => s.roles[id] !== 'werwolf')!;
        for (const id of alive.filter((id) => s.roles[id] === 'werwolf')) h.act(id, { type: 'wolfVote', target: prey });
      }
      if (s.phase === 'night' && s.step === 'seer') {
        const seer = alive.find((id) => s.roles[id] === 'seherin');
        if (seer) h.act(seer, { type: 'see', target: alive.find((id) => id !== seer) });
      }
      if (s.phase === 'day') {
        const suspect = alive[guard % alive.length];
        for (const id of alive) if (id !== suspect) h.act(id, { type: 'dayVote', target: suspect });
      }
      h.tick();
    }
    expect(werwolf.isOver(h.state)).toBe(true);
    expect(['wolves', 'village']).toContain(h.state.winner);
    const results = werwolf.results(h.state);
    expect(results.some((r) => r.points > 0)).toBe(true);
  });

  it('nachts darf nur das Rudel schreiben', () => {
    const h = harness(werwolf, 6);
    h.tick(); // Rollen ansehen vorbei → Nacht
    const wolf = h.players.find((p) => h.state.roles[p.id] === 'werwolf')!.id;
    const villager = h.players.find((p) => h.state.roles[p.id] === 'dorf')!.id;
    expect(werwolf.chat!(h.state, wolf).write).toBe('wolves');
    expect(werwolf.chat!(h.state, villager).write).toBeNull();
    expect(werwolf.chat!(h.state, villager).read).not.toContain('wolves');
  });
});
