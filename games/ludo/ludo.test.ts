import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import ludo, { GOAL, absolute, canMove, move } from './server.ts';

describe('Ludo', () => {
  it('füllt mit Bots auf vier, zwei Menschen sitzen sich gegenüber', () => {
    const h = harness(ludo, 2, ludo.defaultSettings);
    expect(h.state.seats).toHaveLength(4);
    expect(h.state.seats.filter((x) => x.bot)).toHaveLength(2);
    expect(h.state.seats[0].playerId).toBe('p1');
    expect(h.state.seats[2].playerId).toBe('p2');
  });

  it('nur mit einer 6 raus, exakt ins Ziel', () => {
    expect(canMove(-1, 5)).toBe(false);
    expect(canMove(-1, 6)).toBe(true);
    expect(canMove(52, 4)).toBe(true);
    expect(canMove(52, 5)).toBe(false);
    expect(absolute(1, 0)).toBe(13);
    expect(absolute(0, 51)).toBe(-1);
  });

  it('schlagen schickt nach Hause und gibt einen Extrawurf', () => {
    const h = harness(ludo, 2, { ...ludo.defaultSettings, bots: false });
    const s = h.state;
    s.turn = 0;
    s.seats[0].tokens = [5, -1, -1, -1];
    // Gegner (Slot 2, Start 26) steht auf absolut 9 = Fortschritt 35
    s.seats[1].tokens = [35, -1, -1, -1];
    expect(absolute(s.seats[1].slot, 35)).toBe(9);
    s.phase = 'move';
    s.dice = 4;
    s.movable = [0];
    move(h.ctx, s, 0);
    expect(s.seats[1].tokens[0]).toBe(-1);
    expect(s.turn).toBe(0);
    expect(s.phase).toBe('roll');
  });

  it('Sterne sind sicher', () => {
    const h = harness(ludo, 2, { ...ludo.defaultSettings, bots: false });
    const s = h.state;
    s.turn = 0;
    s.seats[0].tokens = [4, -1, -1, -1];
    // absolut 8 ist ein Stern; Slot 2 erreicht ihn mit Fortschritt 34
    s.seats[1].tokens = [34, -1, -1, -1];
    s.phase = 'move';
    s.dice = 4;
    s.movable = [0];
    move(h.ctx, s, 0);
    expect(s.seats[1].tokens[0]).toBe(34);
    expect(s.turn).toBe(1);
  });

  it('alle im Ziel = gewonnen, Spiel endet', () => {
    const h = harness(ludo, 2, { ...ludo.defaultSettings, bots: false });
    const s = h.state;
    s.turn = 0;
    s.seats[0].tokens = [GOAL, GOAL, GOAL, 53];
    s.phase = 'move';
    s.dice = 3;
    s.movable = [3];
    move(h.ctx, s, 3);
    expect(s.phase).toBe('over');
    // Erst nach dem Schlussmoment (Hüpfer + Jubel) kommen die Resultate
    expect(ludo.isOver(s)).toBe(false);
    expect(h.timers.has('outro')).toBe(true);
    h.tick();
    expect(ludo.isOver(s)).toBe(true);
    const res = ludo.results(s);
    expect(res[0].points).toBeGreaterThan(res[1].points);
  });

  it('Bots und Zeitlimit spielen eine ganze Partie zu Ende', () => {
    const h = harness(ludo, 1, ludo.defaultSettings);
    let guard = 0;
    while (h.state.phase !== 'over' && guard++ < 20000) h.tick();
    expect(h.state.phase).toBe('over');
    expect(h.state.seats.some((x) => x.place === 1)).toBe(true);
  });
});
