# SwissHub Games

Partyspiele und Arcade-Games im Browser – kurz allein oder einen ganzen Abend mit Freunden. Der Host teilt einen Code, alle treten im Browser bei, und aus dem **Magazin** wählt der Host ein Spiel nach dem anderen – ohne neue Links, ohne Konto, gratis. Gestaltet nach dem SwissHub-Designsystem von [swisshub.gg](https://swisshub.gg).

Aktuell im Magazin (im Adminbereich ein- und ausschaltbar):

| Spiel | Spieler | Dauer | Besonderes |
| --- | --- | --- | --- |
| Spion | 3–16 | ca. 15 Min. | Alle kennen das geheime Wort, nur der Spion nicht (à la Imposter): Hinweise reihum, abstimmen, der erwischte Spion darf noch raten |
| Schiffli versänke | 2 | ca. 10 Min. | Schiffe versenken eins gegen eins: Flotte aufstellen (Zufall oder von Hand), Treffer = nochmals; Spezial-Modus mit Energie für Radar, Doppelschuss, Torpedo und Bombe plus versteckten Minen |
| Schach | 2 | ca. 15 Min. | Wie auf chess.com: Klick oder Drag-and-drop, Vorauszug, Pfeile und Markierungen, Zugliste in SAN, Uhr mit Inkrement, Remis anbieten, Aufgeben; alle Regeln inkl. Remis-Regeln |
| Ludo | 1–4 | ca. 20 Min. | Wie Ludo King: mit einer 6 raus, schlagen und ins Ziel = nochmals würfeln, sichere Sterne; freie Plätze übernehmen Bots |
| Chribble | 2–16 | ca. 15 Min. | Zeichnen und Raten (à la Skribbl): Stift, Füllen, Radierer, Rückgängig; Buchstaben-Tipps; «knapp daneben»; eigene Begriffe |
| Fondue.io | 1–24 | ca. 4 Min. | Echtzeit-Arena (à la Agar.io): flüssiger Käse frisst Brot und einander; Leertaste teilt dich (bis 16 Teile), W spuckt Käse aus (füttern), die Teile fliessen wieder zusammen; Käse-Bots |
| Schlängle | 1–16 | ca. 3 Min. | Schlangen-Arena (à la Slither.io): folgt frei der Maus, Klick oder Leertaste für Schub, wer crasht, zerfällt zu Punkten; Bots |
| Zack! | 1–24 | ca. 3 Min. | Reaktionsduell: grün, Murmeli oder Zahl – mit Finten; Millisekunden-Bestzeit |
| Quizle | 1–24 | ca. 8 Min. | Schnellquiz (à la Kahoot): vier Farben, Tempo-Punkte, Serien; Schweiz, Gaming, Essen, Allgemeinwissen |
| Tipp-Rennen | 1–16 | ca. 5 Min. | Tipp-Wettrennen (à la TypeRacer): Schweizer Sätze, Autos auf der Strasse, WPM |
| Stadt-Land-Fluss | 2–16 | ca. 15 Min. | eigene Kategorien, Schweizer Extras, Abstimmung über Antworten |
| Werwölfeln | 6–18 | ca. 25 Min. | Werwolf, Dorf, Seherin, Hexe; Rudel- und Geister-Chat; App ersetzt den Spielleiter |

Ausgeschaltet, aber noch im Code (im Adminbereich wieder einschaltbar): **Gumpi** (Ein-Tipp-Arcade à la Flappy Bird) und **Turmli** (Stapeln à la Stack).

Spiele, die allein gehen, haben auf der Startseite **Sofort spielen**: ein eigener Raum startet direkt, Freunde kommen per Code dazu.

Dazu für alle: **Avatare** (32 freche Gamer-Figuren als SVG und 12 Farben, auf der Startseite oder per Klick auf den eigenen Avatar im Raum; mit Discord-Konto baut man sich unter `/profil` aus Kopf, Farbe, Augen, Mund, Hut und Extra einen eigenen), **Musik und Effekte** pro Spiel mit Reglern oben rechts, und **Verlassen und wieder beitreten**: Wer eine laufende Runde verlässt, behält den Platz und sieht auf der Startseite «Du warst in einer laufenden Runde – wieder beitreten». Auch nach dem Spiel kommt man mit den Abendpunkten zurück, solange der Raum besteht.

**Auf dem Handy** läuft alles im Browser und passt sich an: Navigation unten (Magazin, Spieler, Chat), zwei Cover nebeneinander im Magazin, eine Startleiste für den Host, ein kompakter Spielrahmen und quer gehalten eine schmale Leiste rechts. In Fondue.io und Schlängle steuert ein Daumen-Joystick (Daumen irgendwo aufs Feld legen und ziehen), Teilen, Füttern und Schub sind grosse Knöpfe für den rechten Daumen. Über «Zum Home-Bildschirm» startet SwissHub Games wie eine App im Vollbild.

## Schnellstart

```bash
npm install
npm run dev          # Server :3001 + Web :5173 (mit Proxy)
```

Dann <http://localhost:5173> öffnen. Allein testen? Raum erstellen und Bots dazuholen:

```bash
npx tsx scripts/join.ts RAUMCODE 5            # 5 Bots spielen mit
npx tsx scripts/join.ts RAUMCODE 5 --passive  # Bots schreiben, rufen aber nie «Stopp»
```

Weitere Befehle:

```bash
npm test             # Spielregeln (Vitest)
npm run typecheck    # TypeScript für Server und Web
npm run build        # Web-Client nach apps/web/dist
npm start            # Server liefert dist aus, Port 3001
npx tsx scripts/bots.ts --rooms 20 --bots 10   # Lasttest (Server mit ROOM_CREATE_LIMIT/JOIN_LIMIT hochsetzen)
```

## Aufbau

```text
apps/
  server/        Kern: Räume, Lobby, Wiederverbinden, Timer, Chat, Scoreboard (Express + Socket.io),
                 Discord-Anmeldung (auth.ts), Adminbereich (admin.ts), Speicher (store.ts)
  web/           Client: Start, Lobby/Magazin, Spielrahmen, Resultate (React + Vite)
packages/
  shared/        GameModule-Schnittstelle, Protokoll, Textfilter
games/
  index.ts       Liste der Spiele (Server)
  client.ts      Liste der Spiel-Ansichten (Browser)
  sound.ts       Musik und Effekte (Web Audio), eigene Dateien
  ui-kit.tsx     Avatar für Kern und Spiele
  sounds/        eigene Audiodateien des Kerns (optional)
  chribble/           server.ts · client.tsx · words.ts · Tests
  fondue/             server.ts · client.tsx · Tests (Echtzeit)
  quizle/             server.ts · client.tsx · questions.ts · Tests
  stadt-land-fluss/   server.ts · client.tsx · content.ts · slf.css · Tests
  werwolf/            server.ts · roles.ts · client.tsx · werwolf.css · Tests
scripts/         Bots für Tests und Lasttests
```

**Der Server entscheidet alles.** Der Browser schickt nur Aktionen. Jedes Spiel liefert über `view()` für jede Person nur das, was sie sehen darf – Rollen und Antworten verlassen den Server nie auf einem anderen Weg.

## Ein neues Spiel hinzufügen

1. Ordner `games/<id>/` anlegen.
2. `server.ts` exportiert ein `GameModule` (siehe `packages/shared/src/game-sdk.ts`): `meta`, `settingsFields`, `defaultSettings`, `setup`, `onAction`, optional `onTimer`/`onPlayerLeave`/`chat`, dazu `view`, `isOver`, `results`.
3. `client.tsx` exportiert `{ id, View, Cover, howTo }`. `View` bekommt `view`, `room`, `me` und `send(action)`.
4. In `games/index.ts` und `games/client.ts` eintragen.
5. Tests mit `games/test-utils.ts` schreiben (`harness()` spult Timer von Hand vor).

Echtzeit-Spiele (Bewegung, Zeichnen) setzen zusätzlich `tickMs`, `onTick`, `onInput` und `frame`: Eingaben kommen über `input(...)` mit eigenem Rate-Limit, und `frame()` liefert pro Takt nur das Nötige an jeden Browser, ohne die ganze Raumansicht neu zu senden. Beispiele: `games/fondue`, `games/schlaengle` und `games/chribble`. `frame()` wird pro Browser aufgerufen – was «nur einmal pro Takt» gelten soll, setzt `onTick` (siehe `sendNow` in `games/gumpi`). Eingaben über `input(...)` dürfen unterwegs verloren gehen: Einmalige Tastendrücke (z. B. Teilen in Fondue.io) gehen darum als Aktion über `send(...)`, Dauerzustände (Schub in Schlängle) werden regelmässig wiederholt.

Entfernen: Eintrag löschen oder `meta.enabled = false`. Timer, Abstimmungen, Chat-Kanäle und das Abend-Scoreboard stellt der Kern – ein Spiel meldet nur Rohpunkte, der Kern rechnet sie nach Rang in Abendpunkte um (Platz 1 = 10).

## Musik und Effekte

Jedes Spiel bringt ein Musikrezept und Effekte mit (`music` und `sfx` in `client.tsx`). Der Browser erzeugt daraus Klänge per Web Audio – ohne Dateien und ohne Lizenzfragen. Eigene Audiodateien ersetzen die Rezepte, einfach ablegen und neu bauen:

| Datei | Wirkung |
| --- | --- |
| `games/<spiel>/sounds/music-main.mp3` | Hintergrundmusik des Spiels (Schleife) |
| `games/werwolf/sounds/music-night.mp3`, `music-day.mp3` | Stimmung je Phase (Spiele wählen sie über `musicTrack`) |
| `games/<spiel>/sounds/<effekt>.mp3` | ersetzt einen Effekt, z. B. `correct`, `wrong`, `eat`, `whoosh` |
| `games/sounds/music-lobby.mp3` | Musik im Magazin |
| `games/sounds/<effekt>.mp3` | Effekte des Kerns: `join`, `leave`, `start`, `fanfare`, `tick`, `urgent`, `pop`, `click` |

Erlaubt sind `.mp3`, `.ogg`, `.wav` und `.m4a`. Achte bei fremder Musik auf die Lizenz. Ton und Musik lassen sich im Raum oben rechts regeln oder stumm schalten; die Wahl bleibt im Browser gespeichert.

## Discord-Anmeldung und Adminbereich

Die Anmeldung ist **freiwillig**: Ohne Konto läuft alles wie bisher, es wird nur nichts gespeichert. Wer sich mit Discord anmeldet, sammelt Statistik (gespielte Runden, Siege, Rekorde, Abendpunkte pro Spiel) und sieht sie unter `/profil`. Dort lässt sie sich auch wieder löschen. Jedes Profil ist unter `/profil/<Discord-ID>` öffentlich teilbar (Knopf «Profil teilen»).

Adminrechte hat, wer auf dem SwissHub-Discord eine der Rollen in `ADMIN_ROLE_IDS` trägt (Standard: `1019201276451500092` und `1281277127383056445`). Die Rollen werden bei jeder Anmeldung geprüft; Adminrechte gelten danach 12 Stunden (`ADMIN_SESSION_HOURS`). Der Adminbereich unter `/admin` kann:

- Spiele ein- und ausschalten (wirkt sofort auf Startseite und Lobbys)
- alle Räume live sehen, mit Spielern und IP; Personen entfernen oder sperren (IP und, falls angemeldet, Discord-Konto; 1 Stunde bis für immer)
- Sperren ansehen und aufheben, IPs auch von Hand sperren
- einen Hinweis oben auf der Startseite setzen und Nachrichten in alle Räume schicken
- Wartungsmodus: keine neuen Räume, laufende spielen weiter (praktisch vor einem Update)
- Bestenliste der angemeldeten Spieler, Statistik einzelner Konten löschen, Protokoll aller Admin-Aktionen

Einrichten:

1. Auf <https://discord.com/developers/applications> eine App anlegen. Unter **OAuth2** die Redirect-URL `https://games.swisshub.gg/auth/discord/callback` eintragen, Client-ID und Client-Secret kopieren.
2. `.env.example` nach `.env` kopieren und ausfüllen (`PUBLIC_URL`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_GUILD_ID`, `SESSION_SECRET`).
3. Neu starten. Im Log steht dann «Discord-Anmeldung aktiv».

Einstellungen, Sperren und Statistik liegen als JSON im Ordner `DATA_DIR` (Docker: Volume `swisshub-games-data`). Backup: `docker compose cp gamenight:/app/data ./backup-data`.

## Betrieb

```bash
docker compose up -d --build
```

Der Container lauscht auf Port 3001. Davor gehört ein Reverse Proxy mit HTTPS und WebSocket-Weiterleitung, zum Beispiel Caddy:

```caddyfile
games.swisshub.gg {
  reverse_proxy localhost:3001
}
```

| Variable | Standard | Zweck |
| --- | --- | --- |
| `PORT` | 3001 | Port des Servers |
| `TRUST_PROXY` | – | `1` hinter einem Reverse Proxy, damit Rate-Limits die echte IP sehen |
| `MAX_ROOMS` | 500 | Obergrenze gleichzeitiger Räume |
| `ROOM_CREATE_LIMIT` | 6 | neue Räume pro IP (danach einer pro 100 s) |
| `JOIN_LIMIT` | 20 | Beitrittsversuche pro IP und Minute |
| `DATA_DIR` | `data` | Ordner für Einstellungen, Sperren und Statistik |
| `PUBLIC_URL`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_GUILD_ID`, `SESSION_SECRET` | – | Discord-Anmeldung und Adminbereich (siehe oben) |
| `ADMIN_ROLE_IDS` | SwissHub-Admin-Rollen | Discord-Rollen mit Adminrechten, Komma-getrennt |

`GET /health` liefert Räume, verbundene Spieler und Laufzeit – für Uptime Kuma o. ä.

## Sicherheit und Datenschutz

- Jede Eingabe wird auf dem Server geprüft und begrenzt; Namen und Chat laufen durch einen Wortfilter und werden nie als HTML eingefügt.
- Rate-Limits pro Verbindung (Aktionen, Chat) und pro IP (Räume, Beitritte).
- Raumcodes ohne verwechselbare Zeichen (0/O, 1/I/L), fünf Stellen.
- Konto freiwillig, keine Tracker. Im Browser liegt ein Sitzungs-Token (localStorage), damit ein Reload an den gleichen Platz führt. Wer sich mit Discord anmeldet, bekommt zusätzlich ein signiertes, HttpOnly-Cookie; gespeichert werden nur Discord-ID, Name, Bild und Spielergebnisse.
- Admin-Aktionen brauchen die Discord-Rolle, einen Schutz-Header gegen fremde Seiten (CSRF) und werden protokolliert. Gesperrte IPs und Konten kommen nicht mehr in Räume.
- Chat und Spielverläufe bleiben nur im Arbeitsspeicher. Räume ohne verbundene Spieler verschwinden nach 10 Minuten.

Für den öffentlichen Betrieb fehlen noch Impressum und Datenschutzerklärung auf der Startseite.

## Noch offen

- Raumzustand in Redis sichern (übersteht Neustarts, mehrere Server)
- Melde-Knopf an die SwissHub-Moderation (Discord-Webhook)
- Streaming-Modus für den Host
- Weitere Spiele und Werwolf-Rollen (Jäger, Amor, Beschützer)

## Lizenzen von Fremdmaterial

- Schachfiguren «Cburnett» von Wikimedia Commons (User:Cburnett), BSD-Lizenz – siehe `games/schach/pieces.ts`.
