import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { PlayerView, RoomView } from '@shared/protocol.ts';
import { GAME_CLIENTS } from '@games/client.ts';
import { command, leaveRoom, notify, sendAction, sendChat, useStore } from './net.ts';
import { Avatar, Icon, Logo, Panel, Timer, useWakeLock } from './ui.tsx';
import { GameCover } from './Cover.tsx';
import { SettingsForm } from './Settings.tsx';

type Tab = 'game' | 'people' | 'chat';

export function Room({ room }: { room: RoomView }) {
  const [tab, setTab] = useState<Tab>('game');
  const me = room.players.find((p) => p.id === room.me.id)!;
  useWakeLock(room.phase === 'playing');

  // Ungelesene Chatnachrichten für die mobile Navigation
  const lastSeen = useRef(room.chat.messages.length);
  const unread = tab === 'chat' ? 0 : Math.max(0, room.chat.messages.filter((m) => m.playerId).length - lastSeen.current);
  useEffect(() => {
    if (tab === 'chat') lastSeen.current = room.chat.messages.filter((m) => m.playerId).length;
  }, [tab, room.chat.messages]);

  return (
    <div className="room" data-tab={tab}>
      <RoomBar room={room} />
      <div className="room-main">
        <div className="stage">
          {room.phase === 'lobby' && <Lobby room={room} />}
          {room.phase === 'playing' && <GameFrame room={room} me={me} />}
          {room.phase === 'results' && (
            <>
              <Results room={room} />
              <GameFrame room={room} me={me} finished />
            </>
          )}
        </div>
        <aside className="rail">
          <Players room={room} />
          {room.history.length > 0 && <Scoreboard room={room} />}
          <Chat room={room} />
        </aside>
      </div>
      <nav className="tabbar" role="tablist" aria-label="Bereiche">
        <button type="button" role="tab" aria-selected={tab === 'game'} onClick={() => setTab('game')}>
          <Icon name="grid" /> {room.phase === 'lobby' ? 'Magazin' : 'Spiel'}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'people'} onClick={() => setTab('people')}>
          <Icon name="users" /> Spieler
        </button>
        <button type="button" role="tab" aria-selected={tab === 'chat'} onClick={() => setTab('chat')}>
          <Icon name="chat" /> Chat
          {unread > 0 && <span className="badge-dot" aria-label={`${unread} neue Nachrichten`} />}
        </button>
      </nav>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Kopfzeile                                                           */
/* ------------------------------------------------------------------ */

function inviteLink(code: string) {
  return `${location.origin}/r/${code}`;
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify(done);
  } catch {
    notify('Kopieren ging nicht – markier den Code von Hand.', 'warn');
  }
}

function RoomBar({ room }: { room: RoomView }) {
  const { connected } = useStore();
  const game = room.catalog.find((c) => c.meta.id === (room.game?.id ?? room.selectedGameId));
  return (
    <header className="room-bar">
      <Logo />
      <div className="spacer" />
      {!connected && (
        <span className="conn">
          <span className="dot" style={{ background: 'var(--warning-text)' }} /> Verbindung wird wiederhergestellt …
        </span>
      )}
      {room.phase !== 'lobby' && game && <span className="badge hide-sm">{game.meta.name}</span>}
      <span className="code-chip">
        <span className="meta hide-sm">Raum</span>
        <strong>{room.code}</strong>
        <button type="button" className="icon-btn" onClick={() => copy(inviteLink(room.code), 'Einladungslink kopiert.')} aria-label="Einladungslink kopieren" title="Einladungslink kopieren">
          <Icon name="link" size={16} />
        </button>
      </span>
      <button
        type="button"
        className="icon-btn"
        aria-label="Raum verlassen"
        title="Raum verlassen"
        onClick={() => {
          if (confirmLeave()) leaveRoom();
        }}
      >
        <Icon name="logout" />
      </button>
    </header>
  );
}

function confirmLeave() {
  // Bewusst ohne Browser-Dialog-Abhängigkeit in Spielen: nur ein Klick zur Sicherheit.
  return window.confirm('Raum wirklich verlassen? Deine Punkte bleiben im Raum zurück.');
}

