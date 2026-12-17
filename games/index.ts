/**
 * Magazin – alle Spiele, die der Server kennt. Die Reihenfolge hier ist
 * die Reihenfolge im Magazin.
 *
 * Neues Spiel: Ordner unter `games/` anlegen (server.ts + client.tsx),
 * hier importieren und in `games/client.ts` die Ansicht eintragen.
 * Entfernen: Eintrag löschen oder `meta.enabled = false` setzen.
 */
import type { GameModule } from '../packages/shared/src/game-sdk.ts';
import chritzli from './chritzli/server.ts';
import fondue from './fondue/server.ts';
import quizli from './quizli/server.ts';
import stadtLandFluss from './stadt-land-fluss/server.ts';
import werwolf from './werwolf/server.ts';

export const GAMES: GameModule[] = [chritzli, fondue, quizli, stadtLandFluss, werwolf];
