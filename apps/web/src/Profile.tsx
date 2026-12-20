import { useEffect, useState } from 'react';
import { avatarUrl } from '@shared/avatars.ts';
import { AvatarBuilder } from './AvatarBuilder.tsx';
import { GAMES } from '@games/index.ts';
import { CountUp, Logo, Panel } from './ui.tsx';
import { forgetMe, loginUrl, logout, useAccount, type UserStats } from './account.ts';
import { AccountNav, DiscordAvatar, DiscordMark } from './Home.tsx';

const nameOf = (id: string) => GAMES.find((g) => g.meta.id === id)?.meta.name ?? id;
const accentOf = (id: string) => GAMES.find((g) => g.meta.id === id)?.meta.accent ?? 'var(--line-strong)';

interface ProfileUser {
  id: string;
  name: string;
  avatar: string | null;
  admin?: boolean;
}

/** Discord-ID aus /profil/<id>, sonst null (= eigenes Profil). */
function profileIdFromPath() {
  const m = /^\/profil\/(\d{5,25})\/?$/.exec(location.pathname);
  return m ? m[1] : null;
}

/** Spielerprofil: /profil = deins (mit Avatar-Baukasten), /profil/<Discord-ID> = öffentlich teilbar. */
export function Profile() {
  const account = useAccount();
  const wanted = profileIdFromPath();
  const own = !wanted || wanted === account.user?.id;
  const [other, setOther] = useState<{ state: 'loading' | 'ok' | 'missing'; user?: ProfileUser; stats?: UserStats }>({ state: 'loading' });

  useEffect(() => {
    if (!wanted || own) return;
    let alive = true;
    fetch(`/api/profile/${wanted}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setOther(d?.ok ? { state: 'ok', user: d.user, stats: d.stats } : { state: 'missing' }))
      .catch(() => alive && setOther({ state: 'missing' }));
    return () => {
      alive = false;
    };
  }, [wanted, own]);

  useEffect(() => {
    const name = own ? account.user?.name : other.user?.name;
    document.title = name ? `${name} · SwissHub Games` : 'Spielerprofil · SwissHub Games';
  }, [own, account.user?.name, other.user?.name]);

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

        {own ? (
          !account.loaded ? (
            <p className="muted">Lade …</p>
          ) : !account.user ? (
            <Panel className="page-card" edge>
              <h1 className="heading-lg">Dein Spielerprofil</h1>
              <p className="muted">
                {account.enabled
                  ? 'Melde dich mit Discord an, dann zählen wir deine Spiele, Siege und Rekorde, und du baust dir einen eigenen Avatar. Ohne Anmeldung spielst du wie bisher – es wird nur nichts gespeichert.'
                  : 'Die Anmeldung mit Discord ist auf diesem Server noch nicht eingerichtet.'}
              </p>
              {account.enabled && (
                <a className="btn btn-discord" href={loginUrl('/profil')}>
                  <DiscordMark /> Mit Discord anmelden
                </a>
              )}
            </Panel>
          ) : (
            <OwnProfile user={account.user} stats={account.stats} />
          )
        ) : other.state === 'loading' ? (
          <p className="muted">Lade Profil …</p>
        ) : other.state === 'missing' || !other.user ? (
          <Panel className="page-card" edge>
            <h1 className="heading-lg">Profil nicht gefunden</h1>
            <p className="muted">Zu diesem Link gibt es (noch) kein Spielerprofil. Profile entstehen, sobald sich jemand mit Discord anmeldet.</p>
            <a className="btn btn-primary" href="/">
              Selber spielen
            </a>
          </Panel>
        ) : (
          <>
            <ProfileHead user={other.user} look={other.stats?.look ?? null} kicker="Spielerprofil" />
            <StatsBlock stats={other.stats ?? null} />
            <div className="profile-actions">
              <a className="btn btn-primary" href="/">
                Gegen {other.user.name} antreten
              </a>
              <ShareButton id={other.user.id} name={other.user.name} />
            </div>
          </>
        )}
      </div>
    </main>
  );
}

function ProfileHead({ user, look, kicker }: { user: ProfileUser; look: string | null; kicker: string }) {
  const art = avatarUrl(look);
  return (
    <section className="profile-head">
      {art ? (
        <span className="profile-look">
          <img className="art" src={art} alt="" />
          <DiscordAvatar user={{ ...user, admin: Boolean(user.admin) }} size={30} />
        </span>
      ) : (
        <DiscordAvatar user={{ ...user, admin: Boolean(user.admin) }} size={72} />
      )}
      <div>
        <p className="meta-brand">{kicker}</p>
        <h1 className="heading-lg">{user.name}</h1>
      </div>
    </section>
  );
}

function profileUrl(id: string) {
  return `${location.origin}/profil/${id}`;
}

function ShareButton({ id, name }: { id: string; name: string }) {
  const [done, setDone] = useState(false);
  const share = async () => {
    const url = profileUrl(id);
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: `${name} auf SwissHub Games`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      // Abgebrochen – nichts zu tun.
    }
  };
  return (
    <button type="button" className="btn btn-secondary" onClick={share}>
      {done ? 'Link kopiert ✓' : 'Profil teilen'}
    </button>
  );
}

function OwnProfile({ user, stats }: { user: ProfileUser; stats: UserStats | null }) {
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (location.hash === '#avatar') document.getElementById('avatar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  return (
    <>
      <ProfileHead user={user} look={stats?.look ?? null} kicker={`${user.admin ? 'Admin · ' : ''}Mit Discord angemeldet`} />

      <Panel className="page-card" edge>
        <div className="share-row">
          <span className="meta">Dein Profil zum Teilen:</span>
          <a className="share-url" href={`/profil/${user.id}`}>
            {profileUrl(user.id)}
          </a>
          <ShareButton id={user.id} name={user.name} />
        </div>
      </Panel>

      <StatsBlock stats={stats} />

      <Panel className="page-card" edge id="avatar">
        <h2 className="heading-md" style={{ fontWeight: 800, marginBottom: '1rem' }}>
          Dein Avatar
        </h2>
        <AvatarBuilder initial={stats?.look ?? null} />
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
      <p className="meta">
        Gespeichert werden nur deine Discord-ID, dein Name, dein Bild, dein Avatar und die Ergebnisse deiner Spiele. Dein Profil ist über den Link oben für alle sichtbar.
      </p>
    </>
  );
}

function StatsBlock({ stats }: { stats: UserStats | null }) {
  const games = stats ? Object.entries(stats.games).sort((a, b) => b[1].played - a[1].played) : [];
  return (
    <>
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
    </>
  );
}
