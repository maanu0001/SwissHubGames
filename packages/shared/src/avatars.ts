/**
 * Avatare: kleine, freche Gamer-Figuren als SVG – zusammengesetzt aus
 * Kopf, Farbe, Augen, Mund, Kopfbedeckung und Extra.
 *
 * Ein Avatar ist entweder eine fertige Figur aus `AVATARS` (z. B. `noob`)
 * oder ein eigener Bau im Format `av.<kopf>.<farbe>.<augen>.<mund>.<hut>.<extra>`.
 * Der Server prüft nur das Format, der Browser malt daraus das Bild.
 */

export const AVATAR_PARTS = {
  body: ['Blob', 'Bot', 'Katze', 'Alien', 'Geist', 'Schädel', 'Monster', 'Frosch', 'Schleim'],
  skin: ['Giftgrün', 'Neon-Cyan', 'Pink', 'Lila', 'Orange', 'Gelb', 'Rot', 'Mint', 'Blau', 'Weiss', 'Anthrazit', 'Türkis', 'Pfirsich', 'Kakao'],
  eyes: ['Normal', 'Sonnenbrille', 'Laser', 'Müde', 'Wütend', 'Visier', 'K.o.', 'Verliebt', 'Zyklop', 'Schwindlig', 'Pixelbrille', 'Sterne'],
  mouth: ['Grinsen', 'Zunge', 'Vampir', 'Schmunzeln', 'Schock', 'Monsterzähne', 'Ninja-Maske', 'Schnauz', 'Kaugummi', 'Goldzähne'],
  top: ['Nichts', 'Cap verkehrt', 'Headset', 'Krone', 'Hörner', 'Irokese', 'Mütze', 'Heiligenschein', 'Propeller', 'Stirnband', 'Katzenohren-Headset', 'Zauberhut'],
  extra: ['Nichts', 'Rotbäckchen', 'Narbe', 'Pflaster', 'Schweisstropfen', 'Goldkette', 'Ohrring', 'Feuer-Aura', 'Glitzer', 'Glitch'],
} as const;

export type AvatarPart = keyof typeof AVATAR_PARTS;
export const PART_ORDER: AvatarPart[] = ['body', 'skin', 'eyes', 'mouth', 'top', 'extra'];
export type Look = Record<AvatarPart, number>;

const SKINS = ['#a3e635', '#22d3ee', '#f472b6', '#a78bfa', '#fb923c', '#facc15', '#f87171', '#34d399', '#60a5fa', '#e5e7eb', '#475569', '#2dd4bf', '#fdba74', '#a16207'];

const look = (body: number, skin: number, eyes: number, mouth: number, top: number, extra: number): Look => ({ body, skin, eyes, mouth, top, extra });

/** Fertige Figuren zum schnellen Auswählen. */
export const AVATARS = [
  { id: 'noob', label: 'Noob', look: look(0, 0, 0, 0, 8, 4) },
  { id: 'tryhard', label: 'Tryhard', look: look(0, 1, 4, 5, 2, 4) },
  { id: 'gg-ez', label: 'GG EZ', look: look(0, 5, 1, 3, 1, 5) },
  { id: 'rage-quit', label: 'Rage Quit', look: look(6, 6, 4, 5, 4, 7) },
  { id: 'afk', label: 'AFK', look: look(4, 9, 3, 4, 0, 8) },
  { id: 'lagger', label: 'Lagger', look: look(1, 8, 5, 4, 0, 9) },
  { id: 'camper', label: 'Camper', look: look(7, 7, 1, 0, 6, 0) },
  { id: 'clutch', label: 'Clutch', look: look(2, 2, 2, 2, 10, 0) },
  { id: 'smurf', label: 'Smurf', look: look(0, 8, 10, 3, 6, 0) },
  { id: 'speedrunner', label: 'Speedrunner', look: look(3, 11, 5, 3, 9, 7) },
  { id: 'toxic', label: 'Toxic', look: look(8, 0, 4, 1, 4, 0) },
  { id: 'boss', label: 'Boss', look: look(6, 3, 2, 9, 3, 5) },
  { id: 'glitch', label: 'Glitch', look: look(5, 1, 8, 5, 0, 9) },
  { id: 'respawn', label: 'Respawn', look: look(4, 3, 6, 4, 7, 0) },
  { id: 'headshot', label: 'Headshot', look: look(0, 12, 6, 1, 0, 3) },
  { id: 'cracked', label: 'Cracked', look: look(3, 0, 2, 0, 2, 7) },
  { id: 'sweaty', label: 'Sweaty', look: look(0, 4, 4, 0, 9, 4) },
  { id: 'simp', label: 'Simp', look: look(2, 2, 7, 1, 0, 1) },
  { id: 'npc', label: 'NPC', look: look(1, 10, 0, 3, 0, 0) },
  { id: 'kaese', label: 'Fondue-Boss', look: look(8, 5, 9, 1, 11, 8) },
  { id: 'roboter', label: 'Roboter', look: look(1, 9, 5, 0, 2, 0) },
  { id: 'ninja', label: 'Ninja', look: look(0, 10, 4, 6, 9, 2) },
  { id: 'loot-goblin', label: 'Loot-Goblin', look: look(6, 7, 11, 9, 1, 5) },
  { id: 'streamer', label: 'Streamer', look: look(2, 3, 11, 0, 10, 8) },
  { id: 'wizard', label: 'Zauberer', look: look(5, 9, 9, 7, 11, 8) },
  { id: 'king', label: 'King', look: look(0, 5, 1, 9, 3, 5) },
  { id: 'gremlin', label: 'Gremlin', look: look(3, 7, 4, 5, 0, 6) },
  { id: 'chiller', label: 'Chiller', look: look(7, 0, 3, 3, 6, 0) },
  { id: 'demon', label: 'Demon', look: look(6, 6, 2, 2, 4, 7) },
  { id: 'angel', label: 'Engel', look: look(4, 9, 7, 0, 7, 8) },
  { id: 'vamp', label: 'Vampir', look: look(5, 3, 4, 2, 0, 0) },
  { id: 'frogger', label: 'Frogger', look: look(7, 7, 10, 0, 1, 0) },
] as const;

