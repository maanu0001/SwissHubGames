import { describe, expect, it } from 'vitest';
import { harness } from '../test-utils.ts';
import schlaengle, { BASE_SPEED, START_MASS, samples } from './server.ts';

describe('Schlängle', () => {
  it('bewegt Schlangen frei, Bots fressen und das Spiel endet', () => {
    const h = harness(schlaengle, 2, { minutes: 1, bots: 3 });
    expect(h.state.snakes).toHaveLength(5);
    h.tick(); // Countdown
    expect(h.state.phase).toBe('play');
    const me = h.state.snakes[0];
    const [x0, y0] = me.trail;
    h.run(1000);
    if (me.alive) expect(Math.hypot(me.trail[0] - x0, me.trail[1] - y0)).toBeGreaterThan(BASE_SPEED * 0.8);
    expect(h.frame('p1').s.length).toBeGreaterThan(0);
    h.run(60_000);
    expect(h.state.phase).toBe('over');
    expect(schlaengle.results(h.state)).toHaveLength(2);
    expect(Math.max(...h.state.snakes.filter((s) => s.bot).map((s) => s.best))).toBeGreaterThan(START_MASS);
  });

  it('folgt der Maus und dreht nur so schnell, wie es die Grösse erlaubt', () => {
    const h = harness(schlaengle, 1, { minutes: 1, bots: 0 });
    h.tick();
    const me = h.state.snakes[0];
    me.angle = 0;
    h.input('p1', { t: 'aim', a: Math.PI / 2 });
    h.run(50);
    expect(me.angle).toBeGreaterThan(0);
    expect(me.angle).toBeLessThan(Math.PI / 2);
    h.run(1000);
    expect(me.angle).toBeCloseTo(Math.PI / 2, 2);
  });

  it('Schub macht schnell und kostet Länge, die als Punkte hinten rausfällt', () => {
    const h = harness(schlaengle, 1, { minutes: 1, bots: 0 });
    h.tick();
    const me = h.state.snakes[0];
    me.mass = 100;
    me.trail = [0, 0, -10, 0];
    me.angle = me.target = 0;
    h.state.food = [];
    h.state.foodTarget = 0;
    h.input('p1', { t: 'aim', a: 0, b: true });
    h.run(1000);
    expect(me.trail[0]).toBeGreaterThan(BASE_SPEED * 1.6);
    expect(me.mass).toBeLessThan(100);
    expect(h.state.food.length).toBeGreaterThan(0);
    h.input('p1', { t: 'aim', a: 0, b: false });
    expect(me.wantBoost).toBe(false);
  });

  it('Kopf in fremden Körper: Schlange zerfällt zu Punkten und taucht wieder auf', () => {
    const h = harness(schlaengle, 2, { minutes: 1, bots: 0 });
    h.tick();
    const [a, b] = h.state.snakes;
    // b liegt quer vor a
    b.mass = 200;
    b.trail = [];
    for (let y = -300; y <= 300; y += 10) b.trail.push(100, y);
    b.angle = b.target = Math.PI / 2;
    a.mass = 80;
    a.trail = [60, 0, 0, 0, -60, 0];
    a.angle = a.target = 0;
    h.state.food = [];
    h.state.foodTarget = 0;
    h.run(400);
    expect(a.alive).toBe(false);
    expect(b.kills).toBe(1);
    expect(h.state.food.reduce((n, f) => n + f.v, 0)).toBeGreaterThan(40);
    h.run(3000);
    expect(a.alive).toBe(true);
  });

  it('am Rand ist Schluss', () => {
    const h = harness(schlaengle, 1, { minutes: 1, bots: 0 });
    h.tick();
    const me = h.state.snakes[0];
    me.trail = [h.state.radius - 30, 0, h.state.radius - 40, 0];
    me.angle = me.target = 0;
    h.run(300);
    expect(me.alive).toBe(false);
  });

  it('tastet die Spur in festen Abständen ab', () => {
    const pts = samples({ trail: [0, 0, 100, 0] } as any, 25);
    expect(pts).toEqual([0, 0, 25, 0, 50, 0, 75, 0, 100, 0]);
  });
});
