import { useMemo, useRef, useState, type FormEvent } from 'react';
import { GAMES } from '@games/index.ts';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@shared/protocol.ts';
import { createRoom, joinRoom, loadName, useStore } from './net.ts';
import { Logo, Panel } from './ui.tsx';
import { GameCover } from './Cover.tsx';

function initialCode(): string {
  const match = location.pathname.match(/^\/r\/([A-Za-z0-9]{5})/);
  return match ? match[1].toUpperCase() : '';
}

function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const cells = Array.from({ length: ROOM_CODE_LENGTH }, (_, i) => value[i] ?? '');
  const clean = (raw: string) =>
    raw
      .toUpperCase()
      .split('')
      .filter((c) => ROOM_CODE_ALPHABET.includes(c))
      .join('');

  const setAt = (index: number, raw: string) => {
    const chars = clean(raw);
    if (chars.length > 1) {
      // Einfügen eines ganzen Codes
      const next = (value.slice(0, index) + chars).slice(0, ROOM_CODE_LENGTH);
      onChange(next);
      refs.current[Math.min(next.length, ROOM_CODE_LENGTH - 1)]?.focus();
      return;
    }
    const arr = cells.slice();
    arr[index] = chars;
    onChange(arr.join('').slice(0, ROOM_CODE_LENGTH));
    if (chars && index < ROOM_CODE_LENGTH - 1) refs.current[index + 1]?.focus();
  };

  return (
    <div className="code-input" role="group" aria-label="Raumcode">
      {cells.map((c, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className={`code-cell${c ? ' filled' : ''}`}
          value={c}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          aria-label={`Zeichen ${i + 1}`}
          maxLength={ROOM_CODE_LENGTH}
          onChange={(e) => setAt(i, e.target.value.slice(-ROOM_CODE_LENGTH))}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !c && i > 0) {
              refs.current[i - 1]?.focus();
              const arr = cells.slice();
              arr[i - 1] = '';
              onChange(arr.join(''));
              e.preventDefault();
            }
            if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
            if (e.key === 'ArrowRight' && i < ROOM_CODE_LENGTH - 1) refs.current[i + 1]?.focus();
          }}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}

export function Home() {
  const { closed, connected } = useStore();
  const [tab, setTab] = useState<'join' | 'create'>(initialCode() ? 'join' : 'create');
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(loadName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const games = useMemo(() => GAMES.filter((g) => g.meta.enabled), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError('Wie sollen dich die anderen nennen?');
    if (tab === 'join' && code.length !== ROOM_CODE_LENGTH) return setError('Der Raumcode hat fünf Zeichen.');
    setBusy(true);
    const err = tab === 'join' ? await joinRoom(code, name.trim()) : await createRoom(name.trim());
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <main className="home">
      <div className="hero-veil" />
      <div className="tech-grid" />
      <div className="home-inner">
        <header className="topbar">
          <Logo />
          <nav style={{ display: 'flex', gap: '0.25rem' }}>
            <a className="btn btn-ghost btn-sm" href="https://swisshub.gg" target="_blank" rel="noreferrer">
              swisshub.gg
            </a>
            <a className="btn btn-secondary btn-sm" href="https://discord.gg/swisshub" target="_blank" rel="noreferrer">
              Discord
            </a>
          </nav>
        </header>

        <section className="hero">
          <div className="hero-title">
            <h1 className="display">
              <span>Game</span>
              <span className="outline">Night</span>
            </h1>
            <p className="hero-lead">
              Ein Raum für den ganzen Abend. Du teilst einen Code, alle treten bei – und der Host blättert durchs Magazin: <strong>Stadt-Land-Fluss</strong>,{' '}
              <strong>Werwölfeln</strong> und was als Nächstes kommt. Gratis, ohne Konto, direkt im Browser.
            </p>
          </div>

          <Panel className="entry" edge>
            <div className="entry-tabs" role="tablist" aria-label="Wie möchtest du starten?">
              <button type="button" role="tab" className="entry-tab" aria-selected={tab === 'create'} onClick={() => setTab('create')}>
                Raum erstellen
              </button>
              <button type="button" role="tab" className="entry-tab" aria-selected={tab === 'join'} onClick={() => setTab('join')}>
                Beitreten
              </button>
            </div>
            <form onSubmit={submit} noValidate>
              {tab === 'join' && (
                <div>
                  <span className="label">Raumcode</span>
                  <CodeInput value={code} onChange={setCode} />
                </div>
              )}
              <div>
                <label className="label" htmlFor="name">
                  Dein Name
                </label>
                <input
                  id="name"
                  className="input"
                  value={name}
                  maxLength={20}
                  autoComplete="nickname"
                  placeholder="z. B. Manu"
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              {(error || closed) && <p className="entry-error">{error ?? closed}</p>}
              <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !connected}>
                {!connected ? 'Verbinde …' : tab === 'join' ? 'Raum beitreten' : 'Raum erstellen'}
              </button>
              <p className="muted" style={{ fontSize: 12.5 }}>
                {tab === 'create' ? 'Du wirst Host: Du wählst die Spiele und startest sie.' : 'Den Code bekommst du vom Host, meist im Discord.'}
              </p>
            </form>
          </Panel>
        </section>

        <section aria-labelledby="mag-title">
          <div className="section-head">
            <h2 id="mag-title" className="heading-lg">
              Im Magazin
            </h2>
            <span className="meta">
              {games.length} Spiele, laufend mehr
            </span>
          </div>
          <div className="magazine">
            {games.map((g, i) => (
              <GameCover key={g.meta.id} meta={g.meta} issue={i + 1} />
            ))}
            <div className="cover cover-soon">
              <div>
                <p style={{ fontWeight: 700, color: 'var(--ink-muted)' }}>Nächste Ausgabe</p>
                <p className="muted" style={{ marginTop: '0.35rem' }}>
                  Wünsch dir ein Spiel im SwissHub-Discord.
                </p>
              </div>
            </div>
          </div>
        </section>

        <footer style={{ marginTop: '4rem', display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
          <p className="muted">«Zäme hocke, zäme zocke.»</p>
          <p className="meta">Keine Konten, keine Tracker. Räume verschwinden nach dem Abend.</p>
        </footer>
      </div>
    </main>
  );
}