export type AvatarId = (typeof AVATARS)[number]['id'];
const BY_ID = new Map<string, (typeof AVATARS)[number]>(AVATARS.map((a) => [a.id, a]));

/** Eigener Bau → Kurzform `av.1.2.3.4.5.6`. */
export function encodeLook(l: Look): string {
  return `av.${PART_ORDER.map((p) => l[p]).join('.')}`;
}

/** Avatar-Wert (Figur oder eigener Bau) → Bausteine; `null`, wenn ungültig. */
export function lookOf(id: string | null | undefined): Look | null {
  if (!id || typeof id !== 'string') return null;
  const preset = BY_ID.get(id);
  if (preset) return { ...preset.look };
  const m = /^av((?:\.\d{1,2}){6})$/.exec(id);
  if (!m) return null;
  const nums = m[1].slice(1).split('.').map(Number);
  const out = {} as Look;
  for (let i = 0; i < PART_ORDER.length; i++) {
    const part = PART_ORDER[i];
    if (nums[i] >= AVATAR_PARTS[part].length) return null;
    out[part] = nums[i];
  }
  return out;
}

export function isAvatar(id: unknown): id is string {
  return typeof id === 'string' && lookOf(id) !== null;
}

export const isCustomAvatar = (id: string | null | undefined) => !!id && id.startsWith('av.') && isAvatar(id);

export function avatarLabel(id: string | null | undefined): string {
  if (!id) return '';
  return BY_ID.get(id)?.label ?? (isAvatar(id) ? 'Eigener Avatar' : '');
}

export function randomLook(random: () => number = Math.random): Look {
  const out = {} as Look;
  for (const p of PART_ORDER) out[p] = Math.floor(random() * AVATAR_PARTS[p].length);
  return out;
}

// ------------------------------------------------------------------ Zeichnen

const INK = '#0b0d12';
const OUT = `stroke="${INK}" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"`;

