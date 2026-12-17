import { afterEach, describe, expect, it, vi } from 'vitest';
import { GAMES } from '../../../games/index.ts';
import { Room } from './room.ts';

function makeRoom() {
  const removed: string[] = [];
  const room = new Room('ABCDE', GAMES, { changed: () => {}, removed: (_r, p) => removed.push(p.name) });
  return { room, removed };
}

describe('Raum: Avatare, Verlassen und Wieder beitreten', () => {
  afterEach(() => vi.useRealTimers());

  it('nimmt nur gültige Avatare an', () => {
    const { room } = makeRoom();
    const a = room.addPlayer('Manu', 'fuchs');
    expect(a.ok && a.player.avatar).toBe('fuchs');
    const b = room.addPlayer('Lea', '<script>');
    expect(b.ok && b.player.avatar).not.toBe('<script>');
    if (!a.ok) return;
    expect(room.updateProfile(a.player.id, { avatar: 'pizza' }).ok).toBe(true);
    expect(room.updateProfile(a.player.id, { avatar: 'nope' }).ok).toBe(false);
    expect(room.updateProfile(a.player.id, { color: 'red' }).ok).toBe(false);
  });

  it('hält den Platz in einer laufenden Runde frei und lässt wieder beitreten', () => {
    vi.useFakeTimers();
    const { room } = makeRoom();
    const host = room.addPlayer('Host');
    const lea = room.addPlayer('Lea');
    if (!host.ok || !lea.ok) throw new Error();
    room.selectGame(host.player.id, 'quizli');
    expect(room.start(host.player.id).ok).toBe(true);

    room.leave(lea.player.id);
    const p = room.players.get(lea.player.id)!;
    expect(p.left).toBe(true);
    expect(room.isParticipant(lea.player.id)).toBe(true);
    expect(room.peek(lea.player.token)).toMatchObject({ inRunningGame: true, gameName: 'Quizli' });

    const back = room.resume(lea.player.token);
    expect(back.ok).toBe(true);
    expect(room.players.get(lea.player.id)!.left).toBe(false);
    expect(room.players.get(lea.player.id)!.connected).toBe(true);
    room.dispose();
  });

  it('merkt sich Plätze in der Lobby samt Abendpunkten', () => {
    const { room } = makeRoom();
    const host = room.addPlayer('Host');
    const lea = room.addPlayer('Lea');
    if (!host.ok || !lea.ok) throw new Error();
    lea.player.score = 17;
    room.leave(lea.player.id);
    expect(room.players.has(lea.player.id)).toBe(false);
    expect(room.peek(lea.player.token)).toMatchObject({ inRunningGame: false, name: 'Lea' });
    const back = room.resume(lea.player.token);
    expect(back.ok && back.player.score).toBe(17);
    expect(room.players.has(lea.player.id)).toBe(true);
  });

  it('gibt den Host ab, wenn der Host die Runde verlässt', () => {
    vi.useFakeTimers();
    const { room } = makeRoom();
    const host = room.addPlayer('Host');
    const lea = room.addPlayer('Lea');
    if (!host.ok || !lea.ok) throw new Error();
    room.selectGame(host.player.id, 'quizli');
    room.start(host.player.id);
    room.leave(host.player.id);
    expect(room.hostId).toBe(lea.player.id);
    room.dispose();
  });

  it('gekickte Personen können nicht zurück', () => {
    const { room } = makeRoom();
    const host = room.addPlayer('Host');
    const lea = room.addPlayer('Lea');
    if (!host.ok || !lea.ok) throw new Error();
    room.remove(lea.player.id, 'gekickt');
    expect(room.resume(lea.player.token).ok).toBe(false);
  });
});
