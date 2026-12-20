import { isAvatar } from '../../../packages/shared/src/avatars.ts';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response, Router } from 'express';
import express from 'express';
import type { Store } from './store.ts';

/**
 * Freiwillige Anmeldung mit Discord (OAuth2). Wer sich anmeldet, bekommt
 * seine Statistik gespeichert; alles andere läuft auch ohne Konto.
 *
 * Die Sitzung liegt in einem signierten Cookie (kein Server-Speicher nötig).
 * Adminrechte hat, wer auf dem SwissHub-Discord eine der Admin-Rollen trägt.
 * Die Rollen werden bei jeder Anmeldung neu geprüft; Adminrechte gelten
 * danach `ADMIN_SESSION_HOURS` lang, dann muss man sich neu anmelden.
 */

export interface SessionUser {
  /** Discord-ID */
  id: string;
  name: string;
  /** Avatar-URL oder null */
  avatar: string | null;
  admin: boolean;
  /** Zeitpunkt der Anmeldung (ms) */
  iat: number;
}

export interface AuthConfig {
  clientId: string;
  clientSecret: string;
  /** z. B. https://games.swisshub.gg – ohne Schrägstrich am Ende */
  publicUrl: string;
  guildId: string;
  adminRoles: string[];
  secret: string;
  secure: boolean;
}

const COOKIE = 'sh_session';
const STATE_COOKIE = 'sh_oauth';
const SESSION_DAYS = 60;
const ADMIN_SESSION_HOURS = Number(process.env.ADMIN_SESSION_HOURS ?? 12);
/** Standard: die beiden Admin-Rollen auf dem SwissHub-Discord. */
const DEFAULT_ADMIN_ROLES = ['1019201276451500092', '1281277127383056445'];

export function authConfigFromEnv(env = process.env): AuthConfig | null {
  const clientId = env.DISCORD_CLIENT_ID?.trim();
  const clientSecret = env.DISCORD_CLIENT_SECRET?.trim();
  const publicUrl = env.PUBLIC_URL?.trim().replace(/\/+$/, '');
  const secret = env.SESSION_SECRET?.trim();
  if (!clientId || !clientSecret || !publicUrl || !secret) return null;
  if (secret.length < 24) {
    console.warn('[auth] SESSION_SECRET ist zu kurz (mind. 24 Zeichen) – Discord-Anmeldung bleibt aus.');
    return null;
  }
  return {
    clientId,
    clientSecret,
    publicUrl,
    guildId: env.DISCORD_GUILD_ID?.trim() ?? '',
    adminRoles: (env.ADMIN_ROLE_IDS?.split(',').map((s) => s.trim()).filter(Boolean) ?? DEFAULT_ADMIN_ROLES),
    secret,
    secure: publicUrl.startsWith('https://'),
  };
}

// --------------------------------------------------------------------- Cookies

function b64(data: string) {
  return Buffer.from(data).toString('base64url');
}

