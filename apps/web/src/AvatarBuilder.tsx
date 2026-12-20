import { useMemo, useState } from 'react';
import { AVATAR_PARTS, AVATARS, PART_ORDER, avatarUrl, encodeLook, lookOf, randomLook, type AvatarPart, type Look } from '@shared/avatars.ts';
import { post, refreshAccount } from './account.ts';
import { saveAvatar } from './net.ts';

const PART_LABEL: Record<AvatarPart, string> = {
  body: 'Kopf',
  skin: 'Farbe',
  eyes: 'Augen',
  mouth: 'Mund',
  top: 'Auf dem Kopf',
  extra: 'Extra',
};

/** Eigenen Avatar zusammenklicken und im Konto speichern. */
export function AvatarBuilder({ initial, onSaved }: { initial: string | null; onSaved?: (code: string) => void }) {
  const [look, setLook] = useState<Look>(() => lookOf(initial) ?? { ...AVATARS[0].look });
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const code = encodeLook(look);
  const dirty = code !== initial;

  const set = (part: AvatarPart, i: number) => {
    setLook((l) => ({ ...l, [part]: i }));
    setState('idle');
  };
  const save = async () => {
    setState('saving');
    const res = await post('/api/me/avatar', { avatar: code });
    if (!res.ok) return setState('error');
    saveAvatar(code);
    setState('saved');
    onSaved?.(code);
    refreshAccount();
  };

  return (
    <div className="builder">
      <div className="builder-stage">
        <div className="builder-preview">
          <img src={avatarUrl(code) ?? ''} alt="Dein Avatar" />
        </div>
        <div className="builder-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setLook(randomLook());
              setState('idle');
            }}
          >
            🎲 Zufall
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={state === 'saving' || (!dirty && state !== 'error')} onClick={save}>
            {state === 'saving' ? 'Speichere …' : state === 'saved' && !dirty ? 'Gespeichert' : 'Speichern'}
          </button>
        </div>
        {state === 'error' && <p className="meta" style={{ color: 'var(--danger-text)' }}>Speichern hat nicht geklappt.</p>}
        {state === 'saved' && <p className="meta">Wird ab jetzt in deinen Spielen verwendet.</p>}
      </div>
      <div className="builder-parts">
        {PART_ORDER.map((part) => (
          <PartRow key={part} part={part} look={look} onPick={(i) => set(part, i)} />
        ))}
      </div>
    </div>
  );
}

function PartRow({ part, look, onPick }: { part: AvatarPart; look: Look; onPick: (i: number) => void }) {
  // Jede Option als Mini-Vorschau mit dem aktuellen Rest des Avatars
  const options = useMemo(() => AVATAR_PARTS[part].map((label, i) => ({ label, url: avatarUrl(encodeLook({ ...look, [part]: i })) })), [part, look]);
  return (
    <div className="builder-part">
      <span className="meta">
        {PART_LABEL[part]} · <strong>{AVATAR_PARTS[part][look[part]]}</strong>
      </span>
      <div className="builder-options" role="radiogroup" aria-label={PART_LABEL[part]}>
        {options.map((o, i) => (
          <button key={i} type="button" role="radio" aria-checked={look[part] === i} title={o.label} aria-label={o.label} className={`builder-opt${look[part] === i ? ' on' : ''}`} onClick={() => onPick(i)}>
            <img src={o.url ?? ''} alt="" />
          </button>
        ))}
      </div>
    </div>
  );
}
