/**
 * Magazin – alle Spiele, die der Server kennt.
 *
 * Neues Spiel: Ordner unter `games/` anlegen (server.ts + client.tsx),
 * hier importieren und in `games/client.ts` die Ansicht eintragen.
 * Entfernen: Eintrag löschen oder `meta.enabled = false` setzen.
 */
import type { GameModule } from '../packages/shared/src/game-sdk.ts';
import stadtLandFluss from './stadt-land-fluss/server.ts';
import werwolf from './werwolf/server.ts';

export const GAMES: GameModule[] = [stadtLandFluss, werwolf];
