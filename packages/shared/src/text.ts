/** Entfernt Steuerzeichen und überflüssige Leerzeichen. */
export function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Vergleichsform für Antworten: klein, ohne Akzente, ä→ae, ß→ss.
 * «Zürich», «zuerich» und « ZÜRICH » ergeben dasselbe.
 */
export function foldAnswer(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/** Erster Buchstabe für den Buchstaben-Check (Ä zählt als A). */
export function firstLetter(raw: string): string {
  const folded = raw
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  return folded.charAt(0);
}

const BLOCKED = [
  'arschloch', 'hurensohn', 'wichser', 'fotze', 'missgeburt', 'spast', 'schlampe',
  'nigger', 'neger', 'kanake', 'schwuchtel', 'nazi', 'heil hitler',
];

/** Einfacher Wortfilter für Namen und Chat. Ersetzt Treffer durch Sterne. */
export function filterWords(text: string): string {
  let out = text;
  for (const word of BLOCKED) {
    const pattern = new RegExp(word.split('').join('[^a-zA-ZäöüÄÖÜ]*'), 'gi');
    out = out.replace(pattern, (m) => '*'.repeat(m.length));
  }
  return out;
}
