/**
 * Magazin – alle Spiele, die der Server kennt. Die Reihenfolge hier ist
 * die Reihenfolge im Magazin.
 *
 * Neues Spiel: Ordner unter `games/` anlegen (server.ts + client.tsx),
 * hier importieren und in `games/client.ts` die Ansicht eintragen.
 * Entfernen: Eintrag löschen oder `meta.enabled = false` setzen.
 */
import type { GameModule } from '../packages/shared/src/game-sdk.ts';
import chribble from './chribble/server.ts';
import fondue from './fondue/server.ts';
import quizle from './quizle/server.ts';
import stadtLandFluss from './stadt-land-fluss/server.ts';
import werwolf from './werwolf/server.ts';
import zack from './zack/server.ts';
import gumpi from './gumpi/server.ts';
import schlaengle from './schlaengle/server.ts';
import tippRennen from './tipp-rennen/server.ts';
import turmli from './turmli/server.ts';
import spion from './spion/server.ts';
import schiffli from './schiffli/server.ts';
import schach from './schach/server.ts';
import ludo from './ludo/server.ts';

export const GAMES: GameModule[] = [
  spion,
  schiffli,
  schach,
  ludo,
  chribble,
  fondue,
  schlaengle,
  gumpi,
  turmli,
  zack,
  quizle,
  tippRennen,
  stadtLandFluss,
  werwolf,
];
