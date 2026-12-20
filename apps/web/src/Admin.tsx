import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Avatar, Logo, Panel } from './ui.tsx';
import { loginUrl, post, useAccount } from './account.ts';
import { AccountNav, DiscordMark } from './Home.tsx';
import { notify } from './net.ts';

interface AdminPlayer {
  id: string;
  name: string;
  avatar: string;
  color: string;
  ip: string | null;
  userId: string | null;
  connected: boolean;
  isHost: boolean;
  joinedAt: number;
}
interface AdminRoom {
  code: string;
  phase: string;
  game: string | null;
  selected: string | null;
  lastActivity: number;
  played: number;
  players: AdminPlayer[];
}
interface Ban {
  key: string;
  reason: string;
  label: string;
  by: string;
  at: number;
  until: number | null;
}
interface Overview {
  server: { rooms: number; players: number; uptime: number; accounts: number };
  rooms: AdminRoom[];
  games: { id: string; name: string; enabled: boolean; accent: string; minPlayers: number; maxPlayers: number }[];
  bans: Ban[];
  announcement: string;
  maintenance: boolean;
  top: { id: string; name: string; avatar: string | null; played: number; wins: number; points: number; lastSeen: number }[];
  popular: { id: string; played: number }[];
  audit: { at: number; by: string; text: string }[];
}

type Tab = 'live' | 'games' | 'bans' | 'players' | 'log';
const TABS: { id: Tab; label: string }[] = [
  { id: 'live', label: 'Live' },
  { id: 'games', label: 'Spiele' },
  { id: 'bans', label: 'Sperren' },
  { id: 'players', label: 'Spieler' },
  { id: 'log', label: 'Protokoll' },
];

const time = (ms: number) => new Date(ms).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' });
function ago(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `vor ${s} s`;
  if (s < 3600) return `vor ${Math.round(s / 60)} min`;
  return `vor ${Math.round(s / 3600)} h`;
}
function uptime(s: number) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d} T ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

const DURATIONS = [
  { label: '1 Stunde', hours: 1 },
  { label: '1 Tag', hours: 24 },
  { label: '1 Woche', hours: 168 },
  { label: '30 Tage', hours: 720 },
  { label: 'Für immer', hours: 0 },
];