function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + (amount < 0 ? c * amount : (255 - c) * amount))));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('')}`;
}

/** Umriss des Kopfs – wird auch für Glitch und Schatten gebraucht. */
function bodyPath(body: number): string {
  switch (body) {
    case 1: // Bot
      return 'M24 28 H76 Q84 28 84 36 V78 Q84 88 74 88 H26 Q16 88 16 78 V36 Q16 28 24 28 Z';
    case 2: // Katze
      return 'M18 60 C18 44 20 36 24 30 L22 10 L40 24 C46 22 54 22 60 24 L78 10 L76 30 C80 36 82 44 82 60 C82 80 68 90 50 90 C32 90 18 80 18 60 Z';
    case 3: // Alien
      return 'M50 14 C78 14 90 34 86 52 C82 72 64 92 50 92 C36 92 18 72 14 52 C10 34 22 14 50 14 Z';
    case 4: // Geist
      return 'M18 56 C18 30 32 18 50 18 C68 18 82 30 82 56 V88 L72 80 L62 90 L50 80 L38 90 L28 80 L18 88 Z';
    case 5: // Schädel
      return 'M50 14 C72 14 86 28 86 48 C86 60 80 66 74 70 V82 Q74 90 66 90 H34 Q26 90 26 82 V70 C20 66 14 60 14 48 C14 28 28 14 50 14 Z';
    case 6: // Monster mit Zacken
      return 'M16 62 C16 46 20 34 28 28 L30 16 L38 24 L44 14 L50 22 L56 14 L62 24 L70 16 L72 28 C80 34 84 46 84 62 C84 80 70 90 50 90 C30 90 16 80 16 62 Z';
    case 7: // Frosch
      return 'M10 62 C10 50 16 44 22 42 C20 26 42 22 42 38 C46 37 54 37 58 38 C58 22 80 26 78 42 C84 44 90 50 90 62 C90 80 72 88 50 88 C28 88 10 80 10 62 Z';
    case 8: // Schleim mit Tropfen
      return 'M16 58 C16 32 32 18 50 18 C68 18 84 32 84 58 C84 70 82 76 80 82 C79 88 74 88 73 82 C72 78 70 80 68 84 C66 92 58 92 58 86 C57 82 54 86 50 86 C42 86 40 90 36 90 C30 90 30 84 30 82 C26 86 20 86 20 80 C17 74 16 66 16 58 Z';
    default: // Blob
      return 'M16 58 C16 32 30 18 50 18 C70 18 84 32 84 58 C84 80 70 90 50 90 C30 90 16 80 16 58 Z';
  }
}

/** Wo die Augen sitzen (y) – Frosch und Bot etwas anders. */
const eyeY = (body: number) => (body === 7 ? 34 : body === 1 ? 50 : body === 5 ? 46 : 50);
const mouthY = (body: number) => (body === 5 ? 76 : body === 7 ? 68 : 72);

function drawEyes(eyes: number, body: number, skin: string): string {
  const y = eyeY(body);
  const L = 36;
  const R = 64;
  const white = (x: number, r = 9) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" ${OUT}/>`;
  switch (eyes) {
    case 1: // Sonnenbrille
      return `<path d="M20 ${y - 7} H80 V${y - 3} Q78 ${y + 10} 66 ${y + 10} Q56 ${y + 10} 54 ${y} H46 Q44 ${y + 10} 34 ${y + 10} Q22 ${y + 10} 20 ${y - 3} Z" fill="${INK}"/>
<path d="M26 ${y - 3} L32 ${y - 3} L27 ${y + 4} Z M58 ${y - 3} L64 ${y - 3} L59 ${y + 4} Z" fill="#fff" opacity=".55"/>`;
    case 2: // Laser
      return `<circle cx="${L}" cy="${y}" r="13" fill="#ff2a3d" opacity=".35"/><circle cx="${R}" cy="${y}" r="13" fill="#ff2a3d" opacity=".35"/>
<path d="M${L} ${y} L2 ${y + 34} M${R} ${y} L98 ${y + 34}" stroke="#ff2a3d" stroke-width="5" opacity=".75" stroke-linecap="round"/>
<path d="M${L} ${y} L2 ${y + 34} M${R} ${y} L98 ${y + 34}" stroke="#ffe4e6" stroke-width="1.6" stroke-linecap="round"/>
<circle cx="${L}" cy="${y}" r="7.5" fill="#ff2a3d" ${OUT}/><circle cx="${R}" cy="${y}" r="7.5" fill="#ff2a3d" ${OUT}/>
<circle cx="${L}" cy="${y}" r="3" fill="#fff"/><circle cx="${R}" cy="${y}" r="3" fill="#fff"/>`;
    case 3: // Müde
      return `${white(L)}${white(R)}<path d="M${L - 9} ${y} A9 9 0 0 1 ${L + 9} ${y} Z M${R - 9} ${y} A9 9 0 0 1 ${R + 9} ${y} Z" fill="${shade(skin, -0.25)}" ${OUT}/>
<circle cx="${L + 1}" cy="${y + 4}" r="3" fill="${INK}"/><circle cx="${R + 1}" cy="${y + 4}" r="3" fill="${INK}"/>`;
    case 4: // Wütend
      return `${white(L)}${white(R)}<circle cx="${L + 2}" cy="${y + 2}" r="4" fill="${INK}"/><circle cx="${R - 2}" cy="${y + 2}" r="4" fill="${INK}"/>
<path d="M${L - 12} ${y - 14} L${L + 10} ${y - 6} M${R + 12} ${y - 14} L${R - 10} ${y - 6}" stroke="${INK}" stroke-width="5.5" stroke-linecap="round"/>`;
    case 5: // Visier
      return `<rect x="18" y="${y - 9}" width="64" height="17" rx="8.5" fill="${INK}"/>
<rect x="22" y="${y - 5}" width="56" height="9" rx="4.5" fill="#22d3ee"/>
<rect x="22" y="${y - 5}" width="56" height="9" rx="4.5" fill="#22d3ee" opacity=".5" transform="translate(0 0)"/>
<path d="M28 ${y - 1} H44" stroke="#ecfeff" stroke-width="2.4" stroke-linecap="round"/>`;
    case 6: // K.o.
      return `<path d="M${L - 7} ${y - 7} L${L + 7} ${y + 7} M${L + 7} ${y - 7} L${L - 7} ${y + 7} M${R - 7} ${y - 7} L${R + 7} ${y + 7} M${R + 7} ${y - 7} L${R - 7} ${y + 7}" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>`;
    case 7: { // Verliebt
      const heart = (x: number) => `<path d="M${x} ${y + 8} C${x - 14} ${y - 1} ${x - 9} ${y - 12} ${x} ${y - 5} C${x + 9} ${y - 12} ${x + 14} ${y - 1} ${x} ${y + 8} Z" fill="#ff3d7f" ${OUT}/>`;
      return heart(L) + heart(R);
    }
    case 8: // Zyklop
      return `<circle cx="50" cy="${y}" r="15" fill="#fff" ${OUT}/><circle cx="52" cy="${y + 1}" r="8" fill="#a3e635" stroke="${INK}" stroke-width="2"/><circle cx="53" cy="${y + 1}" r="4" fill="${INK}"/><circle cx="48" cy="${y - 5}" r="3" fill="#fff"/>`;
    case 9: { // Schwindlig
      const swirl = (x: number) => `<circle cx="${x}" cy="${y}" r="9" fill="#fff" ${OUT}/><path d="M${x} ${y} m-1 0 a1.5 1.5 0 1 1 3 0 a3 3 0 1 1 -6 0 a4.5 4.5 0 1 1 9 0" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`;
      return swirl(L) + swirl(R);
    }
    case 10: { // Pixelbrille («deal with it»)
      const px = (x: number, yy: number, w: number, h: number, c = INK) => `<rect x="${x}" y="${yy}" width="${w}" height="${h}" fill="${c}"/>`;
      return (
        px(18, y - 7, 64, 5) +
        px(22, y - 2, 20, 5) + px(58, y - 2, 20, 5) + px(26, y + 3, 12, 5) + px(62, y + 3, 12, 5) + px(44, y - 2, 12, 4) +
        px(26, y - 2, 4, 4, '#fff') + px(30, y + 3, 4, 4, '#fff') + px(62, y - 2, 4, 4, '#fff') + px(66, y + 3, 4, 4, '#fff')
      );
    }
    case 11: { // Sterne
      const star = (x: number) => {
        const pts: string[] = [];
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5;
          const r = i % 2 ? 4.5 : 11;
          pts.push(`${(x + Math.cos(a) * r).toFixed(1)},${(y + Math.sin(a) * r).toFixed(1)}`);
        }
        return `<polygon points="${pts.join(' ')}" fill="#facc15" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>`;
      };
      return star(L) + star(R);
    }
    default: // Normal, Blick leicht zur Seite
      return `${white(L)}${white(R)}<circle cx="${L + 3}" cy="${y + 1}" r="4.5" fill="${INK}"/><circle cx="${R + 3}" cy="${y + 1}" r="4.5" fill="${INK}"/>
<circle cx="${L + 4.5}" cy="${y - 0.5}" r="1.5" fill="#fff"/><circle cx="${R + 4.5}" cy="${y - 0.5}" r="1.5" fill="#fff"/>`;
  }
}

