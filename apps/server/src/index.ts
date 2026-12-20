import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import { GAMES } from '../../../games/index.ts';
import {
  type ClientToServer,
  type ServerToClient,
  normalizeCode,
  ROOM_CODE_LENGTH,
} from '../../../packages/shared/src/protocol.ts';
import { RoomRegistry } from './registry.ts';
import { Bucket, KeyedLimiter } from './ratelimit.ts';
import { Store, normalizeIp } from './store.ts';
import { authConfigFromEnv, authRouter, sessionFrom, type SessionUser } from './auth.ts';
import { adminRouter } from './admin.ts';

const PORT = Number(process.env.PORT ?? 3001);
const startedAt = Date.now();
const store = new Store(process.env.DATA_DIR ?? 'data');
const auth = authConfigFromEnv();
const here = dirname(fileURLToPath(import.meta.url));
const webDist = resolve(here, '../../web/dist');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

const httpServer = createServer(app);
const io = new Server<ClientToServer, ServerToClient, {}, SocketData>(httpServer, {
  maxHttpBufferSize: 16_000,
  pingInterval: 25_000,
  pingTimeout: 20_000,
  serveClient: false,
});

interface SocketData {
  code?: string;
  playerId?: string;
  ip: string;
  user: SessionUser | null;
  bucket: Bucket;
  chatBucket: Bucket;
  inputBucket: Bucket;
}

const registry = new RoomRegistry(GAMES, {
  broadcast(room) {
    for (const player of room.players.values()) {
      const socketId = registry.socketOf(player.id);
      if (!socketId) continue;
      io.to(socketId).emit('room:state', room.viewFor(player.id));
    }
  },
  removed(_room, player, reason) {
    const socketId = registry.socketOf(player.id);
    if (!socketId) return;
    const socket = io.sockets.sockets.get(socketId);
    socket?.emit('room:closed', { reason });
    if (socket) {
      socket.data.code = undefined;
      socket.data.playerId = undefined;
    }
    registry.unbind(player.id);
  },
  frame(room) {
    const game = room.game;
    if (!game) return;
    const gameId = game.module.meta.id;
    let spectatorFrame: unknown = undefined;
    for (const player of room.players.values()) {
      const socketId = registry.socketOf(player.id);
      if (!socketId) continue;
      const isParticipant = game.participants.some((p) => p.id === player.id);
      let frame: unknown;
      if (isParticipant) frame = room.frameFor(player.id);
      else {
        if (spectatorFrame === undefined) spectatorFrame = room.frameFor(null);
        frame = spectatorFrame;
      }
      if (frame !== null && frame !== undefined) io.to(socketId).emit('game:frame', { gameId, frame });
    }
  },
  finished(room, result) {
    // Statistik nur für Spieler, die mit Discord angemeldet sind.
    const rows = result.rows
      .map((r) => ({ r, userId: room.players.get(r.playerId)?.userId }))
      .filter((x): x is { r: typeof x.r; userId: string } => Boolean(x.userId))
      .map(({ r, userId }) => ({ userId, name: r.name, rank: r.rank, raw: r.raw, points: r.points }));
    if (rows.length) store.record(result.gameId, rows, result.rows.length);
  },
});

app.use(authRouter(auth, store));
app.use(
  adminRouter({
    store,
    registry,
    games: GAMES,
    auth,
    startedAt,
    disconnect(match, reason) {
      let n = 0;
      for (const socket of io.sockets.sockets.values()) {
        const hit = (match.ip && socket.data.ip === match.ip) || (match.userId && socket.data.user?.id === match.userId);
        if (!hit) continue;
        const room = socket.data.code ? registry.get(socket.data.code) : undefined;
        if (room && socket.data.playerId) {
          room.remove(socket.data.playerId, reason);
          registry.cleanup(room);
        }
        socket.emit('blocked', { reason });
        socket.disconnect(true);
        n++;
      }
      return n;
    },
    broadcast(text) {
      for (const room of registry.all()) {
        room.system(text);
        room.touch();
      }
    },
  }),
);

