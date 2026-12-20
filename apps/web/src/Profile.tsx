import { useState } from 'react';
import { GAMES } from '@games/index.ts';
import { CountUp, Logo, Panel } from './ui.tsx';
import { forgetMe, loginUrl, logout, useAccount } from './account.ts';
import { AccountNav, DiscordAvatar, DiscordMark } from './Home.tsx';

const nameOf = (id: string) => GAMES.find((g) => g.meta.id === id)?.meta.name ?? id;
const accentOf = (id: string) => GAMES.find((g) => g.meta.id === id)?.meta.accent ?? 'var(--line-strong)';

/** Deine Statistik – nur mit Discord-Anmeldung. */
export function Profile() {
  const { loaded, enabled, user, stats } = useAccount();
  const [confirm, setConfirm] = useState(false);
  const games = stats ? Object.entries(stats.games).sort((a, b) => b[1].played - a[1].played) : [];

  return (
    <main className="home page">
      <div className="hero-veil" />
      <div className="home-inner">
        <header className="topbar">
          <Logo />
          <nav style={{ display: 'flex', gap: '0.25rem' }}>
            <a className="btn btn-ghost btn-sm" href="/">
              Zur Startseite
            </a>
            <AccountNav />
          </nav>
        </header>

        {!loaded ? (
          <p className="muted">Lade …</p>
        ) : !user ? (
          <Panel className="page-card" edge>
            <h1 className="heading-lg">Deine Statistik</h1>
            <p className="muted">
              {enabled
                ? 'Melde dich mit Discord an, dann zählen wir deine Spiele, Siege und Rekorde. Ohne Anmeldung spielst du wie bisher – es wird nur nichts gespeichert.'
                : 'Die Anmeldung mit Discord ist auf diesem Server noch nicht eingerichtet.'}
            </p>
            {enabled && (
              <a className="btn btn-discord" href={loginUrl('/profil')}>
                <DiscordMark /> Mit Discord anmelden
              </a>
            )}
          </Panel>
        ) : (
          <>
            <section className="profile-head">
              <DiscordAvatar user={user} size={72} />
              <div>
                <p className="meta-brand">{user.admin ? 'Admin · ' : ''}Mit Discord angemeldet</p>
                <h1 className="heading-lg">{user.name}</h1>
              </div>
            </section>

            <div className="profile-stats">
              <div className="stat">
                <span className="meta">Gespielt</span>
                <CountUp className="numeric stat-value" value={stats?.played ?? 0} />
              </div>
              <div className="stat">
                <span className="meta">Siege</span>
                <CountUp className="numeric stat-value" value={stats?.wins ?? 0} />
              </div>
              <div className="stat">
                <span className="meta">Abendpunkte</span>
                <CountUp className="numeric stat-value" value={stats?.points ?? 0} />
              </div>
              <div className="stat">
                <span className="meta">Siegquote</span>
                <span className="numeric stat-value">{stats?.played ? Math.round((stats.wins / stats.played) * 100) : 0}%</span>
              </div>
            </div>

            <Panel className="page-card" edge>
              <h2 className="heading-md" style={{ fontWeight: 800 }}>
                Pro Spiel
              </h2>
              {games.length === 0 ? (
                <p className="muted">Noch keine Runde gespielt. Sobald ein Spiel fertig ist, taucht es hier auf.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Spiel</th>
                        <th className="num">Gespielt</th>
                        <th className="num">Siege</th>
                        <th className="num">Rekord</th>
                        <th className="num">Punkte</th>
                      </tr>
                    </thead>
                    <tbody>
                      {games.map(([id, g]) => (
                        <tr key={id}>
                          <td>
                            <span className="dot" style={{ background: accentOf(id) }} /> {nameOf(id)}
                          </td>
                          <td className="num">{g.played}</td>
                          <td className="num">{g.wins}</td>
                          <td className="num">{Math.round(g.best)}</td>
                          <td className="num">{g.points}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <div className="profile-actions">
              <button type="button" className="btn btn-secondary" onClick={logout}>
                Abmelden
              </button>
              {!confirm ? (
                <button type="button" className="btn btn-ghost" onClick={() => setConfirm(true)}>
                  Meine Statistik löschen
                </button>
              ) : (
                <span className="confirm">
                  Wirklich alles löschen?
                  <button type="button" className="btn btn-danger btn-sm" onClick={forgetMe}>
                    Ja, löschen
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>
                    Abbrechen
                  </button>
                </span>
              )}
            </div>
            <p className="meta">Gespeichert werden nur deine Discord-ID, dein Name, dein Bild und die Ergebnisse deiner Spiele.</p>
          </>
        )}
      </div>
    </main>
  );
}