function drawMouth(mouth: number, body: number, skin: string): string {
  const y = mouthY(body);
  switch (mouth) {
    case 1: // Zunge
      return `<path d="M38 ${y - 2} Q50 ${y + 6} 62 ${y - 2}" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
<path d="M50 ${y + 2} Q50 ${y + 14} 57 ${y + 13} Q63 ${y + 12} 60 ${y}" fill="#fb7185" ${OUT}/><path d="M55 ${y + 3} V${y + 8}" stroke="#be123c" stroke-width="1.6" stroke-linecap="round"/>`;
    case 2: // Vampir
      return `<path d="M36 ${y - 2} Q50 ${y + 6} 64 ${y - 2}" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round"/>
<path d="M41 ${y + 0.5} L44 ${y + 9} L47 ${y + 2.5} Z M53 ${y + 2.5} L56 ${y + 9} L59 ${y + 0.5} Z" fill="#fff" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`;
    case 3: // Schmunzeln
      return `<path d="M40 ${y + 1} Q54 ${y + 6} 63 ${y - 5}" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/><path d="M61 ${y - 7} L65 ${y - 3}" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
    case 4: // Schock
      return `<ellipse cx="50" cy="${y + 1}" rx="6.5" ry="8" fill="#4c0519" ${OUT}/><ellipse cx="50" cy="${y + 5}" rx="3.5" ry="2.5" fill="#fb7185"/>`;
    case 5: // Monsterzähne
      return `<path d="M30 ${y - 5} Q50 ${y + 14} 70 ${y - 5} Z" fill="#4c0519" ${OUT}/>
<path d="M33 ${y - 4} L37 ${y + 3} L41 ${y - 3} L45 ${y + 5} L50 ${y - 2} L55 ${y + 5} L59 ${y - 3} L63 ${y + 3} L67 ${y - 4} Z" fill="#fff" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>`;
    case 6: // Ninja-Maske
      return `<path d="M17 ${y - 12} Q50 ${y - 18} 83 ${y - 12} L82 ${y + 6} Q50 ${y + 22} 18 ${y + 6} Z" fill="${INK}"/><path d="M24 ${y - 6} Q50 ${y - 10} 76 ${y - 6}" stroke="#334155" stroke-width="2" fill="none"/>`;
    case 7: // Schnauz
      return `<path d="M50 ${y - 3} C44 ${y - 8} 34 ${y - 6} 30 ${y + 2} C36 ${y - 1} 42 ${y + 2} 50 ${y} C58 ${y + 2} 64 ${y - 1} 70 ${y + 2} C66 ${y - 6} 56 ${y - 8} 50 ${y - 3} Z" fill="#3f2a14" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
<path d="M45 ${y + 5} Q50 ${y + 8} 55 ${y + 5}" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`;
    case 8: // Kaugummi-Blase
      return `<circle cx="55" cy="${y + 2}" r="11" fill="#f9a8d4" stroke="${INK}" stroke-width="2.6"/><ellipse cx="51" cy="${y - 2}" rx="3.5" ry="2.2" fill="#fff" opacity=".8"/>`;
    case 9: // Goldzähne
      return `<path d="M34 ${y - 4} Q50 ${y + 14} 66 ${y - 4} Z" fill="#4c0519" ${OUT}/>
<path d="M37 ${y - 3} H63 L61 ${y + 2} H39 Z" fill="#fbbf24" stroke="${INK}" stroke-width="1.4"/><path d="M44 ${y - 3} V${y + 2} M50 ${y - 3} V${y + 2} M56 ${y - 3} V${y + 2}" stroke="#92400e" stroke-width="1.2"/>
<circle cx="47" cy="${y - 1}" r="1" fill="#fff"/>`;
    default: // Grinsen mit Zähnen
      return `<path d="M33 ${y - 5} Q50 ${y + 16} 67 ${y - 5} Z" fill="#4c0519" ${OUT}/><path d="M36 ${y - 3.5} H64 Q63 ${y + 1} 61 ${y + 2} H39 Q37 ${y + 1} 36 ${y - 3.5} Z" fill="#fff"/>
<path d="M44 ${y + 6} Q50 ${y + 3} 56 ${y + 6} Q50 ${y + 9} 44 ${y + 6} Z" fill="#fb7185"/>`;
  }
}

function drawTop(top: number, body: number, skin: string): string {
  const t = body === 1 ? 28 : body === 7 ? 30 : body === 3 || body === 5 ? 15 : 19; // Scheitel
  switch (top) {
    case 1: // Cap verkehrt
      return `<path d="M20 ${t + 16} C20 ${t - 6} 80 ${t - 6} 80 ${t + 16} Z" fill="#ef4444" ${OUT}/><path d="M66 ${t + 12} Q88 ${t + 8} 94 ${t + 18} Q84 ${t + 22} 70 ${t + 18} Z" fill="#b91c1c" ${OUT}/>
<rect x="38" y="${t + 9}" width="16" height="6" rx="2" fill="#fef2f2" stroke="${INK}" stroke-width="2"/><circle cx="50" cy="${t - 1}" r="2.5" fill="#b91c1c" stroke="${INK}" stroke-width="2"/>`;
    case 2: // Headset mit Mikro
      return `<path d="M17 ${t + 34} C14 ${t - 10} 86 ${t - 10} 83 ${t + 34}" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>
<path d="M17 ${t + 34} C14 ${t - 10} 86 ${t - 10} 83 ${t + 34}" fill="none" stroke="#334155" stroke-width="4" stroke-linecap="round"/>
<rect x="8" y="${t + 24}" width="14" height="24" rx="6" fill="#22d3ee" ${OUT}/><rect x="78" y="${t + 24}" width="14" height="24" rx="6" fill="#22d3ee" ${OUT}/>
<path d="M14 ${t + 46} Q16 ${t + 62} 34 ${t + 60}" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/><circle cx="36" cy="${t + 60}" r="4" fill="#ef4444" stroke="${INK}" stroke-width="2.4"/>`;
    case 3: // Krone
      return `<path d="M28 ${t + 6} L24 ${t - 14} L37 ${t - 4} L50 ${t - 18} L63 ${t - 4} L76 ${t - 14} L72 ${t + 6} Z" fill="#fbbf24" ${OUT}/>
<circle cx="50" cy="${t - 2}" r="3.5" fill="#ef4444" stroke="${INK}" stroke-width="2"/><circle cx="36" cy="${t + 1}" r="2.5" fill="#22d3ee" stroke="${INK}" stroke-width="1.6"/><circle cx="64" cy="${t + 1}" r="2.5" fill="#22d3ee" stroke="${INK}" stroke-width="1.6"/>`;
    case 4: // Hörner
      return `<path d="M26 ${t + 10} C18 ${t} 16 ${t - 10} 22 ${t - 18} C24 ${t - 8} 30 ${t - 2} 36 ${t + 2} Z M74 ${t + 10} C82 ${t} 84 ${t - 10} 78 ${t - 18} C76 ${t - 8} 70 ${t - 2} 64 ${t + 2} Z" fill="#dc2626" ${OUT}/>`;
    case 5: // Irokese
      return `<path d="M40 ${t + 4} L34 ${t - 10} L44 ${t - 4} L46 ${t - 18} L52 ${t - 6} L58 ${t - 20} L60 ${t - 4} L68 ${t - 12} L62 ${t + 4} Z" fill="#e879f9" ${OUT}/>`;
    case 6: // Mütze
      return `<path d="M18 ${t + 12} C18 ${t - 18} 82 ${t - 18} 82 ${t + 12} Z" fill="#6366f1" ${OUT}/><rect x="15" y="${t + 4}" width="70" height="12" rx="6" fill="#818cf8" ${OUT}/>
<circle cx="50" cy="${t - 14}" r="7" fill="#f1f5f9" ${OUT}/><path d="M24 ${t + 10} H76" stroke="#4f46e5" stroke-width="2" stroke-dasharray="3 4"/>`;
    case 7: // Heiligenschein
      return `<ellipse cx="50" cy="${t - 8}" rx="24" ry="6.5" fill="none" stroke="#fde047" stroke-width="5"/><ellipse cx="50" cy="${t - 8}" rx="24" ry="6.5" fill="none" stroke="#fef9c3" stroke-width="1.6"/>`;
    case 8: // Propeller-Cap
      return `<path d="M24 ${t + 12} C24 ${t - 6} 76 ${t - 6} 76 ${t + 12} Z" fill="#facc15" ${OUT}/><path d="M24 ${t + 12} C30 ${t + 2} 40 ${t - 2} 50 ${t - 2} L50 ${t + 12} Z" fill="#ef4444" stroke="${INK}" stroke-width="2"/><path d="M50 ${t - 2} C60 ${t - 2} 70 ${t + 2} 76 ${t + 12} L50 ${t + 12} Z" fill="#3b82f6" stroke="${INK}" stroke-width="2"/>
<path d="M50 ${t - 3} V${t - 10}" stroke="${INK}" stroke-width="3"/><path d="M34 ${t - 12} Q50 ${t - 6} 66 ${t - 12} Q50 ${t - 16} 34 ${t - 12} Z" fill="#22c55e" stroke="${INK}" stroke-width="2.2"/>`;
    case 9: // Stirnband
      return `<path d="M16 ${t + 20} Q50 ${t + 10} 84 ${t + 20} L84 ${t + 28} Q50 ${t + 18} 16 ${t + 28} Z" fill="#ef4444" ${OUT}/><path d="M84 ${t + 22} L96 ${t + 16} L92 ${t + 26} L98 ${t + 34} L84 ${t + 28}" fill="#ef4444" ${OUT}/>`;
    case 10: // Katzenohren-Headset
      return `<path d="M18 ${t + 30} C14 ${t - 8} 86 ${t - 8} 82 ${t + 30}" fill="none" stroke="#f9a8d4" stroke-width="7" stroke-linecap="round"/>
<path d="M24 ${t + 8} L22 ${t - 14} L40 ${t} Z M76 ${t + 8} L78 ${t - 14} L60 ${t} Z" fill="#f9a8d4" ${OUT}/><path d="M26 ${t + 3} L25 ${t - 7} L34 ${t + 1} Z M74 ${t + 3} L75 ${t - 7} L66 ${t + 1} Z" fill="#a78bfa"/>
<rect x="9" y="${t + 24}" width="13" height="20" rx="6" fill="#f9a8d4" ${OUT}/><rect x="78" y="${t + 24}" width="13" height="20" rx="6" fill="#f9a8d4" ${OUT}/>`;
    case 11: // Zauberhut
      return `<path d="M20 ${t + 10} Q50 ${t + 2} 80 ${t + 10} Q52 ${t + 18} 20 ${t + 10} Z" fill="#4338ca" ${OUT}/><path d="M32 ${t + 8} L52 ${t - 30} L70 ${t + 8} Z" fill="#4f46e5" ${OUT}/>
<path d="M52 ${t - 30} Q66 ${t - 30} 70 ${t - 20}" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/><path d="M48 ${t - 12} l2 4 l4 1 l-3 3 l1 4 l-4 -2 l-4 2 l1 -4 l-3 -3 l4 -1 Z" fill="#fde047"/>`;
    default:
      return '';
  }
}

function drawExtraBack(extra: number, body: number, path: string): string {
  if (extra === 7) {
    // Feuer-Aura hinter dem Kopf
    return `<path d="M50 4 C58 14 64 10 66 2 C74 14 76 20 82 14 C86 26 94 30 96 26 C96 46 98 60 90 74 L10 74 C2 60 4 46 4 26 C6 30 14 26 18 14 C24 20 26 14 34 2 C36 10 42 14 50 4 Z" fill="#f97316" opacity=".9"/>
<path d="M50 16 C56 22 60 20 62 14 C68 24 72 26 76 24 C80 34 86 38 86 50 L14 50 C14 38 20 34 24 24 C28 26 32 24 38 14 C40 20 44 22 50 16 Z" fill="#fde047" opacity=".9"/>`;
  }
  if (extra === 9) {
    // Glitch: verschobene Kopien in Cyan und Magenta
    return `<path d="${path}" fill="#22d3ee" transform="translate(-5 1)" opacity=".85"/><path d="${path}" fill="#f0abfc" transform="translate(5 -1)" opacity=".85"/>`;
  }
  void body;
  return '';
}

function drawExtraFront(extra: number, body: number, skin: string): string {
  const y = eyeY(body);
  switch (extra) {
    case 1: // Rotbäckchen
      return `<ellipse cx="26" cy="${y + 15}" rx="7" ry="4" fill="#fb7185" opacity=".7"/><ellipse cx="74" cy="${y + 15}" rx="7" ry="4" fill="#fb7185" opacity=".7"/>`;
    case 2: // Narbe
      return `<path d="M66 ${y - 18} L58 ${y + 16}" stroke="${shade(skin, -0.45)}" stroke-width="3" stroke-linecap="round"/><path d="M58 ${y - 10} L66 ${y - 8} M57 ${y - 1} L65 ${y + 1} M56 ${y + 8} L63 ${y + 10}" stroke="${shade(skin, -0.45)}" stroke-width="2" stroke-linecap="round"/>`;
    case 3: // Pflaster
      return `<g transform="rotate(-28 28 ${y + 16})"><rect x="18" y="${y + 12}" width="20" height="8" rx="3" fill="#fcd9b6" stroke="${INK}" stroke-width="2"/><rect x="25" y="${y + 12}" width="6" height="8" fill="#f5c093"/></g>`;
    case 4: // Schweisstropfen
      return `<path d="M80 ${y - 22} C86 ${y - 12} 88 ${y - 6} 82 ${y - 4} C76 ${y - 4} 76 ${y - 12} 80 ${y - 22} Z" fill="#7dd3fc" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="81" cy="${y - 8}" r="1.3" fill="#fff"/>`;
    case 5: // Goldkette
      return `<path d="M26 88 Q50 104 74 88" fill="none" stroke="#fbbf24" stroke-width="5" stroke-dasharray="4 2"/><circle cx="50" cy="96" r="6" fill="#fbbf24" stroke="${INK}" stroke-width="2.2"/><text x="50" y="98.6" font-size="7" font-weight="900" text-anchor="middle" fill="${INK}" font-family="Arial,sans-serif">$</text>`;
    case 6: // Ohrring
      return `<circle cx="16" cy="${y + 14}" r="4.5" fill="none" stroke="#fbbf24" stroke-width="2.6"/><circle cx="16" cy="${y + 18.5}" r="1.6" fill="#22d3ee"/>`;
    case 8: { // Glitzer
      const sp = (x: number, yy: number, s: number) => `<path d="M${x} ${yy - s} Q${x} ${yy} ${x + s} ${yy} Q${x} ${yy} ${x} ${yy + s} Q${x} ${yy} ${x - s} ${yy} Q${x} ${yy} ${x} ${yy - s} Z" fill="#fef08a" stroke="${INK}" stroke-width="1.2"/>`;
      return sp(12, 22, 7) + sp(88, 30, 5) + sp(86, 86, 6) + sp(10, 76, 4.5);
    }
    case 9: // Glitch-Streifen
      return `<rect x="10" y="${y + 6}" width="34" height="3" fill="#f0abfc" opacity=".8"/><rect x="58" y="${y - 16}" width="32" height="2.5" fill="#22d3ee" opacity=".8"/>`;
    default:
      return '';
  }
}

/** SVG-Text für einen Avatar (Figur oder eigener Bau); `null`, wenn ungültig. */
export function avatarSvg(id: string | null | undefined): string | null {
  const l = lookOf(id);
  if (!l) return null;
  const skin = SKINS[l.skin] ?? SKINS[0];
  const path = bodyPath(l.body);
  const dark = shade(skin, -0.22);
  const light = shade(skin, 0.4);
  const body = `<g clip-path="url(#c)"><rect width="100" height="100" fill="${dark}"/><path d="${path}" fill="${skin}" transform="translate(-4 -5)"/></g>
<ellipse cx="34" cy="32" rx="11" ry="6" fill="${light}" opacity=".55" transform="rotate(-24 34 32)"/>
<path d="${path}" fill="none" ${OUT}/>`;
  const alienSpots = l.body === 3 ? `<circle cx="28" cy="70" r="3" fill="${dark}"/><circle cx="72" cy="68" r="2.2" fill="${dark}"/>` : '';
  const boltNose = l.body === 1 ? `<circle cx="22" cy="34" r="2" fill="${INK}"/><circle cx="78" cy="34" r="2" fill="${INK}"/><path d="M50 28 V12" stroke="${INK}" stroke-width="3.2"/><circle cx="50" cy="10" r="5" fill="#ef4444" stroke="${INK}" stroke-width="2.6"/>` : '';
  const skull = l.body === 5 ? `<path d="M46 62 L50 56 L54 62 Z" fill="${INK}"/><path d="M38 82 V88 M46 83 V90 M54 83 V90 M62 82 V88" stroke="${INK}" stroke-width="2.4"/>` : '';
  const catNose = l.body === 2 ? `<path d="M47 61 H53 L50 64 Z" fill="#fb7185" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M30 64 L14 62 M30 68 L14 70 M70 64 L86 62 M70 68 L86 70" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><clipPath id="c"><path d="${path}"/></clipPath></defs>${drawExtraBack(l.extra, l.body, path)}${boltNose}${body}${alienSpots}${skull}${catNose}${drawExtraFront(l.extra === 5 || l.extra === 8 ? -1 : l.extra, l.body, skin)}${drawMouth(l.mouth, l.body, skin)}${drawEyes(l.eyes, l.body, skin)}${drawTop(l.top, l.body, skin)}${l.extra === 5 || l.extra === 8 ? drawExtraFront(l.extra, l.body, skin) : ''}</svg>`;
}

const URLS = new Map<string, string>();
/** Avatar als data-URL für `<img>` und Canvas (zwischengespeichert). */
export function avatarUrl(id: string | null | undefined): string | null {
  if (!id) return null;
  let url = URLS.get(id);
  if (url === undefined) {
    const svg = avatarSvg(id);
    url = svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : '';
    URLS.set(id, url);
  }
  return url || null;
}

/** Gut unterscheidbare Spielerfarben auf dunklem Grund. */
export const PLAYER_COLORS = [
  '#ff5a5f', '#4ea8ff', '#3ddc97', '#ffb84d', '#c084fc', '#2dd4bf',
  '#f472b6', '#a3e635', '#fb923c', '#60a5fa', '#e879f9', '#facc15',
];

export function isPlayerColor(c: unknown): c is string {
  return typeof c === 'string' && PLAYER_COLORS.includes(c);
}