app.get('/api/catalog', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    enabled: GAMES.filter((g) => g.meta.enabled).map((g) => g.meta.id),
    announcement: store.config.data.announcement,
    maintenance: store.config.data.maintenance,
    login: Boolean(auth),
  });
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: registry.roomCount, players: registry.playerCount, uptime: Math.round(process.uptime()) });
});

if (existsSync(webDist)) {
  app.use(express.static(webDist, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!socket\.io|health|api\/|auth\/).*/, (_req, res) => {
    res.sendFile(resolve(webDist, 'index.html'));
  });
}

// Pro IP: 6 neue Räume, dann einer pro 100 s; 20 Beitrittsversuche pro Minute.
// Für Lasttests lassen sich beide Werte per Umgebungsvariable anheben.
const CREATE_LIMIT = Number(process.env.ROOM_CREATE_LIMIT ?? 6);
const JOIN_LIMIT = Number(process.env.JOIN_LIMIT ?? 20);
const createLimiter = new KeyedLimiter(CREATE_LIMIT, CREATE_LIMIT / 600);
const joinLimiter = new KeyedLimiter(JOIN_LIMIT, JOIN_LIMIT / 60);

function ipOf(socket: Socket) {
  const forwarded = process.env.TRUST_PROXY === '1' ? String(socket.handshake.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '';
  return normalizeIp(forwarded || socket.handshake.address);
}

io.on('connection', (socket) => {
  socket.data.bucket = new Bucket(40, 8);
  socket.data.chatBucket = new Bucket(5, 1);
  socket.data.inputBucket = new Bucket(60, 30);
  const ip = ipOf(socket);
  const user = sessionFrom(socket.handshake.headers.cookie, auth);
  socket.data.ip = ip;
  socket.data.user = user;

  /** Gesperrte IPs und Konten kommen gar nicht erst rein. */
  const banned = () => {
    const ban = store.banFor(ip, user?.id);
    if (!ban) return null;
    const until = ban.until ? ` bis ${new Date(ban.until).toLocaleString('de-CH', { timeZone: 'Europe/Zurich', dateStyle: 'short', timeStyle: 'short' })}` : '';
    return `Du bist auf SwissHub Games gesperrt${until}. Grund: ${ban.reason}`;
  };
  {
    const reason = banned();
    if (reason) {
      socket.emit('blocked', { reason });
      socket.disconnect(true);
      return;
    }
  }

  const guard = (): boolean => {
    if (socket.data.bucket.take()) return true;
    socket.emit('notice', { text: 'Etwas langsamer, bitte.', tone: 'warn' });
    return false;
  };
  const roomAndPlayer = () => {
    const room = socket.data.code ? registry.get(socket.data.code) : undefined;
    const playerId = socket.data.playerId;
    if (!room || !playerId || !room.players.has(playerId)) return null;
    return { room, playerId };
  };
  const leaveCurrent = () => {
    const ctx = roomAndPlayer();
    if (ctx) registry.detach(ctx.room, ctx.playerId, socket.id);
    socket.data.code = undefined;
    socket.data.playerId = undefined;
  };
  const bind = (code: string, playerId: string) => {
    const previous = registry.bind(playerId, socket.id);
    if (previous && previous !== socket.id) {
      const old = io.sockets.sockets.get(previous);
      old?.emit('room:closed', { reason: 'Du bist in einem anderen Fenster beigetreten.' });
      if (old) {
        old.data.code = undefined;
        old.data.playerId = undefined;
      }
    }
    socket.data.code = code;
    socket.data.playerId = playerId;
  };

  socket.on('room:create', (payload, ack) => {
    if (typeof ack !== 'function' || !guard()) return;
    const ban = banned();
    if (ban) return ack({ ok: false, error: ban });
    if (store.config.data.maintenance && !user?.admin) return ack({ ok: false, error: 'Wir machen gerade Wartung – neue Räume gehen gleich wieder.' });
    if (!createLimiter.take(ip)) return ack({ ok: false, error: 'Zu viele neue Räume. Versuch es gleich nochmals.' });
    leaveCurrent();
    const room = registry.create();
    if (!room) return ack({ ok: false, error: 'Gerade sind alle Räume belegt. Versuch es später.' });
    const result = room.addPlayer(payload?.name, payload?.avatar, payload?.color, { ip, userId: user?.id });
    if (!result.ok) {
      registry.delete(room.code);
      return ack(result);
    }
    bind(room.code, result.player.id);
    ack({ ok: true, code: room.code, token: result.player.token, playerId: result.player.id });
    room.touch();
  });

  socket.on('room:join', (payload, ack) => {
    if (typeof ack !== 'function' || !guard()) return;
    if (!joinLimiter.take(ip)) return ack({ ok: false, error: 'Zu viele Versuche. Warte eine Minute.' });
    const code = normalizeCode(String(payload?.code ?? ''));
    const room = code.length === ROOM_CODE_LENGTH ? registry.get(code) : undefined;
    if (!room) return ack({ ok: false, error: 'Diesen Raum gibt es nicht. Prüf den Code.' });
    const ban = banned();
    if (ban) return ack({ ok: false, error: ban });
    leaveCurrent();
    const result = room.addPlayer(payload?.name, payload?.avatar, payload?.color, { ip, userId: user?.id });
    if (!result.ok) return ack(result);
    bind(room.code, result.player.id);
    ack({ ok: true, code: room.code, token: result.player.token, playerId: result.player.id });
    room.touch();
  });

  socket.on('room:resume', (payload, ack) => {
    if (typeof ack !== 'function' || !guard()) return;
    if (!joinLimiter.take(ip)) return ack({ ok: false, error: 'Zu viele Versuche. Warte eine Minute.' });
    const room = registry.get(normalizeCode(String(payload?.code ?? '')));
    if (!room || typeof payload?.token !== 'string') return ack({ ok: false, error: 'Diesen Raum gibt es nicht mehr.' });
    const current = roomAndPlayer();
    if (current && (current.room !== room || room.players.get(current.playerId)?.token !== payload.token)) leaveCurrent();
    const ban = banned();
    if (ban) return ack({ ok: false, error: ban });
    const result = room.resume(payload.token);
    if (!result.ok) return ack(result);
    result.player.ip = ip;
    if (user && !result.player.userId) result.player.userId = user.id;
    bind(room.code, result.player.id);
    ack({ ok: true, code: room.code, token: result.player.token, playerId: result.player.id });
    room.touch();
  });

  socket.on('room:peek', (payload, ack) => {
    if (typeof ack !== 'function' || !guard()) return;
    const room = registry.get(normalizeCode(String(payload?.code ?? '')));
    const info = room && typeof payload?.token === 'string' ? room.peek(payload.token) : null;
    if (!info) return ack({ ok: false, error: 'Diesen Raum gibt es nicht mehr.' });
    ack({ ok: true, ...info });
  });

  socket.on('player:profile', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!guard()) return;
    const ctx = roomAndPlayer();
    if (!ctx) return reply({ ok: false, error: 'Du bist in keinem Raum.' });
    reply(ctx.room.updateProfile(ctx.playerId, { avatar: payload?.avatar, color: payload?.color }));
  });

  socket.on('room:leave', () => {
    const ctx = roomAndPlayer();
    if (!ctx) return;
    registry.unbind(ctx.playerId);
    socket.data.code = undefined;
    socket.data.playerId = undefined;
    ctx.room.leave(ctx.playerId);
    registry.cleanup(ctx.room);
  });

  const hostAction = <A extends unknown[]>(
    event: 'lobby:select' | 'lobby:settings' | 'lobby:start' | 'host:kick' | 'host:transfer' | 'host:abort' | 'host:lobby' | 'host:resetScores',
    run: (ctx: NonNullable<ReturnType<typeof roomAndPlayer>>, ...args: A) => { ok: true } | { ok: false; error: string },
  ) => {
    socket.on(event, ((...args: unknown[]) => {
      const ack = typeof args[args.length - 1] === 'function' ? (args.pop() as (r: unknown) => void) : undefined;
      if (!guard()) return;
      const ctx = roomAndPlayer();
      if (!ctx) return ack?.({ ok: false, error: 'Du bist in keinem Raum.' });
      try {
        // Erst ausführen, dann antworten: `ack?.(run())` würde ohne Ack gar nichts ausführen.
        const result = run(ctx, ...(args as A));
        ack?.(result);
      } catch (error) {
        console.error(`[${event}]`, error);
        ack?.({ ok: false, error: 'Unerwarteter Fehler.' });
      }
    }) as never);
  };

  hostAction('lobby:select', ({ room, playerId }, payload: { gameId?: unknown }) => room.selectGame(playerId, String(payload?.gameId ?? '')));
  hostAction('lobby:settings', ({ room, playerId }, payload: { settings?: unknown }) => room.updateSettings(playerId, payload?.settings));
  hostAction('lobby:start', ({ room, playerId }) => room.start(playerId));
  hostAction('host:abort', ({ room, playerId }) => room.abort(playerId));
  hostAction('host:lobby', ({ room, playerId }) => room.toLobby(playerId));
  hostAction('host:resetScores', ({ room, playerId }) => room.resetScores(playerId));
  hostAction('host:transfer', ({ room, playerId }, payload: { playerId?: unknown }) => room.transferHost(playerId, String(payload?.playerId ?? '')));
  hostAction('host:kick', ({ room, playerId }, payload: { playerId?: unknown }) => {
    if (!room.isHost(playerId)) return { ok: false, error: 'Nur der Host kann Personen entfernen.' };
    const target = String(payload?.playerId ?? '');
    if (target === playerId || !room.players.has(target)) return { ok: false, error: 'Diese Person ist nicht im Raum.' };
    // Gekickt heisst: kein «Wieder beitreten».
    room.remove(target, 'Du wurdest vom Host aus dem Raum entfernt.');
    return { ok: true };
  });

  socket.on('game:action', (payload) => {
    if (!guard()) return;
    const ctx = roomAndPlayer();
    if (!ctx) return;
    ctx.room.action(ctx.playerId, payload?.action);
  });

  socket.on('game:input', (payload) => {
    // Eigenes, grosszügigeres Limit: Steuern und Zeichnen senden oft.
    if (!socket.data.inputBucket.take()) return;
    const ctx = roomAndPlayer();
    if (!ctx) return;
    ctx.room.input(ctx.playerId, payload?.input);
  });

  socket.on('chat:send', (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!guard()) return;
    if (!socket.data.chatBucket.take()) return reply({ ok: false, error: 'Nicht so schnell – kurz durchatmen.' });
    const ctx = roomAndPlayer();
    if (!ctx) return reply({ ok: false, error: 'Du bist in keinem Raum.' });
    reply(ctx.room.say(ctx.playerId, payload?.text));
  });

  socket.on('disconnect', () => {
    const ctx = roomAndPlayer();
    if (ctx) registry.detach(ctx.room, ctx.playerId, socket.id);
  });
});

httpServer.listen(PORT, () => {
  console.log(`SwissHub Games läuft auf http://localhost:${PORT}`);
  console.log(`Spiele im Magazin: ${GAMES.filter((g) => g.meta.enabled).map((g) => g.meta.name).join(', ')}`);
  console.log(auth ? `Discord-Anmeldung aktiv (${auth.publicUrl}${auth.guildId ? ', Admin-Rollen werden geprüft' : ', ohne DISCORD_GUILD_ID keine Admins'})` : 'Discord-Anmeldung aus (DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, PUBLIC_URL, SESSION_SECRET fehlen)');
});

function shutdown() {
  console.log('Fahre herunter …');
  store.flush();
  io.close();
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
