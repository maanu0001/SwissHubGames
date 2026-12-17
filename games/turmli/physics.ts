/** Turmli – gemeinsame Zahlen für Browser und Server. */
export const W = 480;
export const H = 640;
export const BASE_W = 220;
export const BLOCK_H = 30;
/** Tempo des schwebenden Blocks in px/s je nach Höhe. */
export const speedAt = (level: number) => Math.min(560, 270 + level * 8);
/** Ein Block braucht mindestens so lange, bis er über dem Turm ist. */
export const MIN_MS_PER_BLOCK = 120;
export const maxBlocks = (ms: number) => Math.floor(Math.max(0, ms) / MIN_MS_PER_BLOCK) + 1;
/** Bis hierhin zählt ein Treffer als perfekt (px). */
export const PERFECT = 5;
