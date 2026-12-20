/**
 * Begriffe für Spion. Pro Kategorie gut beschreibbare Wörter, damit man
 * Hinweise geben kann, ohne zu viel zu verraten.
 */
export const CATEGORIES: Record<string, { label: string; words: string[] }> = {
  schweiz: {
    label: 'Orte in der Schweiz',
    words: ['Matterhorn', 'Rheinfall', 'Kapellbrücke', 'Bundeshaus', 'Jungfraujoch', 'Zytglogge', 'Lago Maggiore', 'Rigi', 'Aletschgletscher', 'Chillon', 'Zürichsee', 'Gotthard', 'Säntis', 'Creux du Van', 'Bärengraben', 'Oeschinensee', 'Pilatus', 'Basler Münster'],
  },
  essen: {
    label: 'Essen & Trinken',
    words: ['Fondue', 'Raclette', 'Rösti', 'Älplermagronen', 'Zopf', 'Birchermüesli', 'Cervelat', 'Ovomaltine', 'Rivella', 'Basler Läckerli', 'Meringue', 'Tirggel', 'Capuns', 'Bündnerfleisch', 'Schoggi', 'Kebab', 'Pizza', 'Sushi', 'Gipfeli', 'Glühwein'],
  },
  orte: {
    label: 'Orte im Alltag',
    words: ['Bahnhof', 'Spital', 'Kino', 'Hallenbad', 'Migros', 'Coiffeur', 'Bibliothek', 'Zahnarzt', 'Skilift', 'Flughafen', 'Schulzimmer', 'Fitnessstudio', 'Campingplatz', 'Bergbeiz', 'Waschküche', 'Kirche', 'Tankstelle', 'Zoo', 'Casino', 'Gefängnis'],
  },
  berufe: {
    label: 'Berufe',
    words: ['Pilotin', 'Bäcker', 'Polizist', 'Lehrerin', 'Koch', 'Feuerwehrmann', 'Tierärztin', 'Bauer', 'Zahnärztin', 'Streamer', 'Pöstler', 'Coiffeuse', 'Bergführer', 'Astronautin', 'Schreiner', 'Detektiv', 'Zauberer', 'Programmiererin', 'DJ', 'Bademeister'],
  },
  tiere: {
    label: 'Tiere',
    words: ['Murmeltier', 'Steinbock', 'Kuh', 'Pinguin', 'Giraffe', 'Krake', 'Bernhardiner', 'Fledermaus', 'Hai', 'Schnecke', 'Eichhörnchen', 'Flamingo', 'Igel', 'Wolf', 'Elefant', 'Papagei', 'Biene', 'Känguru', 'Faultier', 'Fuchs'],
  },
  gaming: {
    label: 'Gaming',
    words: ['Minecraft', 'Fortnite', 'Mario Kart', 'Tetris', 'Pac-Man', 'Pokémon', 'Zelda', 'Among Us', 'League of Legends', 'GTA', 'Rocket League', 'Valorant', 'Counter-Strike', 'Sims', 'FIFA', 'Animal Crossing', 'Roblox', 'Overwatch', 'Clash Royale', 'Wii Sports'],
  },
  freizeit: {
    label: 'Freizeit & Sport',
    words: ['Skifahren', 'Schwingen', 'Jassen', 'Wandern', 'Unihockey', 'Eishockey', 'Velofahren', 'Bowling', 'Minigolf', 'Karaoke', 'Klettern', 'Schlitteln', 'Grillieren', 'Tennis', 'Fussball', 'Yoga', 'Escape Room', 'Konzert', 'Openair', 'Fasnacht'],
  },
  sachen: {
    label: 'Gegenstände',
    words: ['Sackmesser', 'Regenschirm', 'Kuhglocke', 'Zahnbürste', 'Handy', 'Kopfhörer', 'Velo', 'Alphorn', 'Fernbedienung', 'Rucksack', 'Sonnenbrille', 'Kaffeemaschine', 'Taschenlampe', 'Schlüssel', 'Wecker', 'Gitarre', 'Kerze', 'Staubsauger', 'Pfanne', 'Controller'],
  },
};

export const CATEGORY_IDS = Object.keys(CATEGORIES);
