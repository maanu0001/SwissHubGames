import { AVATARS, PLAYER_COLORS, avatarLabel, avatarUrl, isCustomAvatar } from '@shared/avatars.ts';
import { Avatar } from './ui.tsx';
import { useAccount } from './account.ts';

/** Raster mit allen Figuren und Farben – plus dein eigener Avatar, wenn du angemeldet bist. */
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
  const { user, stats } = useAccount();
  const own = stats?.look && isCustomAvatar(stats.look) ? stats.look : null;
  const choices: { id: string; label: string }[] = [...(own ? [{ id: own, label: 'Dein Avatar' }] : []), ...AVATARS];
  return (
    <div className="avatar-picker">
      <div className="avatar-preview">
        <Avatar name={name || '?'} color={color} avatar={avatar} size="xl" />
        <div>
          <p style={{ fontWeight: 700 }}>{name || 'Dein Name'}</p>
          <p className="meta">{avatar === own ? 'Dein Avatar' : avatarLabel(avatar)}</p>
          {user ? (
            <a className="meta avatar-build-link" href="/profil#avatar">
              {own ? 'Eigenen Avatar bearbeiten' : 'Eigenen Avatar bauen'}
            </a>
          ) : (
            <p className="meta">Mit Discord angemeldet baust du dir einen eigenen Avatar.</p>
          )}
        </div>
      </div>
      <div className="avatar-grid" role="radiogroup" aria-label="Avatar">
        {choices.map((a) => (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={a.id === avatar}
            aria-label={a.label}
            title={a.label}
            className={`avatar-choice${a.id === avatar ? ' on' : ''}${a.id === own ? ' own' : ''}`}
            style={{ ['--pc' as string]: color }}
            onClick={() => onAvatar(a.id)}
          >
            <img src={avatarUrl(a.id) ?? ''} alt="" draggable={false} />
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