/* ------------------------------------------------------------------ */
/* Lobby                                                               */
/* ------------------------------------------------------------------ */

function Lobby({ room }: { room: RoomView }) {
  const isHost = room.me.isHost;
  const connected = room.players.filter((p) => p.connected).length;
  const selected = room.catalog.find((c) => c.meta.id === room.selectedGameId);
  const client = selected ? GAME_CLIENTS[selected.meta.id] : undefined;
  const host = room.players.find((p) => p.isHost);

  let blocker: string | null = null;
  if (selected && connected < selected.meta.minPlayers) blocker = `Noch ${selected.meta.minPlayers - connected} Person${selected.meta.minPlayers - connected === 1 ? '' : 'en'} mehr, dann geht's los.`;
  if (selected && connected > selected.meta.maxPlayers) blocker = `Höchstens ${selected.meta.maxPlayers} Spieler.`;

  return (
    <>
      <Panel className="lobby-head" edge>
        <div className="tech-grid" />
        <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', gap: '1.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div>
            <p className="meta-brand">{room.history.length === 0 ? 'Der Abend beginnt' : `${room.history.length} ${room.history.length === 1 ? 'Spiel' : 'Spiele'} gespielt`}</p>
            <h1 className="lobby-code" aria-label={`Raumcode ${room.code.split('').join(' ')}`}>
              {room.code.split('').map((c, i) => (
                <span key={i}>{c}</span>
              ))}
            </h1>
            <p className="muted" style={{ marginTop: '0.75rem', maxWidth: '40ch' }}>
              Teile den Code oder den Link im Discord. Wer beitritt, landet direkt hier.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" onClick={() => copy(inviteLink(room.code), 'Einladungslink kopiert.')}>
              <Icon name="link" size={16} /> Link kopieren
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => copy(room.code, 'Code kopiert.')}>
              <Icon name="copy" size={16} /> Code
            </button>
          </div>
        </div>
      </Panel>

      <section aria-labelledby="pick-title">
        <div className="section-head">
          <h2 id="pick-title" className="heading-lg">
            {isHost ? 'Was spielen wir?' : 'Das Magazin'}
          </h2>
          <span className="meta">{isHost ? 'Du bist Host und wählst aus' : `${host?.name ?? 'Der Host'} wählt aus`}</span>
        </div>
        <div className="magazine">
          {room.catalog.map((c, i) => (
            <GameCover
              key={c.meta.id}
              meta={c.meta}
              issue={i + 1}
              selected={c.meta.id === room.selectedGameId}
              playable={connected >= c.meta.minPlayers && connected <= c.meta.maxPlayers}
              onSelect={isHost ? () => command('lobby:select', { gameId: c.meta.id }) : undefined}
            />
          ))}
        </div>
      </section>

      {selected && (
        <Panel className="settings" edge>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'baseline' }}>
            <h2 className="heading-md" style={{ fontWeight: 800 }}>
              {selected.meta.name}
            </h2>
            <span className="meta">{isHost ? 'Einstellungen' : 'Einstellungen des Hosts'}</span>
          </div>
          <div style={{ display: 'grid', gap: '1.5rem', gridTemplateColumns: 'repeat(auto-fit, minmax(17rem, 1fr))' }}>
            <div>
              <p className="muted" style={{ marginBottom: '0.75rem' }}>
                {selected.meta.description}
              </p>
              {client && (
                <ol className="howto">
                  {client.howTo.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ol>
              )}
            </div>
            <SettingsForm
              fields={selected.settingsFields}
              values={room.settings}
              editable={isHost}
              onChange={(patch) => command('lobby:settings', { settings: patch })}
            />
          </div>
          <div className="hairline" />
          <div className="startbar" style={{ padding: 0 }}>
            <p className="muted">{blocker ?? `${connected} Spieler bereit.`}</p>
            {isHost ? (
              <button type="button" className="btn btn-primary btn-lg" disabled={Boolean(blocker)} onClick={() => command('lobby:start')}>
                <Icon name="play" size={16} /> {selected.meta.name} starten
              </button>
            ) : (
              <span className="badge">
                <span className="dot dot-on" /> Warte auf {host?.name ?? 'den Host'}
              </span>
            )}
          </div>
        </Panel>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Spiel                                                               */
/* ------------------------------------------------------------------ */

function GameFrame({ room, me, finished }: { room: RoomView; me: PlayerView; finished?: boolean }) {
  if (!room.game) return null;
  const client = GAME_CLIENTS[room.game.id];
  const meta = room.catalog.find((c) => c.meta.id === room.game!.id)?.meta;
  const view = room.game.view as { deadline?: number | null } | null;
  if (!client || !view) return <Panel className="panel-pad">Dieses Spiel kann hier nicht angezeigt werden.</Panel>;
  const View = client.View;
  return (
    <Panel edge className="game-panel" style={{ ['--accent' as string]: meta?.accent }}>
      <div className="game-head">
        <div className="title">
          <p className="meta">{finished ? 'Rückblick' : me.spectator ? 'Du schaust zu – nächstes Spiel bist du dabei' : 'Läuft'}</p>
          <h1>{meta?.name}</h1>
        </div>
        {!finished && <Timer deadline={view.deadline ?? null} />}
        {room.me.isHost && !finished && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              if (window.confirm('Spiel abbrechen und zurück ins Magazin?')) command('host:abort');
            }}
          >
            Abbrechen
          </button>
        )}
      </div>
      <div className="hairline" />
      <div className="game-body">
        <View view={room.game.view} room={room} me={me} send={finished ? () => {} : sendAction} />
      </div>
    </Panel>
  );
}

