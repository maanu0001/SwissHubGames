import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import fondue, { FEED_COST, FEED_MASS, MAX_CELLS, START_MASS, totalMass } from './server.ts';

describe('Fondue.io', () => {
  it('bewegt Käse, lässt sie wachsen und endet nach Ablauf der Zeit', () => {
    const h = harness(fondue, 2, { minutes: 1, bots: 3 });
    expect(h.state.blobs).toHaveLength(5);
    h.tick(); // Countdown
    expect(h.state.phase).toBe('playing');
    const me = h.state.blobs[0];
    const x0 = me.cells[0].x;
    h.input('p1', { t: 'aim', x: x0 > h.state.size / 2 ? -1 : 1, y: 0 });
    h.run(1000);
    expect(Math.abs(me.cells[0].x - x0)).toBeGreaterThan(100);
    h.run(60_000);
    expect(h.state.phase).toBe('over');
    const results = fondue.results(h.state);
    expect(results).toHaveLength(2); // Bots zählen nicht
    expect(Math.max(...h.state.blobs.filter((b) => b.bot).map((b) => b.best))).toBeGreaterThan(START_MASS);
  });

  it('grosse Käse schlucken kleine', () => {
    const h = harness(fondue, 2, { minutes: 1, bots: 0 });
    h.tick();
    const [a, b] = h.state.blobs;
    Object.assign(a.cells[0], { mass: 200, x: 500, y: 500 });
    Object.assign(b.cells[0], { mass: 20, x: 510, y: 500 });
    h.run(50);
    expect(b.alive).toBe(false);
    expect(totalMass(a)).toBeGreaterThan(200);
    expect(a.kills).toBe(1);
    expect(h.refreshes).toBeGreaterThan(0);
    h.run(3100);
    expect(b.alive).toBe(true);
  });

  it('Leertaste teilt den Käse, die Teile fliessen später wieder zusammen', () => {
    const h = harness(fondue, 1, { minutes: 3, bots: 0 });
    h.tick();
    const me = h.state.blobs[0];
    Object.assign(me.cells[0], { mass: 400, x: 1000, y: 1000 });
    h.input('p1', { t: 'aim', x: 1, y: 0 });
    h.act('p1', { type: 'split' });
    expect(me.cells).toHaveLength(2);
    expect(me.cells[0].mass).toBeCloseTo(200);
    h.run(600);
    // Die neue Hälfte ist nach vorn geschossen
    expect(me.cells[1].x - me.cells[0].x).toBeGreaterThan(40);
    // Mehrfach teilen, aber nie mehr als MAX_CELLS
    for (let i = 0; i < 10; i++) {
      h.run(400);
      h.act('p1', { type: 'split' });
    }
    expect(me.cells.length).toBeLessThanOrEqual(MAX_CELLS);
    expect(me.cells.length).toBeGreaterThan(2);
    // Stillhalten: nach der Wartezeit fliessen alle zusammen
    h.input('p1', { t: 'aim', x: 0, y: 0 });
    h.run(40_000);
    expect(me.cells).toHaveLength(1);
  });

  it('W spuckt Käse aus, den andere fressen können', () => {
    const h = harness(fondue, 2, { minutes: 1, bots: 0 });
    h.tick();
    const [a, b] = h.state.blobs;
    Object.assign(a.cells[0], { mass: 100, x: 600, y: 600 });
    Object.assign(b.cells[0], { mass: 60, x: 1000, y: 600 });
    h.act('p1', { type: 'feed', x: 1, y: 0 });
    expect(a.cells[0].mass).toBe(100 - FEED_COST);
    expect(h.state.globs).toHaveLength(1);
    h.input('p1', { t: 'aim', x: 0, y: 0 });
    h.input('p2', { t: 'aim', x: 0, y: 0 });
    h.run(1000);
    // Ausgerutscht und liegen geblieben
    const g = h.state.globs[0];
    expect(g.x).toBeGreaterThan(700);
    expect(g.vx).toBe(0);
    Object.assign(g, { x: b.cells[0].x, y: b.cells[0].y });
    h.run(50);
    expect(h.state.globs).toHaveLength(0);
    expect(b.cells[0].mass).toBeGreaterThanOrEqual(60 + FEED_MASS - 1);
  });

  it('kleine Käse können sich nicht teilen', () => {
    const h = harness(fondue, 1, { minutes: 1, bots: 0 });
    h.tick();
    h.act('p1', { type: 'split' });
    expect(h.state.blobs[0].cells).toHaveLength(1);
  });

  it('schickt nur Brot in der Nähe', () => {
    const h = harness(fondue, 1, { minutes: 1, bots: 0 });
    const f = h.frame('p1');
    expect(f.p.length / 3).toBeLessThan(h.state.pellets.length);
    expect(f.c.length).toBe(5);
  });
});