/** Sperren-Dialog für eine Person aus einem Raum oder eine IP von Hand. */
function BanForm({ target, onDone }: { target: { code: string; player: AdminPlayer } | null; onDone: () => void }) {
  const [ip, setIp] = useState('');
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = target ? { code: target.code, playerId: target.player.id, reason, hours } : { ip, label: ip, reason, hours };
    const res = await post<{ ok: boolean; error?: string; kicked?: number }>('/api/admin/ban', body);
    setBusy(false);
    if (!res.ok) return notify(res.error ?? 'Das hat nicht geklappt.', 'warn');
    notify(`Gesperrt${res.kicked ? ` – ${res.kicked} Verbindung(en) getrennt` : ''}.`);
    setIp('');
    setReason('');
    onDone();
  };
  return (
    <form className="admin-ban" onSubmit={submit}>
      {target ? (
        <p>
          <strong>{target.player.name}</strong> sperren <span className="muted">(IP {target.player.ip ?? 'unbekannt'}{target.player.userId ? ' und Discord-Konto' : ''})</span>
        </p>
      ) : (
        <label>
          <span className="label">IP-Adresse</span>
          <input className="input" value={ip} onChange={(e) => setIp(e.target.value)} placeholder="z. B. 203.0.113.7" required />
        </label>
      )}
      <label>
        <span className="label">Grund</span>
        <input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="z. B. joint immer wieder ungefragt" />
      </label>
      <label>
        <span className="label">Dauer</span>
        <select className="input" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
          {DURATIONS.map((d) => (
            <option key={d.hours} value={d.hours}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <div className="admin-row">
        <button type="submit" className="btn btn-danger" disabled={busy}>
          Sperren
        </button>
        {target && (
          <button type="button" className="btn btn-ghost" onClick={onDone}>
            Abbrechen
          </button>
        )}
      </div>
    </form>
  );
}

export function Admin() {
  const { loaded, enabled, user } = useAccount();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('live');
  const [banTarget, setBanTarget] = useState<{ code: string; player: AdminPlayer } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [broadcast, setBroadcast] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/overview', { credentials: 'same-origin' });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      setError(json?.error ?? `Fehler ${res.status}`);
      return;
    }
    setError(null);
    setData((prev) => {
      if (!prev) setAnnouncement(json.announcement);
      return json;
    });
  }, []);

  useEffect(() => {
    if (!user?.admin) return;
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [user, load]);

  const act = async (url: string, body: unknown, ok?: string) => {
    const res = await post(url, body);
    if (!res.ok) notify(res.error ?? 'Das hat nicht geklappt.', 'warn');
    else if (ok) notify(ok);
    load();
    return res.ok;
  };

  let content;
  if (!loaded) content = <p className="muted">Lade …</p>;
  else if (!user || !user.admin) {
    content = (
      <Panel className="page-card" edge>
        <h1 className="heading-lg">Adminbereich</h1>
        <p className="muted">
          {!enabled
            ? 'Die Discord-Anmeldung ist auf diesem Server noch nicht eingerichtet (siehe README).'
            : user
              ? 'Dein Konto hat keine Admin-Rolle auf dem SwissHub-Discord. Hast du sie gerade erst bekommen? Dann melde dich neu an.'
              : 'Nur für die SwissHub-Moderation. Melde dich mit Discord an – die Rechte kommen von deiner Rolle auf dem SwissHub-Server.'}
        </p>
        {enabled && (
          <a className="btn btn-discord" href={loginUrl('/admin')}>
            <DiscordMark /> {user ? 'Neu anmelden' : 'Mit Discord anmelden'}
          </a>
        )}
      </Panel>
    );
  } else if (error && !data) content = <p className="entry-error">{error}</p>;
  else if (!data) content = <p className="muted">Lade …</p>;
  else {
    const players = data.rooms.flatMap((r) => r.players.map((p) => ({ room: r, p })));
    content = (
      <>
        <section className="admin-stats">
          <div className="stat">
            <span className="meta">Räume</span>
            <span className="numeric stat-value">{data.server.rooms}</span>
          </div>
          <div className="stat">
            <span className="meta">Spieler online</span>
            <span className="numeric stat-value">{data.server.players}</span>
          </div>
          <div className="stat">
            <span className="meta">Konten</span>
            <span className="numeric stat-value">{data.server.accounts}</span>
          </div>
          <div className="stat">
            <span className="meta">Läuft seit</span>
            <span className="numeric stat-value small">{uptime(data.server.uptime)}</span>
          </div>
        </section>

        <div className="entry-tabs admin-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" className="entry-tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === 'bans' && data.bans.length ? ` (${data.bans.length})` : ''}
              {t.id === 'live' && players.length ? ` (${players.length})` : ''}
            </button>
          ))}
        </div>

        {tab === 'live' && (
          <div className="admin-grid">
            <Panel className="page-card" edge>
              <h2 className="heading-md">Räume</h2>
              {banTarget && <BanForm target={banTarget} onDone={() => setBanTarget(null)} />}
              {data.rooms.length === 0 && <p className="muted">Gerade ist niemand da.</p>}
              {data.rooms.map((r) => (
                <div key={r.code} className="admin-room">
                  <div className="admin-row">
                    <strong className="numeric">{r.code}</strong>
                    <span className="badge">{r.phase === 'playing' ? `spielt ${r.game}` : r.phase === 'results' ? 'Resultate' : 'Lobby'}</span>
                    <span className="meta">
                      {r.played} Spiele · aktiv {ago(r.lastActivity)}
                    </span>
                    <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={() => confirm(`Raum ${r.code} schliessen? Alle fliegen raus.`) && act('/api/admin/close', { code: r.code }, 'Raum geschlossen.')}>
                      Raum schliessen
                    </button>
                  </div>
                  <ul className="admin-players">
                    {r.players.map((p) => (
                      <li key={p.id}>
                        <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
                        <span className="n">
                          {p.name}
                          {p.isHost && <span className="badge">Host</span>}
                          {p.userId && <span className="badge badge-tech">Discord</span>}
                          {!p.connected && <span className="muted"> · weg</span>}
                        </span>
                        <code className="ip">{p.ip ?? '–'}</code>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => act('/api/admin/kick', { code: r.code, playerId: p.id }, `${p.name} entfernt.`)}>
                          Entfernen
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => setBanTarget({ code: r.code, player: p })}>
                          Sperren
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </Panel>
            <div className="admin-side">
              <Panel className="page-card" edge>
                <h2 className="heading-md">Hinweis auf der Startseite</h2>
                <textarea className="input" rows={3} maxLength={280} value={announcement} onChange={(e) => setAnnouncement(e.target.value)} placeholder="z. B. Heute 20 Uhr Community-Abend im Discord!" />
                <div className="admin-row">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => act('/api/admin/announcement', { text: announcement }, 'Hinweis gespeichert.')}>
                    Speichern
                  </button>
                  {data.announcement && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setAnnouncement('');
                        act('/api/admin/announcement', { text: '' }, 'Hinweis entfernt.');
                      }}
                    >
                      Entfernen
                    </button>
                  )}
                </div>
              </Panel>
              <Panel className="page-card" edge>
                <h2 className="heading-md">Nachricht an alle Räume</h2>
                <form
                  className="admin-row"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await act('/api/admin/broadcast', { text: broadcast }, 'Gesendet.')) setBroadcast('');
                  }}
                >
                  <input className="input" maxLength={200} value={broadcast} onChange={(e) => setBroadcast(e.target.value)} placeholder="Erscheint im Chat jedes Raums" />
                  <button type="submit" className="btn btn-secondary btn-sm" disabled={!broadcast.trim()}>
                    Senden
                  </button>
                </form>
              </Panel>
              <Panel className="page-card" edge>
                <h2 className="heading-md">Wartung</h2>
                <p className="muted">Keine neuen Räume (ausser für Admins). Laufende Räume spielen weiter – praktisch vor einem Update.</p>
                <label className="admin-switch">
                  <input type="checkbox" checked={data.maintenance} onChange={(e) => act('/api/admin/maintenance', { on: e.target.checked })} />
                  <span>{data.maintenance ? 'Wartung ist an' : 'Wartung ist aus'}</span>
                </label>
              </Panel>
            </div>
          </div>
        )}

        {tab === 'games' && (
          <Panel className="page-card" edge>
            <h2 className="heading-md">Spiele im Magazin</h2>
            <p className="muted">Ausgeschaltete Spiele verschwinden sofort von der Startseite und aus allen Lobbys. Laufende Runden spielen fertig.</p>
            <ul className="admin-games">
              {data.games.map((g) => (
                <li key={g.id} className={g.enabled ? 'on' : ''}>
                  <span className="dot" style={{ background: g.accent }} />
                  <span className="n">
                    <strong>{g.name}</strong>
                    <span className="meta">
                      {g.minPlayers}–{g.maxPlayers} Spieler · {data.popular.find((x) => x.id === g.id)?.played ?? 0} Runden mit Konten
                    </span>
                  </span>
                  <label className="admin-switch">
                    <input type="checkbox" checked={g.enabled} onChange={(e) => act('/api/admin/game', { id: g.id, enabled: e.target.checked }, `${g.name} ${e.target.checked ? 'ist an' : 'ist aus'}.`)} />
                    <span>{g.enabled ? 'An' : 'Aus'}</span>
                  </label>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {tab === 'bans' && (
          <div className="admin-grid">
            <Panel className="page-card" edge>
              <h2 className="heading-md">Aktive Sperren</h2>
              {data.bans.length === 0 ? (
                <p className="muted">Niemand ist gesperrt.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Wer</th>
                        <th>Grund</th>
                        <th>Bis</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {data.bans.map((b) => (
                        <tr key={b.key}>
                          <td>
                            <strong>{b.label}</strong>
                            <br />
                            <code className="ip">{b.key}</code>
                          </td>
                          <td>
                            {b.reason}
                            <br />
                            <span className="meta">
                              {b.by}, {time(b.at)}
                            </span>
                          </td>
                          <td>{b.until ? time(b.until) : 'für immer'}</td>
                          <td>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => act('/api/admin/unban', { key: b.key }, 'Sperre aufgehoben.')}>
                              Aufheben
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
            <Panel className="page-card" edge>
              <h2 className="heading-md">IP von Hand sperren</h2>
              <p className="muted">Einfacher geht es unter «Live»: dort bei der Person auf «Sperren» klicken.</p>
              <BanForm target={null} onDone={load} />
            </Panel>
          </div>
        )}

        {tab === 'players' && (
          <Panel className="page-card" edge>
            <h2 className="heading-md">Angemeldete Spieler</h2>
            {data.top.length === 0 ? (
              <p className="muted">Noch niemand hat sich mit Discord angemeldet.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Name</th>
                      <th className="num">Gespielt</th>
                      <th className="num">Siege</th>
                      <th className="num">Punkte</th>
                      <th>Zuletzt</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.top.map((u, i) => (
                      <tr key={u.id}>
                        <td className="num">{i + 1}</td>
                        <td>
                          <a href={`/profil/${u.id}`}><strong>{u.name}</strong></a> <code className="ip">{u.id}</code>
                        </td>
                        <td className="num">{u.played}</td>
                        <td className="num">{u.wins}</td>
                        <td className="num">{u.points}</td>
                        <td>{time(u.lastSeen)}</td>
                        <td>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => confirm(`Statistik von ${u.name} löschen?`) && act('/api/admin/forget-user', { id: u.id }, 'Gelöscht.')}>
                            Löschen
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        )}

        {tab === 'log' && (
          <Panel className="page-card" edge>
            <h2 className="heading-md">Protokoll</h2>
            {data.audit.length === 0 ? (
              <p className="muted">Noch nichts passiert.</p>
            ) : (
              <ul className="admin-log">
                {data.audit.map((a, i) => (
                  <li key={i}>
                    <span className="meta">{time(a.at)}</span> <strong>{a.by}</strong> {a.text}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
        {error && <p className="entry-error">{error}</p>}
      </>
    );
  }

  return (
    <main className="home page">
      <div className="hero-veil" />
      <div className="home-inner">
        <header className="topbar">
          <Logo sub="Admin" />
          <nav style={{ display: 'flex', gap: '0.25rem' }}>
            <a className="btn btn-ghost btn-sm" href="/">
              Zur Startseite
            </a>
            <AccountNav />
          </nav>
        </header>
        {content}
      </div>
    </main>
  );
}
