/**
 * Fragen für Quizli. Die erste Antwort ist immer die richtige –
 * das Spiel mischt die Reihenfolge für jede Frage neu.
 */
export interface Question {
  cat: 'schweiz' | 'gaming' | 'allgemein' | 'essen';
  q: string;
  a: [string, string, string, string];
}

export const QUESTIONS: Question[] = [
  // Schweiz
  { cat: 'schweiz', q: 'Welche Stadt ist die Bundesstadt der Schweiz?', a: ['Bern', 'Zürich', 'Genf', 'Basel'] },
  { cat: 'schweiz', q: 'Wie viele Kantone hat die Schweiz?', a: ['26', '23', '24', '28'] },
  { cat: 'schweiz', q: 'Wie heisst der höchste Gipfel der Schweiz?', a: ['Dufourspitze', 'Matterhorn', 'Jungfrau', 'Eiger'] },
  { cat: 'schweiz', q: 'Wie viele Landessprachen hat die Schweiz?', a: ['4', '3', '5', '2'] },
  { cat: 'schweiz', q: 'Welcher ist der grösste See, der ganz in der Schweiz liegt?', a: ['Neuenburgersee', 'Genfersee', 'Bodensee', 'Vierwaldstättersee'] },
  { cat: 'schweiz', q: 'Für welchen Kanton steht das Kürzel «GR»?', a: ['Graubünden', 'Glarus', 'Genf', 'Aargau'] },
  { cat: 'schweiz', q: 'Auf welches Jahr ist der Bundesbrief datiert?', a: ['1291', '1315', '1848', '1515'] },
  { cat: 'schweiz', q: 'Seit wann ist die Schweiz Mitglied der UNO?', a: ['2002', '1945', '1992', '2010'] },
  { cat: 'schweiz', q: 'Welcher ist der längste Eisenbahntunnel der Welt?', a: ['Gotthard-Basistunnel', 'Lötschberg-Basistunnel', 'Simplontunnel', 'Eurotunnel'] },
  { cat: 'schweiz', q: 'Wie viele Mitglieder hat der Bundesrat?', a: ['7', '5', '9', '12'] },
  { cat: 'schweiz', q: 'In welcher Stadt hat das Internationale Olympische Komitee seinen Sitz?', a: ['Lausanne', 'Genf', 'Zürich', 'Bern'] },
  { cat: 'schweiz', q: 'Welcher Fluss fliesst durch Basel?', a: ['Rhein', 'Aare', 'Rhone', 'Reuss'] },
  { cat: 'schweiz', q: 'Wie heisst das Mädchen aus Johanna Spyris berühmtem Roman?', a: ['Heidi', 'Klara', 'Vreneli', 'Pippi'] },
  { cat: 'schweiz', q: 'Welcher Pass verbindet Uri mit dem Tessin?', a: ['Gotthardpass', 'Furkapass', 'Sustenpass', 'Julierpass'] },
  { cat: 'schweiz', q: 'Welches ist die bevölkerungsreichste Stadt der Schweiz?', a: ['Zürich', 'Genf', 'Basel', 'Bern'] },
  { cat: 'schweiz', q: 'Welcher Kanton ist flächenmässig der grösste?', a: ['Graubünden', 'Bern', 'Wallis', 'Tessin'] },
  { cat: 'schweiz', q: 'In welcher Stadt steht der Zytglogge-Turm?', a: ['Bern', 'Luzern', 'Solothurn', 'Thun'] },
  { cat: 'schweiz', q: 'Welcher Schweizer gewann 20 Grand-Slam-Titel im Einzel?', a: ['Roger Federer', 'Stan Wawrinka', 'Marc Rosset', 'Heinz Günthardt'] },
  { cat: 'schweiz', q: 'Was meint man mit dem «Röstigraben»?', a: ['Die Kulturgrenze zwischen Deutsch- und Westschweiz', 'Einen Wanderweg im Emmental', 'Eine Rinne in der Bratpfanne', 'Den tiefsten Punkt der Schweiz'] },
  { cat: 'schweiz', q: 'Was ist ein «Znüni»?', a: ['Eine Zwischenmahlzeit am Vormittag', 'Ein Kartenspiel', 'Ein Schulfach', 'Ein Volksfest im Herbst'] },
  { cat: 'schweiz', q: 'Welches Tier ist im Wappen der Stadt Bern?', a: ['Bär', 'Stier', 'Steinbock', 'Löwe'] },
  { cat: 'schweiz', q: 'Welche Währung hat die Schweiz?', a: ['Franken', 'Euro', 'Taler', 'Krone'] },
  { cat: 'schweiz', q: 'Wann feiert die Schweiz ihren Nationalfeiertag?', a: ['1. August', '1. Mai', '6. Dezember', '26. Oktober'] },

  // Gaming
  { cat: 'gaming', q: 'Wie heisst der berühmte Klempner von Nintendo?', a: ['Mario', 'Luigi', 'Wario', 'Toad'] },
  { cat: 'gaming', q: 'In welchem Jahr erschien die Vollversion 1.0 von Minecraft?', a: ['2011', '2009', '2014', '2006'] },
  { cat: 'gaming', q: 'Wie viele Personen können höchstens in einer Among-Us-Runde mitspielen?', a: ['15', '10', '12', '20'] },
  { cat: 'gaming', q: 'Welche Farbe hat Pac-Man?', a: ['Gelb', 'Rot', 'Blau', 'Grün'] },
  { cat: 'gaming', q: 'Auf welcher Karte spielt man klassisch League of Legends?', a: ['Kluft der Beschwörer', 'Dust II', 'Erangel', 'Hyrule'] },
  { cat: 'gaming', q: 'Wie heisst der Held in «The Legend of Zelda»?', a: ['Link', 'Zelda', 'Ganon', 'Navi'] },
  { cat: 'gaming', q: 'Welche Firma entwickelt Fortnite?', a: ['Epic Games', 'Riot Games', 'Valve', 'Blizzard'] },
  { cat: 'gaming', q: 'Welches Pokémon hat im Pokédex die Nummer 25?', a: ['Pikachu', 'Glumanda', 'Bisasam', 'Evoli'] },
  { cat: 'gaming', q: 'Aus wie vielen Quadraten besteht jeder Stein in Tetris?', a: ['4', '3', '5', '6'] },
  { cat: 'gaming', q: 'Wofür steht «GG» am Ende einer Runde?', a: ['Good Game', 'Get Going', 'Great Gold', 'Gute Gelegenheit'] },
  { cat: 'gaming', q: 'Wie heisst das Maskottchen von Discord?', a: ['Wumpus', 'Clyde', 'Blurple', 'Nelly'] },
  { cat: 'gaming', q: 'Welche Farbe hat ein Creeper in Minecraft?', a: ['Grün', 'Schwarz', 'Lila', 'Braun'] },
  { cat: 'gaming', q: 'Was spielt man in Rocket League?', a: ['Fussball mit Autos', 'Basketball mit Raketen', 'Rennen im All', 'Golf mit Drohnen'] },
  { cat: 'gaming', q: 'Was bedeutet «AFK»?', a: ['Away from Keyboard', 'Always Fight Kills', 'Auf Freunde Klicken', 'All for Kings'] },
  { cat: 'gaming', q: 'Welche Konsole stammt von Sony?', a: ['PlayStation', 'Xbox', 'Switch', 'Dreamcast'] },
  { cat: 'gaming', q: 'Wie heisst die Firma hinter Counter-Strike und Steam?', a: ['Valve', 'Ubisoft', 'EA', 'Bethesda'] },

  // Allgemein
  { cat: 'allgemein', q: 'Welcher Planet ist der Sonne am nächsten?', a: ['Merkur', 'Venus', 'Mars', 'Erde'] },
  { cat: 'allgemein', q: 'Welches chemische Zeichen hat Gold?', a: ['Au', 'Go', 'Ag', 'Gd'] },
  { cat: 'allgemein', q: 'Wie viele Beine hat eine Spinne?', a: ['8', '6', '10', '12'] },
  { cat: 'allgemein', q: 'Welches ist das grösste Säugetier der Welt?', a: ['Blauwal', 'Afrikanischer Elefant', 'Pottwal', 'Giraffe'] },
  { cat: 'allgemein', q: 'Wer malte die Mona Lisa?', a: ['Leonardo da Vinci', 'Michelangelo', 'Raffael', 'Vincent van Gogh'] },
  { cat: 'allgemein', q: 'Wie viele Minuten hat ein Tag?', a: ['1440', '1200', '1600', '960'] },
  { cat: 'allgemein', q: 'Welches Land hat seit 2023 die meisten Einwohner?', a: ['Indien', 'China', 'USA', 'Indonesien'] },
  { cat: 'allgemein', q: 'Wie heisst der höchste Berg der Welt?', a: ['Mount Everest', 'K2', 'Kilimandscharo', 'Mont Blanc'] },
  { cat: 'allgemein', q: 'Wie viele Saiten hat eine gewöhnliche Gitarre?', a: ['6', '4', '5', '8'] },
  { cat: 'allgemein', q: 'Welcher ist der längste Fluss Europas?', a: ['Wolga', 'Donau', 'Rhein', 'Loire'] },
  { cat: 'allgemein', q: 'Welche Farbe entsteht, wenn man Blau und Gelb mischt?', a: ['Grün', 'Orange', 'Lila', 'Braun'] },
  { cat: 'allgemein', q: 'Wie viele Spieler hat eine Fussballmannschaft auf dem Feld?', a: ['11', '10', '9', '12'] },
  { cat: 'allgemein', q: 'Wie viele Zähne hat ein Erwachsener mit Weisheitszähnen?', a: ['32', '28', '30', '36'] },
  { cat: 'allgemein', q: 'Wofür steht H₂O?', a: ['Wasser', 'Wasserstoffperoxid', 'Salz', 'Sauerstoff'] },
  { cat: 'allgemein', q: 'In welcher Stadt steht der Eiffelturm?', a: ['Paris', 'Lyon', 'Brüssel', 'Marseille'] },
  { cat: 'allgemein', q: 'Wie viele Felder hat ein Schachbrett?', a: ['64', '48', '81', '100'] },

  // Essen
  { cat: 'essen', q: 'Was ist die Hauptzutat einer Rösti?', a: ['Kartoffeln', 'Reis', 'Mais', 'Zwiebeln'] },
  { cat: 'essen', q: 'Wer erfand das Birchermüesli?', a: ['Maximilian Bircher-Benner', 'Henri Nestlé', 'Rudolf Lindt', 'Julius Maggi'] },
  { cat: 'essen', q: 'Welcher Schweizer Käse ist für seine grossen Löcher bekannt?', a: ['Emmentaler', 'Gruyère', 'Sbrinz', 'Tête de Moine'] },
  { cat: 'essen', q: 'Was sind Basler Läckerli?', a: ['Lebkuchenartiges Gebäck', 'Schokoladetrüffel', 'Salzbrezeln', 'Kleine Würste'] },
  { cat: 'essen', q: 'Was stellt Ricola vor allem her?', a: ['Kräuterbonbons', 'Schokolade', 'Mineralwasser', 'Käse'] },
  { cat: 'essen', q: 'Aus welchen zwei Käsen besteht ein Fondue moitié-moitié?', a: ['Gruyère und Vacherin fribourgeois', 'Emmentaler und Appenzeller', 'Raclette und Tilsiter', 'Sbrinz und Mozzarella'] },
  { cat: 'essen', q: 'Was isst man klassisch zu Zürcher Geschnetzeltem?', a: ['Rösti', 'Pommes frites', 'Spätzli', 'Polenta'] },
  { cat: 'essen', q: 'Was ist Rivella?', a: ['Ein Getränk aus Milchserum', 'Ein Bergkäse', 'Ein Fluss im Tessin', 'Eine Schokolademarke'] },
];
