import { useState } from 'react';
import type { SettingField, Settings } from '@shared/game-sdk.ts';
import { Icon } from './ui.tsx';

interface Props {
  fields: SettingField[];
  values: Settings;
  editable: boolean;
  onChange: (patch: Settings) => void;
}

export function SettingsForm({ fields, values, editable, onChange }: Props) {
  const simple = fields.filter((f) => f.type !== 'tags');
  const tags = fields.filter((f) => f.type === 'tags');
  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      {tags.map((f) => (
        <TagsField key={f.key} field={f as Extract<SettingField, { type: 'tags' }>} value={(values[f.key] as string[]) ?? []} editable={editable} onChange={(v) => onChange({ [f.key]: v })} />
      ))}
      <div className="settings-grid">
        {simple.map((f) => {
          if (f.type === 'number') {
            const v = Number(values[f.key] ?? f.min);
            const step = f.step ?? 1;
            const set = (n: number) => onChange({ [f.key]: Math.min(f.max, Math.max(f.min, n)) });
            return (
              <div key={f.key}>
                <span className="label">{f.label}</span>
                <div className="stepper">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!editable || v <= f.min} onClick={() => set(v - step)} aria-label={`${f.label} verringern`}>
                    <Icon name="minus" size={14} />
                  </button>
                  <output aria-live="polite">
                    {f.unit === 's' && v >= 60 ? `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')} min` : `${v}${f.unit ? ` ${f.unit}` : ''}`}
                  </output>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!editable || v >= f.max} onClick={() => set(v + step)} aria-label={`${f.label} erhöhen`}>
                    <Icon name="plus" size={14} />
                  </button>
                </div>
              </div>
            );
          }
          if (f.type === 'toggle') {
            const on = values[f.key] === true;
            return (
              <div key={f.key} className="toggle">
                <span style={{ fontSize: 14, fontWeight: 600 }}>{f.label}</span>
                <button type="button" role="switch" className="switch" aria-checked={on} aria-label={f.label} disabled={!editable} onClick={() => onChange({ [f.key]: !on })} />
              </div>
            );
          }
          if (f.type === 'select') {
            return (
              <div key={f.key}>
                <label className="label" htmlFor={`s-${f.key}`}>
                  {f.label}
                </label>
                <select id={`s-${f.key}`} className="input" disabled={!editable} value={String(values[f.key] ?? '')} onChange={(e) => onChange({ [f.key]: e.target.value })}>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}

function TagsField({ field, value, editable, onChange }: { field: Extract<SettingField, { type: 'tags' }>; value: string[]; editable: boolean; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const custom = value.filter((v) => !field.suggestions.includes(v));
  const all = [...field.suggestions, ...custom];
  const full = value.length >= field.maxItems;
  const toggle = (t: string) => {
    if (value.includes(t)) {
      if (value.length > 1) onChange(value.filter((v) => v !== t));
    } else if (!full) onChange([...value, t]);
  };
  const add = () => {
    const t = draft.trim().slice(0, 28);
    if (!t || value.includes(t) || full) return;
    onChange([...value, t]);
    setDraft('');
  };
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'baseline' }}>
        <span className="label">{field.label}</span>
        <span className="meta">
          {value.length} von {field.maxItems}
        </span>
      </div>
      <div className="tags">
        {(editable ? all : value).map((t) => (
          <button key={t} type="button" className={`tag${value.includes(t) ? ' on' : ''}`} disabled={!editable || (!value.includes(t) && full)} onClick={() => toggle(t)} aria-pressed={value.includes(t)}>
            {t}
          </button>
        ))}
      </div>
      {editable && (
        <form
          style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', maxWidth: '24rem' }}
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input className="input" value={draft} maxLength={28} placeholder={field.key === 'categories' ? 'Eigene Kategorie' : 'Eigener Eintrag'} onChange={(e) => setDraft(e.target.value)} disabled={full} />
          <button type="submit" className="btn btn-secondary" disabled={!draft.trim() || full}>
            Hinzufügen
          </button>
        </form>
      )}
      {field.hint && editable && <p className="meta" style={{ marginTop: '0.5rem' }}>{field.hint}</p>}
    </div>
  );
}
