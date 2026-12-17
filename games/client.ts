/**
 * Magazin – Ansichten der Spiele im Browser.
 * Muss zu `games/index.ts` passen (gleiche IDs).
 */
import type { GameClientModule } from './client-sdk.ts';
import stadtLandFluss from './stadt-land-fluss/client.tsx';
import werwolf from './werwolf/client.tsx';

export const GAME_CLIENTS: Record<string, GameClientModule> = {
  [stadtLandFluss.id]: stadtLandFluss,
  [werwolf.id]: werwolf,
};
