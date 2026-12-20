import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { GAMES } from '@games/index.ts';
import { PLAYER_COLORS } from '@shared/avatars.ts';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, type PeekResponse } from '@shared/protocol.ts';
import { createRoom, joinRoom, loadAvatar, loadColor, loadLastRoom, loadName, peekLastRoom, playNow, rejoin, saveAvatar, saveColor, saveLastRoom, useStore, type LastRoom } from './net.ts';
import { Avatar, Icon, Logo, Panel } from './ui.tsx';
import { GameCover } from './Cover.tsx';
import { AvatarPicker } from './AvatarPicker.tsx';
import { loginUrl, useAccount, type AccountUser } from './account.ts';

/** Oben rechts: anmelden oder das eigene Konto. */
export function AccountNav() {
  const { enabled, user } = useAccount();
  if (user) {
    return (
      <>
        {user.admin && (
          <a className="btn btn-ghost btn-sm" href="/admin">
            Admin
          </a>
        )}
        <a className="btn btn-secondary btn-sm account-chip" href="/profil" title="Deine Statistik">
          <DiscordAvatar user={user} />
          <span className="account-name">{user.name}</span>
        </a>
      </>
    );
  }
  if (!enabled) return null;
  return (
    <a className="btn btn-discord btn-sm" href={loginUrl()}>
      <DiscordMark /> Anmelden
    </a>
  );
}

export function DiscordAvatar({ user, size = 22 }: { user: AccountUser; size?: number }) {
  return user.avatar ? (
    <img className="discord-avatar" src={user.avatar} alt="" width={size} height={size} referrerPolicy="no-referrer" />
  ) : (
    <span className="discord-avatar fallback" style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }}>
      {user.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function DiscordMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M19.6 5.3A16.6 16.6 0 0015.5 4l-.5 1a15.4 15.4 0 00-6 0l-.5-1a16.6 16.6 0 00-4.1 1.3C1.8 9.2 1.1 13 1.4 16.8a16.7 16.7 0 005 2.5l1.1-1.7a10.8 10.8 0 01-1.7-.8l.4-.3a11.9 11.9 0 0011.6 0l.4.3c-.5.3-1.1.6-1.7.8l1.1 1.7a16.6 16.6 0 005-2.5c.4-4.4-.7-8.2-3-11.5zM8.5 14.5c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2zm7 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2z"
      />
    </svg>
  );
}

/** Schlichte Anmeldefläche unter dem Startformular. */
function LoginBox() {
  const { enabled, user, loaded } = useAccount();
  if (!loaded || (!enabled && !user)) return null;
  if (user) {
    return (
      <div className="login-box on">
        <DiscordAvatar user={user} size={28} />
        <p>
          Angemeldet als <strong>{user.name}</strong> – deine Siege und Rekorde werden gespeichert.{' '}
          <a href="/profil">Statistik ansehen</a>
        </p>
      </div>
    );
  }
  return (
    <div className="login-box">
      <p>
        <strong>Freiwillig:</strong> Mit Discord anmelden und Siege, Rekorde und gespielte Runden sammeln. Ohne Anmeldung wird nichts gespeichert.
      </p>
      <a className="btn btn-discord btn-sm" href={loginUrl()}>
        <DiscordMark /> Mit Discord anmelden
      </a>
    </div>
  );
}

