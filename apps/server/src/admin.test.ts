import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GAMES } from '../../../games/index.ts';
import { adminRouter } from './admin.ts';
import { authConfigFromEnv, authRouter, sessionFrom, sign, verify } from './auth.ts';
import { RoomRegistry } from './registry.ts';
import { Store } from './store.ts';

const auth = authConfigFromEnv({
  DISCORD_CLIENT_ID: '1',
  DISCORD_CLIENT_SECRET: 'x',
  PUBLIC_URL: 'https://games.example.ch/',
  SESSION_SECRET: 'a-very-long-test-secret-123456',
  DISCORD_GUILD_ID: '7',
})!;

function cookieFor(admin: boolean, iat = Date.now()) {
  return `sh_session=${encodeURIComponent(sign({ id: admin ? '1' : '2', name: admin ? 'Mod' : 'Gast', avatar: null, admin, iat, exp: Date.now() + 86_400_000 }, auth.secret))}`;
}

describe('Anmeldung', () => {
  it('liest Einstellungen und nimmt die SwissHub-Admin-Rollen als Standard', () => {
    expect(auth.publicUrl).toBe('https://games.example.ch');
    expect(auth.adminRoles).toEqual(['1019201276451500092', '1281277127383056445']);
    expect(auth.secure).toBe(true);
    expect(authConfigFromEnv({})).toBeNull();
  });

  it('erkennt gefälschte Sitzungen', () => {
    const token = sign({ a: 1 }, auth.secret);
    expect(verify(token, auth.secret)).toEqual({ a: 1 });
    expect(verify(token.replace(/.$/, 'x'), auth.secret)).toBeNull();
    expect(verify(token, 'anderes-geheimnis-anderes-geheimnis')).toBeNull();
  });

  it('Adminrechte verfallen nach einigen Stunden, die Anmeldung nicht', () => {
    const old = sessionFrom(cookieFor(true, Date.now() - 48 * 3600_000), auth);
    expect(old?.admin).toBe(false);
    expect(old?.id).toBe('1');
    expect(sessionFrom(cookieFor(true), auth)?.admin).toBe(true);
  });
});

describe('Adminbereich', () => {
  let base = '';
  let store: Store;
  let registry: RoomRegistry;
  const disconnected: unknown[] = [];
  const server = createServer();

  beforeAll(async () => {
    store = new Store(mkdtempSync(join(tmpdir(), 'shg-')));
    registry = new RoomRegistry(GAMES, { broadcast() {}, removed() {}, frame() {} });
    const app = express();
    app.use(authRouter(auth, store));
    app.use(
      adminRouter({
        store,
        registry,
        games: GAMES,
        auth,
        startedAt: Date.now(),
        disconnect: (m) => {
          disconnected.push(m);
          return 1;
        },
        broadcast() {},
      }),
    );
    server.on('request', app);
    await new Promise<void>((r) => server.listen(0, r));
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.close();
    const gumpi = GAMES.find((g) => g.meta.id === 'gumpi')!;
    gumpi.meta.enabled = false;
  });

  const call = (path: string, body: unknown, cookie = cookieFor(true)) =>
    fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'swisshub', Cookie: cookie }, body: JSON.stringify(body) });

  it('lässt nur Admins rein', async () => {
    expect((await fetch(`${base}/api/admin/overview`)).status).toBe(401);
    expect((await fetch(`${base}/api/admin/overview`, { headers: { Cookie: cookieFor(false) } })).status).toBe(403);
    expect((await fetch(`${base}/api/admin/overview`, { headers: { Cookie: cookieFor(true) } })).status).toBe(200);
    // Ohne Schutz-Header kein Schreiben (CSRF)
    const res = await fetch(`${base}/api/admin/game`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieFor(true) }, body: '{"id":"gumpi","enabled":true}' });
    expect(res.status).toBe(403);
  });

  it('schaltet Spiele an und aus', async () => {
    const gumpi = GAMES.find((g) => g.meta.id === 'gumpi')!;
    expect(gumpi.meta.enabled).toBe(false);
    expect((await call('/api/admin/game', { id: 'gumpi', enabled: true })).status).toBe(200);
    expect(gumpi.meta.enabled).toBe(true);
    expect(store.config.data.games.gumpi).toBe(true);
    await call('/api/admin/game', { id: 'gumpi', enabled: false });
    expect(gumpi.meta.enabled).toBe(false);
  });

  it('sperrt Personen aus einem Raum samt IP und Konto, entfernt sie und hebt Sperren wieder auf', async () => {
    const room = registry.create()!;
    room.addPlayer('Host', undefined, undefined, { ip: '10.0.0.1' });
    const troll = room.addPlayer('Troll', undefined, undefined, { ip: '::ffff:10.0.0.9', userId: '555' });
    if (!troll.ok) throw new Error('join');
    const res = await call('/api/admin/ban', { code: room.code, playerId: troll.player.id, reason: 'nervt', hours: 1 });
    expect(res.status).toBe(200);
    expect(store.banFor('10.0.0.9')).not.toBeNull();
    expect(store.banFor('1.2.3.4', '555')).not.toBeNull();
    expect(store.banFor('10.0.0.1')).toBeNull();
    expect(disconnected).toContainEqual({ ip: '10.0.0.9', userId: '555' });
    expect((await call('/api/admin/unban', { key: '10.0.0.9' })).status).toBe(200);
    expect(store.banFor('10.0.0.9')).toBeNull();
    // Kicken
    const again = room.addPlayer('Troll2', undefined, undefined, { ip: '10.0.0.8' });
    if (!again.ok) throw new Error('join');
    await call('/api/admin/kick', { code: room.code, playerId: again.player.id });
    expect(room.players.has(again.player.id)).toBe(false);
    // Protokoll
    expect(store.config.data.audit.some((a) => a.text.includes('Troll gesperrt'))).toBe(true);
  });

  it('Hinweis und Wartung', async () => {
    await call('/api/admin/announcement', { text: 'Heute 20 Uhr Spieleabend!' });
    await call('/api/admin/maintenance', { on: true });
    const data = (await (await fetch(`${base}/api/admin/overview`, { headers: { Cookie: cookieFor(true) } })).json()) as { announcement: string; maintenance: boolean };
    expect(data.announcement).toBe('Heute 20 Uhr Spieleabend!');
    expect(data.maintenance).toBe(true);
  });
});

describe('Statistik', () => {
  it('zählt Spiele, Siege und Rekorde pro Konto', () => {
    const store = new Store(mkdtempSync(join(tmpdir(), 'shg-')));
    store.record('fondue', [
      { userId: 'a', name: 'Anna', rank: 1, raw: 420, points: 10 },
      { userId: 'b', name: 'Beni', rank: 2, raw: 300, points: 7 },
    ]);
    store.record('fondue', [{ userId: 'a', name: 'Anna', rank: 2, raw: 500, points: 7 }]);
    const anna = store.user('a')!;
    expect(anna.played).toBe(2);
    expect(anna.wins).toBe(1);
    expect(anna.points).toBe(17);
    expect(anna.games.fondue.best).toBe(500);
    expect(store.top()[0].id).toBe('a');
    store.flush();
    store.deleteUser('a');
    expect(store.user('a')).toBeNull();
  });
});
