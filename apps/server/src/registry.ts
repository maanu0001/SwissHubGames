import { randomInt } from 'node:crypto';
import type { GameModule, PlayerId } from '../../../packages/shared/src/game-sdk.ts';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../../packages/shared/src/protocol.ts';
import type { RoundResult } from '../../../packages/shared/src/protocol.ts';
import { Room, type PlayerRecord } from './room.ts';

export const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 500);
/** Räume ohne verbundene Spieler verfallen nach dieser Zeit. */
export const EMPTY_ROOM_TTL_MS = 10 * 60_000;

interface Output {
  broadcast(room: Room): void;
  removed(room: Room, player: PlayerRecord, reason: string): void;
  frame(room: Room): void;
  finished?(room: Room, result: RoundResult): void;
}

export class RoomRegistry {
  private rooms = new Map<string, Room>();
  private sockets = new Map<PlayerId, string>();
  private pending = new Set<Room>();

  constructor(
    private catalog: GameModule[],
    private out: Output,
  ) {
    setInterval(() => this.sweep(), 60_000).unref();
  }

  get roomCount() {
    return this.rooms.size;
  }

  get playerCount() {
    let n = 0;
    for (const r of this.rooms.values()) n += r.connectedCount;
    return n;
  }

  get(code: string) {
    return this.rooms.get(code);
  }

  all() {
    return [...this.rooms.values()];
  }

  create(): Room | null {
    if (this.rooms.size >= MAX_ROOMS) return null;
    let code = '';
    do {
      code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, this.catalog, {
      changed: (r) => this.schedule(r),
      removed: (r, player, reason) => this.out.removed(r, player, reason),
      frame: (r) => this.out.frame(r),
      finished: (r, result) => this.out.finished?.(r, result),
    });
    this.rooms.set(code, room);
    return room;
  }

  delete(code: string) {
    const room = this.rooms.get(code);
    if (!room) return;
    for (const id of room.players.keys()) this.sockets.delete(id);
    room.dispose();
    this.rooms.delete(code);
    this.pending.delete(room);
  }

  /** Sammelt Änderungen und sendet einmal pro Durchlauf – schont das Netz. */
  private schedule(room: Room) {
    if (this.pending.has(room)) return;
    this.pending.add(room);
    setImmediate(() => {
      this.pending.delete(room);
      if (this.rooms.get(room.code) === room) this.out.broadcast(room);
    });
  }

  bind(playerId: PlayerId, socketId: string): string | undefined {
    const previous = this.sockets.get(playerId);
    this.sockets.set(playerId, socketId);
    return previous;
  }

  unbind(playerId: PlayerId) {
    this.sockets.delete(playerId);
  }

  socketOf(playerId: PlayerId) {
    return this.sockets.get(playerId);
  }

  /** Socket ist weg – Spieler bleibt reserviert, bis die Frist abläuft. */
  detach(room: Room, playerId: PlayerId, socketId: string) {
    if (this.sockets.get(playerId) !== socketId) return;
    this.sockets.delete(playerId);
    const player = room.players.get(playerId);
    if (player) room.disconnect(player);
  }

  /** Leere Räume sofort schliessen – ausser jemand kann noch «Wieder beitreten». */
  cleanup(room: Room) {
    if (room.players.size === 0 && room.departed.size === 0) this.delete(room.code);
  }

  private sweep() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      const empty = room.players.size === 0 && room.departed.size === 0;
      if (empty || (room.connectedCount === 0 && now - room.lastActivity > EMPTY_ROOM_TTL_MS)) {
        this.delete(room.code);
      }
    }
  }
}
