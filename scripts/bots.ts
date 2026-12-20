/**
 * Bot-Durchlauf: startet Räume mit Bots, die echte Partien spielen.
 * Taugt als Integrationstest und als kleiner Lasttest.
 *
 *   npx tsx scripts/bots.ts                         # 1 Raum, 8 Bots, alle Spiele
 *   npx tsx scripts/bots.ts --rooms 20 --bots 10    # Lasttest
 *   npx tsx scripts/bots.ts --url http://localhost:3001 --game werwolf
 *   npx tsx scripts/bots.ts --bots 4 --game quizle,fondue
 */
import { Bot } from './bot.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);
const URL = args.get('url') ?? 'http://localhost:3001';
const ROOMS = Number(args.get('rooms') ?? 1);
const BOTS = Number(args.get('bots') ?? 8);
const ONLY = args.get('game');

function ack<T>(fn: (cb: (r: any) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => fn((r) => (r.ok ? resolve(r) : reject(new Error(r.error)))));
}

async function runRoom(n: number) {
  const host = new Bot('Host', URL);
  const res = await ack<{ code: string }>((cb) => host.socket.emit('room:create', { name: `Host${n}` }, cb));
  const bots = [host];
  for (let i = 1; i < BOTS; i++) {
    const b = new Bot(`Bot${i}`, URL);
    await ack((cb) => b.socket.emit('room:join', { code: res.code, name: `Bot ${i}` }, cb));
    bots.push(b);
  }
  await host.until((s) => s.players.length === BOTS && s.players.every((p) => p.connected));

  const games = (ONLY ? ONLY.split(',') : ['spion', 'zack', 'tipp-rennen', 'schlaengle', 'quizle', 'fondue', 'chribble', 'stadt-land-fluss', 'werwolf']) as string[];
  for (const gameId of games) {
    const t0 = Date.now();
    host.socket.emit('lobby:select', { gameId });
    await host.until((s) => s.selectedGameId === gameId);
    if (gameId === 'stadt-land-fluss') host.socket.emit('lobby:settings', { settings: { rounds: 2, roundSeconds: 30, reviewSeconds: 20 } });
    if (gameId === 'werwolf') host.socket.emit('lobby:settings', { settings: { nightSeconds: 20, daySeconds: 60 } });
    if (gameId === 'chribble') host.socket.emit('lobby:settings', { settings: { rounds: 1, drawSeconds: 40 } });
    if (gameId === 'fondue') host.socket.emit('lobby:settings', { settings: { minutes: 1, bots: 3 } });
    if (gameId === 'zack') host.socket.emit('lobby:settings', { settings: { rounds: 5 } });
    if (gameId === 'tipp-rennen') host.socket.emit('lobby:settings', { settings: { rounds: 1, seconds: 30 } });
    if (gameId === 'gumpi' || gameId === 'turmli' || gameId === 'schlaengle') host.socket.emit('lobby:settings', { settings: { minutes: 1 } });
    if (gameId === 'spion') host.socket.emit('lobby:settings', { settings: { rounds: 1, clueSeconds: 10, voteSeconds: 30 } });
    if (gameId === 'quizle') host.socket.emit('lobby:settings', { settings: { count: 5, seconds: 8 } });
    await new Promise((r) => setTimeout(r, 200));
    await ack((cb) => host.socket.emit('lobby:start', cb));
    const end = await host.until((s) => s.phase === 'results');
    const winner = end.lastResult?.rows[0];
    console.log(`Raum ${res.code}: ${end.lastResult?.gameName} fertig in ${Math.round((Date.now() - t0) / 1000)} s – Platz 1: ${winner?.name} (+${winner?.points})`);
    host.socket.emit('host:lobby');
    await host.until((s) => s.phase === 'lobby');
  }
  const final = host.state!;
  console.log(`Raum ${res.code}: Abend-Scoreboard`, final.players.map((p) => `${p.name}=${p.score}`).join(', '));
  bots.forEach((b) => b.socket.disconnect());
}

const start = Date.now();
await Promise.all(Array.from({ length: ROOMS }, (_, i) => runRoom(i + 1)));
console.log(`Fertig: ${ROOMS} Raum/Räume mit je ${BOTS} Bots in ${Math.round((Date.now() - start) / 1000)} s.`);
process.exit(0);