function Results({ room }: { room: RoomView }) {
  const result = room.lastResult;
  if (!result) return null;
  const top = result.rows.slice(0, 3);
  const order = [top[1], top[0], top[2]];
  const heights = ['5.5rem', '8rem', '4rem'];
  return (
    <Panel edge className="panel-pad results">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'baseline' }}>
        <div>
          <p className="meta-brand">{result.gameName} ist vorbei</p>
          <h1 className="heading-lg" style={{ marginTop: '0.35rem' }}>
            {top[0] ? `${top[0].name} gewinnt` : 'Unentschieden'}
          </h1>
        </div>
        {room.me.isHost ? (
          <button type="button" className="btn btn-primary" onClick={() => command('host:lobby')}>
            Zurück ins Magazin <Icon name="arrow" size={16} />
          </button>
        ) : (
          <span className="muted">Der Host wählt gleich das nächste Spiel.</span>
        )}
      </div>
      <div className="podium" aria-label="Podest">
        {order.map((row, i) =>
          row ? (
            <div key={row.playerId} className={`podium-step${i === 1 ? ' first' : ''}`}>
              <Avatar name={row.name} color={row.color} size="lg" />
              <span className="pname">{row.name}</span>
              <div className="block" style={{ height: heights[i] }}>
                {row.rank}
              </div>
            </div>
          ) : (
            <div key={i} />
          ),
        )}
      </div>
      <table className="result-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Spieler</th>
            <th className="num">Im Spiel</th>
            <th className="num">Abendpunkte</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((r) => (
            <tr key={r.playerId}>
              <td className="subtle numeric">{r.rank}</td>
              <td>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem' }}>
                  <Avatar name={r.name} color={r.color} size="sm" /> {r.name}
                </span>
              </td>
              <td className="num subtle">{r.raw}</td>
              <td className="num">
                <strong>+{r.points}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Seitenleiste                                                        */
/* ------------------------------------------------------------------ */

function Players({ room }: { room: RoomView }) {
  const [menu, setMenu] = useState<string | null>(null);
  const online = room.players.filter((p) => p.connected).length;
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  return (
    <Panel as="section" aria-labelledby="players-title">
      <div className="rail-head">
        <h2 id="players-title">Spieler</h2>
        <span className="meta">
          {online} online
        </span>
      </div>
      <ul className="player-list">
        {room.players.map((p) => (
          <li key={p.id} className={`player-row${p.connected ? '' : ' offline'}`}>
            <Avatar name={p.name} color={p.color} />
            <span className="name">
              {p.name}
              {p.id === room.me.id ? ' (du)' : ''}
              <small>{!p.connected ? 'Verbindung weg' : p.spectator ? 'Schaut zu' : p.isHost ? 'Host' : 'Dabei'}</small>
            </span>
            {p.isHost && (
              <span title="Host" style={{ color: 'var(--warning-text)' }}>
                <Icon name="crown" size={16} />
              </span>
            )}
            <span className={`dot${p.connected ? ' dot-on' : ''}`} aria-label={p.connected ? 'online' : 'offline'} />
            {room.me.isHost && p.id !== room.me.id && (
              <button
                type="button"
                className="icon-btn"
                aria-label={`Optionen für ${p.name}`}
                aria-expanded={menu === p.id}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenu(menu === p.id ? null : p.id);
                }}
              >
                <Icon name="more" />
              </button>
            )}
            {menu === p.id && (
              <div className="player-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                <button type="button" role="menuitem" onClick={() => (command('host:transfer', { playerId: p.id }), setMenu(null))}>
                  Zum Host machen
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="danger"
                  onClick={() => {
                    if (window.confirm(`${p.name} aus dem Raum entfernen?`)) command('host:kick', { playerId: p.id });
                    setMenu(null);
                  }}
                >
                  Aus dem Raum entfernen
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Scoreboard({ room }: { room: RoomView }) {
  const ranked = useMemo(() => [...room.players].sort((a, b) => b.score - a.score), [room.players]);
  const max = Math.max(1, ...ranked.map((p) => p.score));
  return (
    <Panel as="section" aria-labelledby="score-title">
      <div className="rail-head">
        <h2 id="score-title">Abend-Scoreboard</h2>
        {room.me.isHost && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              if (window.confirm('Alle Abendpunkte auf null setzen?')) command('host:resetScores');
            }}
          >
            Zurücksetzen
          </button>
        )}
      </div>
      <div className="scores">
        {ranked.map((p, i) => (
          <div key={p.id} className="score-row">
            <span className="rank">{i + 1}</span>
            <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
            <strong className="numeric">{p.score}</strong>
            <span className="bar">
              <i style={{ width: `${(p.score / max) * 100}%`, background: p.color }} />
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Chat({ room }: { room: RoomView }) {
  const [text, setText] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const { messages, canWrite, hint } = room.chat;

  useEffect(() => {
    const el = log.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    setText('');
    const err = await sendChat(value);
    if (err) {
      notify(err, 'warn');
      setText(value);
    }
  };

  return (
    <Panel as="section" className="chat" aria-labelledby="chat-title">
      <div className="rail-head">
        <h2 id="chat-title">Chat</h2>
      </div>
      <div
        className="chat-log"
        ref={log}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        aria-live="polite"
      >
        {messages.length === 0 && <p className="muted">Noch ruhig hier. Sag Hallo!</p>}
        {messages.map((m) =>
          m.playerId ? (
            <p key={m.id} className="chat-msg">
              {m.channel !== 'all' && <span className={`channel channel-${m.channel}`}>{m.channel === 'wolves' ? 'Rudel' : m.channel === 'dead' ? 'Geister' : m.channel}</span>}
              <b style={{ color: m.color }}>{m.name}</b>
              {m.text}
            </p>
          ) : (
            <p key={m.id} className="chat-msg system">
              {m.text}
            </p>
          ),
        )}
      </div>
      {hint && <p className="chat-hint">{hint}</p>}
      <form className="chat-form" onSubmit={submit}>
        <input
          className="input"
          value={text}
          maxLength={240}
          placeholder={canWrite ? 'Nachricht schreiben' : 'Gerade still'}
          disabled={!canWrite}
          onChange={(e) => setText(e.target.value)}
          aria-label="Nachricht"
        />
        <button type="submit" className="btn btn-secondary" disabled={!canWrite || !text.trim()} aria-label="Senden">
          <Icon name="send" size={16} />
        </button>
      </form>
    </Panel>
  );
}
