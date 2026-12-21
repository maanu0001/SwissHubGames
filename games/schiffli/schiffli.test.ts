import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import schiffli, { FLEET, SIZE, randomFleet, shipCells, validFleet, type Ship } from './server.ts';

const fleet: Ship[] = [
  { x: 0, y: 0, len: 5, v: false },
  { x: 0, y: 2, len: 4, v: false },
  { x: 0, y: 4, len: 3, v: false },
  { x: 0, y: 6, len: 3, v: false },
  { x: 0, y: 8, len: 2, v: false },
];

function start(settings = {}) {
  const h = harness(schiffli, 2, { ...schiffli.defaultSettings, ...settings });
  h.act('p1', { type: 'place', ships: fleet });
  h.act('p2', { type: 'place', ships: fleet });
  expect(h.state.phase).toBe('battle');
  return h;
}

describe('Schiffli versänke', () => {
  it('prüft die Flotte: Längen, Rand, kein Berühren', () => {
    expect(validFleet(fleet)).toBe(true);
    expect(validFleet(fleet.slice(1))).toBe(false);
    expect(validFleet([{ ...fleet[0], x: 6 }, ...fleet.slice(1)])).toBe(false);
    expect(validFleet([fleet[0], { ...fleet[1], y: 1 }, ...fleet.slice(2)])).toBe(false);
    for (let seed = 1; seed < 30; seed++) {
      let r = seed;
      const rand = () => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
      expect(validFleet(randomFleet(rand))).toBe(true);
    }
  });

  it('versteckt die gegnerischen Schiffe', () => {
    const h = start();
    const v = h.view('p1');
    expect(v.boards[0].ships).toHaveLength(FLEET.length);
    expect(v.boards[1].ships).toHaveLength(0);
    expect(h.view(null).boards[0].ships).toHaveLength(0);
  });

  it('Treffer = nochmals, Wasser = Gegner ist dran, versenkt deckt Rand auf', () => {
    const h = start();
    const a = h.state.turn;
    const shooter = h.state.sides[a].id;
    h.act(shooter, { type: 'shoot', x: 0, y: 8 });
    expect(h.state.turn).toBe(a);
    h.act(shooter, { type: 'shoot', x: 1, y: 8 });
    expect(h.view(shooter).boards[1 - a].ships).toHaveLength(1);
    // Rund um den versenkten 2er ist alles Wasser
    expect(h.state.sides[1 - a].shots[2 + 8 * SIZE]).toBe(1);
    h.act(shooter, { type: 'shoot', x: 9, y: 9 });
    expect(h.state.turn).toBe(1 - a);
    // Nicht am Zug: nichts passiert
    h.act(shooter, { type: 'shoot', x: 9, y: 0 });
    expect(h.state.sides[1 - a].shots[9]).toBe(0);
  });

  it('wer alles versenkt, gewinnt', () => {
    const h = start();
    const a = h.state.turn;
    const shooter = h.state.sides[a].id;
    for (const sh of fleet) for (const c of shipCells(sh)) h.act(shooter, { type: 'shoot', x: c % SIZE, y: Math.floor(c / SIZE) });
    expect(h.state.phase).toBe('over');
    expect(h.state.winner).toBe(shooter);
    // Letzte Explosion darf ausklingen, dann die Resultate
    expect(schiffli.isOver(h.state)).toBe(false);
    expect([...h.timers.keys()]).toEqual(['outro']);
    h.tick();
    expect(schiffli.isOver(h.state)).toBe(true);
    const res = schiffli.results(h.state);
    expect(res.find((r) => r.playerId === shooter)!.points).toBeGreaterThan(res.find((r) => r.playerId !== shooter)!.points);
  });

  it('Spezial: Energie, Radar und Bombe', () => {
    const h = start({ mode: 'special' });
    const a = h.state.turn;
    const me = h.state.sides[a];
    expect(me.energy).toBe(1);
    me.energy = 10;
    h.act(me.id, { type: 'item', item: 'radar', x: 1, y: 1 });
    expect(h.state.sides[1 - a].scans[0].n).toBe(6);
    expect(h.state.turn).toBe(a);
    h.act(me.id, { type: 'item', item: 'bomb', x: 1, y: 2 });
    // Kreuz um (1,2): trifft (0,2),(1,2),(2,2) vom 4er und (1,1)? nein – (1,1) ist Wasser, (1,3) Wasser
    const target = h.state.sides[1 - a];
    expect([0, 1, 2].every((x) => target.shots[x + 2 * SIZE] === 2)).toBe(true);
    expect(me.energy).toBe(10 - 2 - 5 + 3);
  });

  it('Spezial: Torpedo fährt bis zum ersten Schiff', () => {
    const h = start({ mode: 'special' });
    const a = h.state.turn;
    const me = h.state.sides[a];
    const target = h.state.sides[1 - a];
    target.mines = [];
    me.energy = 10;
    h.act(me.id, { type: 'item', item: 'torpedo', x: 0, y: 4 });
    expect(target.shots[4 * SIZE]).toBe(2);
    expect(target.shots[4 * SIZE + 1]).toBe(0);
  });

  it('Zeit beim Aufstellen um: zufällige Flotte', () => {
    const h = harness(schiffli, 2, schiffli.defaultSettings);
    h.act('p1', { type: 'place', ships: fleet });
    h.tick();
    expect(h.state.phase).toBe('battle');
    expect(validFleet(h.state.sides[1].ships)).toBe(true);
  });
});