/** «Du warst in einer laufenden Runde – wieder beitreten» */
function RejoinBanner() {
  const [last, setLast] = useState<LastRoom | null>(loadLastRoom);
  const [info, setInfo] = useState<PeekResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!last) return;
    let alive = true;
    peekLastRoom(last).then((res) => {
      if (!alive) return;
      if (res) setInfo(res);
      else setLast(null);
    });
    return () => {
      alive = false;
    };
  }, [last]);
  if (!last || !info) return null;
  const running = info.inRunningGame && info.gameName;
  return (
    <div className="rejoin" role="status">
      <span className="rejoin-icon">
        <Icon name="rejoin" size={20} />
      </span>
      <div className="rejoin-text">
        {running ? <span className="live">Läuft gerade</span> : <span className="meta">Raum {last.code}</span>}
        <strong>
          {running ? `Du warst in einer laufenden Runde ${info.gameName} – wieder beitreten?` : `Du warst im Raum ${last.code}${info.gameName ? ` (gerade: ${info.gameName})` : ''} – wieder beitreten?`}
        </strong>
        <span className="muted" style={{ fontSize: 13 }}>
          {error ?? `Als ${info.name}, mit deinen Abendpunkten. ${info.players} ${info.players === 1 ? 'Person ist' : 'Personen sind'} im Raum.`}
        </span>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            saveLastRoom(null);
            setLast(null);
          }}
        >
          Nein danke
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const err = await rejoin(last);
            setBusy(false);
            if (err) setError(err);
          }}
        >
          Wieder beitreten
        </button>
      </div>
    </div>
  );
}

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
  const [avatar, setAvatar] = useState(loadAvatar);
  const [color, setColor] = useState(() => loadColor() ?? PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)]);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { info, user } = useAccount();
  // Welche Spiele eingeschaltet sind, entscheidet der Adminbereich auf dem Server.
  const games = useMemo(() => (info ? GAMES.filter((g) => info.enabled.includes(g.meta.id)) : GAMES.filter((g) => g.meta.enabled)), [info]);
  useEffect(() => {
    if (user && !name) setName(user.name.slice(0, 20));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  const loginNote = useMemo(() => {
    const q = new URLSearchParams(location.search).get('login');
    return q === 'fehler' ? 'Die Anmeldung mit Discord hat nicht geklappt. Versuch es nochmals.' : q === 'abgebrochen' ? 'Anmeldung abgebrochen.' : null;
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError('Wie sollen dich die anderen nennen?');
    if (tab === 'join' && code.length !== ROOM_CODE_LENGTH) return setError('Der Raumcode hat fünf Zeichen.');
    setBusy(true);
    const err = tab === 'join' ? await joinRoom(code, name.trim(), avatar, color) : await createRoom(name.trim(), avatar, color);
    setBusy(false);
    if (err) setError(err);
  };

  const play = async (gameId: string) => {
    setError(null);
    setBusy(true);
    const err = await playNow(gameId, name.trim() || 'Gast', avatar, color);
    setBusy(false);
    if (err) {
      setError(err);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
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
            <a className="btn btn-ghost btn-sm" href="https://discord.gg/swisshub" target="_blank" rel="noreferrer">
              Discord
            </a>
            <AccountNav />
          </nav>
        </header>

        {info?.announcement && (
          <div className="announcement" role="status">
            <span aria-hidden="true">📣</span> {info.announcement}
          </div>
        )}
        {info?.maintenance && <div className="announcement warn">Wartung: Gerade können keine neuen Räume erstellt werden. Bestehende Räume laufen weiter.</div>}
        {loginNote && <div className="announcement warn">{loginNote}</div>}

        <RejoinBanner />

        <section className="hero">
          <div className="hero-title">
            <h1 className="display">
              <span>SwissHub</span>
              <span className="outline" data-text="Games">Games</span>
            </h1>
            <p className="hero-lead">
              Kurz eine Runde <strong>Schlängle</strong> oder <strong>Fondue.io</strong> allein – oder ein ganzer Community-Abend: Code teilen, alle treten bei, und der Host blättert durchs Magazin
              mit <strong>Spion</strong>, <strong>Chribble</strong>, <strong>Werwölfeln</strong> und mehr. Gratis, direkt im Browser, Konto freiwillig.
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
                  Dein Name und Avatar
                </label>
                <div className="name-row">
                  <button type="button" className="avatar-btn" onClick={() => setPicking((v) => !v)} aria-expanded={picking} aria-label="Avatar wählen" title="Avatar wählen">
                    <Avatar name={name || '?'} color={color} avatar={avatar} size="lg" />
                    <span className="edit">
                      <Icon name="palette" size={12} />
                    </span>
                  </button>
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
              </div>
              {picking && (
                <AvatarPicker
                  name={name}
                  avatar={avatar}
                  color={color}
                  onAvatar={(id) => {
                    setAvatar(id);
                    saveAvatar(id);
                  }}
                  onColor={(c) => {
                    setColor(c);
                    saveColor(c);
                  }}
                />
              )}
              {(error || closed) && <p className="entry-error">{error ?? closed}</p>}
              <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !connected}>
                {!connected ? 'Verbinde …' : tab === 'join' ? 'Raum beitreten' : 'Raum erstellen'}
              </button>
              <p className="muted" style={{ fontSize: 12.5 }}>
                {tab === 'create' ? 'Du wirst Host: Du wählst die Spiele und startest sie.' : 'Den Code bekommst du vom Host, meist im Discord.'}
              </p>
            </form>
            <LoginBox />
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
              <GameCover
                key={g.meta.id}
                meta={g.meta}
                issue={i + 1}
                onPlay={g.meta.minPlayers <= 1 ? () => play(g.meta.id) : undefined}
                busy={busy || !connected}
              />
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
          <p className="meta">Konto freiwillig, keine Tracker. Räume verschwinden nach dem Abend.</p>
        </footer>
      </div>
    </main>
  );
}
