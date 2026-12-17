import { AVATARS, PLAYER_COLORS } from '@shared/avatars.ts';
import { Avatar } from './ui.tsx';

/** Raster mit allen Avataren und Farben. */
export function AvatarPicker({
  avatar,
  color,
  name,
  onAvatar,
  onColor,
  takenColors = [],
}: {
  avatar: string;
  color: string;
  name: string;
  onAvatar: (id: string) => void;
  onColor: (c: string) => void;
  takenColors?: string[];
}) {
  return (
    <div className="avatar-picker">
      <div className="avatar-preview">
        <Avatar name={name || '?'} color={color} avatar={avatar} size="xl" />
        <div>
          <p style={{ fontWeight: 700 }}>{name || 'Dein Name'}</p>
          <p className="meta">{AVATARS.find((a) => a.id === avatar)?.label}</p>
        </div>
      </div>
      <div className="avatar-grid" role="radiogroup" aria-label="Avatar">
        {AVATARS.map((a) => (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={a.id === avatar}
            aria-label={a.label}
            title={a.label}
            className={`avatar-choice${a.id === avatar ? ' on' : ''}`}
            style={{ ['--pc' as string]: color }}
            onClick={() => onAvatar(a.id)}
          >
            {a.glyph}
          </button>
        ))}
      </div>
      <div className="color-row" role="radiogroup" aria-label="Farbe">
        {PLAYER_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={c === color}
            aria-label={`Farbe ${c}`}
            className={`color-choice${c === color ? ' on' : ''}${takenColors.includes(c) && c !== color ? ' taken' : ''}`}
            style={{ background: c }}
            onClick={() => onColor(c)}
          />
        ))}
      </div>
    </div>
  );
}
