export type RoleId = 'werwolf' | 'dorf' | 'seherin' | 'hexe';
export type Team = 'wolves' | 'village';

export interface RoleInfo {
  id: RoleId;
  name: string;
  team: Team;
  /** Kurz, für die Rollenkarte. */
  goal: string;
  ability: string;
}

/**
 * Rollenkatalog. Eine neue Rolle braucht hier einen Eintrag, einen Platz in
 * `assignRoles` und – falls sie nachts handelt – einen eigenen Nachtschritt.
 */
export const ROLES: Record<RoleId, RoleInfo> = {
  werwolf: {
    id: 'werwolf',
    name: 'Werwolf',
    team: 'wolves',
    goal: 'Fresst das Dorf, bis ihr in der Überzahl seid.',
    ability: 'Nachts wählt ihr gemeinsam ein Opfer. Ihr erkennt euch gegenseitig.',
  },
  dorf: {
    id: 'dorf',
    name: 'Dorfbewohner:in',
    team: 'village',
    goal: 'Findet alle Werwölfe und stimmt sie aus dem Dorf.',
    ability: 'Keine Spezialfähigkeit – aber deine Stimme am Tag zählt.',
  },
  seherin: {
    id: 'seherin',
    name: 'Seherin',
    team: 'village',
    goal: 'Findet alle Werwölfe und stimmt sie aus dem Dorf.',
    ability: 'Jede Nacht siehst du, ob eine Person ein Werwolf ist.',
  },
  hexe: {
    id: 'hexe',
    name: 'Hexe',
    team: 'village',
    goal: 'Findet alle Werwölfe und stimmt sie aus dem Dorf.',
    ability: 'Ein Heiltrank rettet das Opfer der Nacht, ein Gifttrank tötet. Beide je einmal.',
  },
};

/** Rollen-Mix nach Spielerzahl: etwa ein Werwolf auf vier Spieler. */
export function roleList(count: number, opts: { seherin: boolean; hexe: boolean }): RoleId[] {
  const wolves = Math.max(1, Math.floor(count / 4));
  const roles: RoleId[] = Array.from({ length: wolves }, () => 'werwolf');
  if (opts.seherin && count >= 5) roles.push('seherin');
  if (opts.hexe && count >= 6) roles.push('hexe');
  while (roles.length < count) roles.push('dorf');
  return roles;
}
