/**
 * Avatare zum Auswählen. Der Server nimmt nur IDs aus dieser Liste an,
 * der Browser zeigt das passende Motiv.
 */
export const AVATARS = [
  { id: 'fuchs', glyph: '🦊', label: 'Fuchs' },
  { id: 'baer', glyph: '🐻', label: 'Bär' },
  { id: 'steinbock', glyph: '🐐', label: 'Steinbock' },
  { id: 'murmeli', glyph: '🐿️', label: 'Murmeli' },
  { id: 'kuh', glyph: '🐮', label: 'Kuh' },
  { id: 'wolf', glyph: '🐺', label: 'Wolf' },
  { id: 'eule', glyph: '🦉', label: 'Eule' },
  { id: 'frosch', glyph: '🐸', label: 'Frosch' },
  { id: 'panda', glyph: '🐼', label: 'Panda' },
  { id: 'loewe', glyph: '🦁', label: 'Löwe' },
  { id: 'tiger', glyph: '🐯', label: 'Tiger' },
  { id: 'koala', glyph: '🐨', label: 'Koala' },
  { id: 'pinguin', glyph: '🐧', label: 'Pinguin' },
  { id: 'krake', glyph: '🐙', label: 'Krake' },
  { id: 'einhorn', glyph: '🦄', label: 'Einhorn' },
  { id: 'drache', glyph: '🐲', label: 'Drache' },
  { id: 'dino', glyph: '🦖', label: 'Dino' },
  { id: 'hase', glyph: '🐰', label: 'Hase' },
  { id: 'katze', glyph: '🐱', label: 'Katze' },
  { id: 'hund', glyph: '🐶', label: 'Hund' },
  { id: 'alien', glyph: '👽', label: 'Alien' },
  { id: 'roboter', glyph: '🤖', label: 'Roboter' },
  { id: 'geist', glyph: '👻', label: 'Geist' },
  { id: 'ninja', glyph: '🥷', label: 'Ninja' },
  { id: 'kaese', glyph: '🧀', label: 'Käse' },
  { id: 'schoggi', glyph: '🍫', label: 'Schoggi' },
  { id: 'berg', glyph: '🏔️', label: 'Berg' },
  { id: 'ski', glyph: '⛷️', label: 'Skifahrer' },
  { id: 'krone', glyph: '👑', label: 'Krone' },
  { id: 'rakete', glyph: '🚀', label: 'Rakete' },
  { id: 'controller', glyph: '🎮', label: 'Controller' },
  { id: 'pizza', glyph: '🍕', label: 'Pizza' },
] as const;

export type AvatarId = (typeof AVATARS)[number]['id'];

const BY_ID = new Map<string, (typeof AVATARS)[number]>(AVATARS.map((a) => [a.id, a]));

export function isAvatar(id: unknown): id is AvatarId {
  return typeof id === 'string' && BY_ID.has(id);
}

export function avatarGlyph(id: string | undefined | null): string | null {
  return (id && BY_ID.get(id)?.glyph) || null;
}

/** Gut unterscheidbare Spielerfarben auf dunklem Grund. */
export const PLAYER_COLORS = [
  '#ff5a5f', '#4ea8ff', '#3ddc97', '#ffb84d', '#c084fc', '#2dd4bf',
  '#f472b6', '#a3e635', '#fb923c', '#60a5fa', '#e879f9', '#facc15',
];

export function isPlayerColor(c: unknown): c is string {
  return typeof c === 'string' && PLAYER_COLORS.includes(c);
}
