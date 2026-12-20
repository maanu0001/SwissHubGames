import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import type { GameModule } from '../../../packages/shared/src/game-sdk.ts';
import { cleanText } from '../../../packages/shared/src/text.ts';
import { type AuthConfig, type SessionUser, sessionFrom } from './auth.ts';
import type { RoomRegistry } from './registry.ts';
import { normalizeIp, type Store } from './store.ts';

/**
 * Adminbereich: Spiele an- und ausschalten, Räume und Spieler sehen,
 * Leute entfernen und sperren, Hinweis auf der Startseite, Wartungsmodus.
 * Nur für angemeldete Admins (Discord-Rolle, siehe auth.ts).
 */

export interface AdminDeps {
  store: Store;
  registry: RoomRegistry;
  games: GameModule[];
  auth: AuthConfig | null;
  /** Trennt alle Verbindungen dieser IP bzw. dieses Kontos. */
  disconnect(match: { ip?: string; userId?: string }, reason: string): number;
  /** Systemnachricht in alle Räume. */
  broadcast(text: string): void;
  startedAt: number;
}

/** Wendet die gespeicherten Schalter auf die Spiele an. */
export function applyGameSwitches(games: GameModule[], switches: Record<string, boolean>, defaults: Record<string, boolean>) {
  for (const g of games) g.meta.enabled = switches[g.meta.id] ?? defaults[g.meta.id] ?? g.meta.enabled;
}

type Handler = (req: Request, res: Response, admin: SessionUser) => unknown;