export function sign(payload: object, secret: string): string {
  const body = b64(JSON.stringify(payload));
  const mac = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

export function verify<T>(token: string | undefined, secret: string): T | null {
  if (!token) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function cookie(name: string, value: string, opts: { maxAge: number; secure: boolean; path?: string }) {
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${opts.path ?? '/'}`,
    `Max-Age=${Math.floor(opts.maxAge / 1000)}`,
    'HttpOnly',
    'SameSite=Lax',
    opts.secure ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ');
}

/** Liest die Sitzung aus einem Cookie-Header (HTTP oder WebSocket). */
export function sessionFrom(cookieHeader: string | undefined, config: AuthConfig | null): SessionUser | null {
  if (!config) return null;
  const user = verify<SessionUser & { exp: number }>(parseCookies(cookieHeader)[COOKIE], config.secret);
  if (!user || typeof user.id !== 'string' || !(user.exp > Date.now())) return null;
  // Adminrechte verfallen früher als die Anmeldung.
  const admin = user.admin && Date.now() - user.iat < ADMIN_SESSION_HOURS * 3600_000;
  return { id: user.id, name: user.name, avatar: user.avatar, admin, iat: user.iat };
}

// --------------------------------------------------------------------- Discord

interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}

async function discord<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`https://discord.com/api/v10${path}`, init);
  if (!res.ok) throw new Error(`Discord ${path}: ${res.status} ${await res.text().catch(() => '')}`.slice(0, 300));
  return (await res.json()) as T;
}

export function authRouter(config: AuthConfig | null, store: Store): Router {
  const router = express.Router();
  const redirectUri = config ? `${config.publicUrl}/auth/discord/callback` : '';

  router.get('/auth/me', (req, res) => {
    const user = sessionFrom(req.headers.cookie, config);
    res.setHeader('Cache-Control', 'no-store');
    if (!user) return res.json({ enabled: Boolean(config), user: null });
    const stats = store.user(user.id);
    res.json({ enabled: true, user: { id: user.id, name: user.name, avatar: user.avatar, admin: user.admin }, stats });
  });

  /** Eigenen Spiel-Avatar speichern (nur angemeldet). */
  router.post('/api/me/avatar', express.json({ limit: '2kb' }), (req, res) => {
    if (req.get('X-Requested-With') !== 'swisshub') return res.status(403).json({ ok: false });
    const user = sessionFrom(req.headers.cookie, config);
    if (!user) return res.status(401).json({ ok: false, error: 'Nicht angemeldet.' });
    const look = (req.body as { avatar?: unknown } | undefined)?.avatar;
    if (look !== null && !isAvatar(look)) return res.status(400).json({ ok: false, error: 'Diesen Avatar gibt es nicht.' });
    if (!store.user(user.id)) store.touchUser(user.id, user.name, user.avatar);
    store.setLook(user.id, look);
    res.json({ ok: true });
  });

  /** Öffentliches Spielerprofil zum Teilen: /profil/<Discord-ID>. */
  router.get('/api/profile/:id', (req, res) => {
    const id = String(req.params.id);
    res.setHeader('Cache-Control', 'no-store');
    if (!/^\d{5,25}$/.test(id)) return res.status(404).json({ ok: false, error: 'Dieses Profil gibt es nicht.' });
    const u = store.user(id);
    if (!u) return res.status(404).json({ ok: false, error: 'Dieses Profil gibt es nicht.' });
    res.json({
      ok: true,
      user: { id: u.id, name: u.name, avatar: u.avatar, look: u.look ?? null },
      stats: { played: u.played, wins: u.wins, points: u.points, firstSeen: u.firstSeen, lastSeen: u.lastSeen, games: u.games, look: u.look ?? null },
    });
  });

  router.get('/auth/discord', (req: Request, res: Response) => {
    if (!config) return res.status(404).send('Discord-Anmeldung ist nicht eingerichtet.');
    const state = randomBytes(16).toString('base64url');
    const back = typeof req.query.back === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(req.query.back) ? req.query.back : '/';
    res.setHeader('Set-Cookie', cookie(STATE_COOKIE, sign({ state, back, exp: Date.now() + 10 * 60_000 }, config.secret), { maxAge: 10 * 60_000, secure: config.secure, path: '/auth' }));
    const scope = config.guildId ? 'identify guilds.members.read' : 'identify';
    const url = new URL('https://discord.com/oauth2/authorize');
    url.searchParams.set('client_id', config.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', scope);
    url.searchParams.set('state', state);
    url.searchParams.set('prompt', 'none');
    res.redirect(url.toString());
  });

  router.get('/auth/discord/callback', async (req: Request, res: Response) => {
    if (!config) return res.status(404).send('Discord-Anmeldung ist nicht eingerichtet.');
    const saved = verify<{ state: string; back: string; exp: number }>(parseCookies(req.headers.cookie)[STATE_COOKIE], config.secret);
    const clearState = cookie(STATE_COOKIE, '', { maxAge: 0, secure: config.secure, path: '/auth' });
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!saved || saved.exp < Date.now() || saved.state !== req.query.state || !code) {
      res.setHeader('Set-Cookie', clearState);
      return res.redirect('/?login=abgebrochen');
    }
    try {
      const token = await discord<{ access_token: string; token_type: string }>('/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
      });
      const auth = { Authorization: `${token.token_type} ${token.access_token}` };
      const me = await discord<DiscordUser>('/users/@me', { headers: auth });
      let admin = false;
      if (config.guildId) {
        try {
          const member = await discord<{ roles: string[] }>(`/users/@me/guilds/${config.guildId}/member`, { headers: auth });
          admin = member.roles.some((r) => config.adminRoles.includes(r));
        } catch {
          // Nicht auf dem Server – dann eben ohne Adminrechte.
        }
      }
      const name = (me.global_name || me.username || 'Discord').slice(0, 32);
      const avatar = me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=128` : null;
      const now = Date.now();
      const session: SessionUser & { exp: number } = { id: me.id, name, avatar, admin, iat: now, exp: now + SESSION_DAYS * 86_400_000 };
      store.touchUser(me.id, name, avatar);
      if (admin) store.audit(name, 'hat sich als Admin angemeldet');
      res.setHeader('Set-Cookie', [clearState, cookie(COOKIE, sign(session, config.secret), { maxAge: SESSION_DAYS * 86_400_000, secure: config.secure })]);
      res.redirect(saved.back || '/');
    } catch (error) {
      console.error('[auth] Discord-Anmeldung fehlgeschlagen:', error);
      res.setHeader('Set-Cookie', clearState);
      res.redirect('/?login=fehler');
    }
  });

  router.post('/auth/logout', (req, res) => {
    if (req.get('X-Requested-With') !== 'swisshub') return res.status(403).json({ ok: false });
    res.setHeader('Set-Cookie', cookie(COOKIE, '', { maxAge: 0, secure: config?.secure ?? false }));
    res.json({ ok: true });
  });

  /** Eigene Statistik löschen (Datenschutz). */
  router.post('/auth/forget', (req, res) => {
    if (req.get('X-Requested-With') !== 'swisshub') return res.status(403).json({ ok: false });
    const user = sessionFrom(req.headers.cookie, config);
    if (!user) return res.status(401).json({ ok: false, error: 'Nicht angemeldet.' });
    store.deleteUser(user.id);
    res.setHeader('Set-Cookie', cookie(COOKIE, '', { maxAge: 0, secure: config?.secure ?? false }));
    res.json({ ok: true });
  });

  return router;
}
