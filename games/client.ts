/**
 * Magazin – Ansichten der Spiele im Browser.
 * Muss zu `games/index.ts` passen (gleiche IDs).
 */
import type { GameClientModule } from './client-sdk.ts';
import { registerGameSounds, registerSoundFiles } from './sound.ts';
import stadtLandFluss from './stadt-land-fluss/client.tsx';
import werwolf from './werwolf/client.tsx';
import chribble from './chribble/client.tsx';
import fondue from './fondue/client.tsx';
import quizle from './quizle/client.tsx';
import zack from './zack/client.tsx';
import gumpi from './gumpi/client.tsx';
import schlaengle from './schlaengle/client.tsx';
import tippRennen from './tipp-rennen/client.tsx';
import turmli from './turmli/client.tsx';
import spion from './spion/client.tsx';
import schiffli from './schiffli/client.tsx';
import schach from './schach/client.tsx';
import ludo from './ludo/client.tsx';

const CLIENTS: GameClientModule[] = [spion, schiffli, schach, ludo, chribble, fondue, schlaengle, gumpi, turmli, zack, quizle, tippRennen, stadtLandFluss, werwolf];

export const GAME_CLIENTS: Record<string, GameClientModule> = Object.fromEntries(CLIENTS.map((c) => [c.id, c]));

for (const c of CLIENTS) registerGameSounds(c.id, c.music, c.sfx);

// Eigene Audiodateien: games/<spiel>/sounds/*.mp3 und games/sounds/*.mp3 (Kern).
registerSoundFiles(
  import.meta.glob(['./*/sounds/*.{mp3,ogg,wav,m4a}', './sounds/*.{mp3,ogg,wav,m4a}'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
);
