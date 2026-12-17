/** Kleine Bausteine, die Kern und Spiele teilen. */
import { avatarGlyph } from '../packages/shared/src/avatars.ts';

export function Avatar({ name, color, avatar, size }: { name: string; color: string; avatar?: string | null; size?: 'sm' | 'lg' | 'xl' }) {
  const glyph = avatarGlyph(avatar);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <span className={`avatar${size ? ` avatar-${size}` : ''}${glyph ? ' avatar-glyph' : ''}`} style={{ ['--pc' as string]: color }} aria-hidden="true">
      {glyph ?? (initials || '?')}
    </span>
  );
}
