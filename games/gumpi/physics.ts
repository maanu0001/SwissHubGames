/**
 * Gumpi – gemeinsame Physik für Browser und Server. Alle spielen denselben
 * Parcours (gleicher Startwert), damit Bestwerte vergleichbar sind.
 */
export const W = 480;
export const H = 640;
export const GROUND = 590;
export const BIRD_X = 130;
export const BIRD_R = 17;
export const GRAVITY = 1650;
export const FLAP = -500;
export const SPEED = 175;
export const SPACING = 235;
export const GAP = 168;
export const PIPE_W = 72;
export const FIRST_PIPE = W + 120;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mitte der Lücke für Pfosten Nr. `i` (0, 1, 2 …), deterministisch. */
export function gapCenter(seed: number, i: number) {
  const r = rng(seed * 7919 + i * 104729)();
  // Am Anfang etwas gnädiger, später mehr Ausschlag
  const spread = Math.min(1, 0.45 + i * 0.04);
  const mid = (GROUND - 40) / 2 + 20;
  return mid + (r - 0.5) * spread * (GROUND - GAP - 80);
}

export function pipeX(i: number, dist: number) {
  return FIRST_PIPE + i * SPACING - dist;
}

/** Höchste in `ms` Millisekunden erreichbare Punktzahl (für die Prüfung auf dem Server). */
export function maxScore(ms: number) {
  const dist = (ms / 1000) * SPEED;
  return Math.max(0, Math.floor((dist - (FIRST_PIPE - BIRD_X + PIPE_W)) / SPACING) + 1);
}