export function adminRouter(deps: AdminDeps): Router {
  const router = express.Router();
  const { store, registry, games } = deps;
  const defaults = Object.fromEntries(games.map((g) => [g.meta.id, g.meta.enabled]));
  applyGameSwitches(games, store.config.data.games, defaults);

  router.use('/api/admin', express.json({ limit: '20kb' }), (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    // Gegen fremde Seiten, die im Namen eines Admins Formulare abschicken (CSRF).
    if (req.method !== 'GET' && req.get('X-Requested-With') !== 'swisshub') return res.status(403).json({ ok: false, error: 'Ungültige Anfrage.' });
    next();
  });

  const guard = (fn: Handler) => (req: Request, res: Response) => {
    const user = sessionFrom(req.headers.cookie, deps.auth);
    if (!user) return res.status(401).json({ ok: false, error: 'Bitte mit Discord anmelden.' });
    if (!user.admin) return res.status(403).json({ ok: false, error: 'Dafür brauchst du die Admin-Rolle auf dem SwissHub-Discord. Schon vergeben? Dann melde dich neu an.' });
    try {
      return fn(req, res, user);
    } catch (error) {
      console.error('[admin]', error);
      return res.status(500).json({ ok: false, error: 'Unerwarteter Fehler.' });
    }
  };

  const findPlayer = (code: unknown, playerId: unknown) => {
    const room = registry.get(String(code ?? ''));
    const player = room?.players.get(String(playerId ?? ''));
    return room && player ? { room, player } : null;
  };

  router.get(
    '/api/admin/overview',
    guard((_req, res) => {
      const rooms = registry.all().map((r) => ({
        code: r.code,
        phase: r.phase,
        game: r.game?.module.meta.name ?? null,
        selected: r.selectedGameId,
        lastActivity: r.lastActivity,
        played: r.history.length,
        players: [...r.players.values()].map((p) => ({
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          color: p.color,
          ip: p.ip ?? null,
          userId: p.userId ?? null,
          connected: p.connected,
          isHost: r.hostId === p.id,
          joinedAt: p.joinedAt,
        })),
      }));
      const users = store.stats.data.users;
      res.json({
        ok: true,
        server: {
          rooms: registry.roomCount,
          players: registry.playerCount,
          uptime: Math.round((Date.now() - deps.startedAt) / 1000),
          accounts: Object.keys(users).length,
        },
        rooms,
        games: games.map((g) => ({ id: g.meta.id, name: g.meta.name, enabled: g.meta.enabled, accent: g.meta.accent, minPlayers: g.meta.minPlayers, maxPlayers: g.meta.maxPlayers })),
        bans: store.activeBans(),
        announcement: store.config.data.announcement,
        maintenance: store.config.data.maintenance,
        top: store.top(25).map((u) => ({ id: u.id, name: u.name, avatar: u.avatar, played: u.played, wins: u.wins, points: u.points, lastSeen: u.lastSeen })),
        popular: popularGames(store),
        audit: store.config.data.audit.slice(-60).reverse(),
      });
    }),
  );

  router.post(
    '/api/admin/game',
    guard((req, res, admin) => {
      const game = games.find((g) => g.meta.id === req.body?.id);
      if (!game || typeof req.body?.enabled !== 'boolean') return res.status(400).json({ ok: false, error: 'Unbekanntes Spiel.' });
      store.config.data.games[game.meta.id] = req.body.enabled;
      applyGameSwitches(games, store.config.data.games, defaults);
      store.audit(admin.name, `${game.meta.name} ${req.body.enabled ? 'eingeschaltet' : 'ausgeschaltet'}`);
      // Lobbys sehen die Änderung sofort.
      for (const r of registry.all()) r.touch();
      res.json({ ok: true });
    }),
  );

  router.post(
    '/api/admin/kick',
    guard((req, res, admin) => {
      const found = findPlayer(req.body?.code, req.body?.playerId);
      if (!found) return res.status(404).json({ ok: false, error: 'Diese Person ist nicht mehr im Raum.' });
      found.room.remove(found.player.id, 'Du wurdest von der Moderation aus dem Raum entfernt.');
      registry.cleanup(found.room);
      store.audit(admin.name, `${found.player.name} aus Raum ${found.room.code} entfernt`);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/api/admin/ban',
    guard((req, res, admin) => {
      const reason = cleanText(req.body?.reason, 200) || 'Kein Grund angegeben';
      const hours = Number(req.body?.hours);
      const until = Number.isFinite(hours) && hours > 0 ? Date.now() + Math.min(hours, 24 * 365) * 3600_000 : null;
      let ip = typeof req.body?.ip === 'string' ? normalizeIp(cleanText(req.body.ip, 64)) : '';
      let userId: string | null = null;
      let label = cleanText(req.body?.label, 40) || ip;
      const found = req.body?.code ? findPlayer(req.body.code, req.body.playerId) : null;
      if (found) {
        ip = found.player.ip ? normalizeIp(found.player.ip) : ip;
        userId = found.player.userId ?? null;
        label = found.player.name;
      }
      if (!ip && !userId) return res.status(400).json({ ok: false, error: 'Keine IP-Adresse bekannt.' });
      if (!/^[0-9a-f.:]+$/i.test(ip) && ip) return res.status(400).json({ ok: false, error: 'Das ist keine gültige IP-Adresse.' });
      if (ip) store.ban({ key: ip, reason, label, by: admin.name, until });
      if (userId) store.ban({ key: `discord:${userId}`, reason, label, by: admin.name, until });
      const kicked = deps.disconnect({ ip: ip || undefined, userId: userId ?? undefined }, 'Du wurdest von SwissHub Games gesperrt.');
      store.audit(admin.name, `${label} gesperrt${until ? ` bis ${new Date(until).toLocaleString('de-CH', { timeZone: 'Europe/Zurich' })}` : ''} (${reason})`);
      res.json({ ok: true, kicked });
    }),
  );

  router.post(
    '/api/admin/unban',
    guard((req, res, admin) => {
      const key = String(req.body?.key ?? '');
      const ban = store.activeBans().find((b) => b.key === key);
      if (!store.unban(key)) return res.status(404).json({ ok: false, error: 'Diese Sperre gibt es nicht.' });
      store.audit(admin.name, `Sperre für ${ban?.label ?? key} aufgehoben`);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/api/admin/close',
    guard((req, res, admin) => {
      const room = registry.get(String(req.body?.code ?? ''));
      if (!room) return res.status(404).json({ ok: false, error: 'Diesen Raum gibt es nicht mehr.' });
      for (const id of [...room.players.keys()]) room.remove(id, 'Der Raum wurde von der Moderation geschlossen.');
      registry.delete(room.code);
      store.audit(admin.name, `Raum ${room.code} geschlossen`);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/api/admin/announcement',
    guard((req, res, admin) => {
      const text = cleanText(req.body?.text, 280);
      store.config.data.announcement = text;
      store.config.save();
      store.audit(admin.name, text ? `Hinweis gesetzt: «${text}»` : 'Hinweis entfernt');
      res.json({ ok: true });
    }),
  );

  router.post(
    '/api/admin/broadcast',
    guard((req, res, admin) => {
      const text = cleanText(req.body?.text, 200);
      if (!text) return res.status(400).json({ ok: false, error: 'Leere Nachricht.' });
      deps.broadcast(`📣 ${text}`);
      store.audit(admin.name, `Nachricht an alle Räume: «${text}»`);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/api/admin/maintenance',
    guard((req, res, admin) => {
      const on = req.body?.on === true;
      store.config.data.maintenance = on;
      store.config.save();
      store.audit(admin.name, on ? 'Wartungsmodus an (keine neuen Räume)' : 'Wartungsmodus aus');
      res.json({ ok: true });
    }),
  );

  router.post(
    '/api/admin/forget-user',
    guard((req, res, admin) => {
      const id = String(req.body?.id ?? '');
      const user = store.user(id);
      if (!user) return res.status(404).json({ ok: false, error: 'Dieses Konto gibt es nicht.' });
      store.deleteUser(id);
      store.audit(admin.name, `Statistik von ${user.name} gelöscht`);
      res.json({ ok: true });
    }),
  );

  return router;
}

function popularGames(store: Store) {
  const counts: Record<string, number> = {};
  for (const u of Object.values(store.stats.data.users)) for (const [id, g] of Object.entries(u.games)) counts[id] = (counts[id] ?? 0) + g.played;
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([id, played]) => ({ id, played }));
}
