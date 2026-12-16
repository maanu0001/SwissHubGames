import type { GameMeta, PlayerId, SettingField, Settings } from './game-sdk.ts';

/** Zeichen für Raumcodes – ohne Verwechslungsgefahr (0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

export const LIMITS = {
  nameMin: 1,
  nameMax: 20,
  chatMax: 240,
  playersPerRoom: 24,
  chatHistory: 80,
} as const;

export type RoomPhase = 'lobby' | 'playing' | 'results';

export interface PlayerView {
  id: PlayerId;
  name: string;
  color: string;
  isHost: boolean;
  connected: boolean;
  /** Ist während des laufenden Spiels nur Zuschauer (z. B. Nachzügler). */
  spectator: boolean;
  /** Abendpunkte über alle Spiele. */
  score: number;
  joinedAt: number;
}

export interface CatalogEntry {
  meta: GameMeta;
  settingsFields: SettingField[];
  defaultSettings: Settings;
}

export interface ChatMessage {
  id: string;
  ts: number;
  channel: string;
  text: string;
  /** Fehlt bei Systemnachrichten. */
  playerId?: PlayerId;
  name?: string;
  color?: string;
}

export interface RoundResult {
  gameId: string;
  gameName: string;
  rows: { playerId: PlayerId; name: string; color: string; raw: number; rank: number; points: number }[];
}

export interface RoomView {
  code: string;
  serverNow: number;
  me: { id: PlayerId; isHost: boolean; spectator: boolean };
  phase: RoomPhase;
  players: PlayerView[];
  catalog: CatalogEntry[];
  selectedGameId: string | null;
  settings: Settings;
  /** Wird pro Spieler von `view` erzeugt. */
  game: { id: string; view: unknown } | null;
  lastResult: RoundResult | null;
  history: { gameId: string; gameName: string }[];
  chat: { canWrite: boolean; hint?: string; messages: ChatMessage[] };
}

export type Ack<T = {}> = (response: ({ ok: true } & T) | { ok: false; error: string }) => void;

export interface JoinResponse {
  code: string;
  token: string;
  playerId: PlayerId;
}

export interface ClientToServer {
  'room:create': (payload: { name: string }, ack: Ack<JoinResponse>) => void;
  'room:join': (payload: { code: string; name: string }, ack: Ack<JoinResponse>) => void;
  'room:resume': (payload: { code: string; token: string }, ack: Ack<JoinResponse>) => void;
  'room:leave': () => void;
  'lobby:select': (payload: { gameId: string }, ack?: Ack) => void;
  'lobby:settings': (payload: { settings: Settings }, ack?: Ack) => void;
  'lobby:start': (ack?: Ack) => void;
  'host:kick': (payload: { playerId: PlayerId }, ack?: Ack) => void;
  'host:transfer': (payload: { playerId: PlayerId }, ack?: Ack) => void;
  'host:abort': (ack?: Ack) => void;
  'host:lobby': (ack?: Ack) => void;
  'host:resetScores': (ack?: Ack) => void;
  'game:action': (payload: { action: unknown }) => void;
  'chat:send': (payload: { text: string }, ack?: Ack) => void;
}

export interface ServerToClient {
  'room:state': (state: RoomView) => void;
  'room:closed': (payload: { reason: string }) => void;
  'notice': (payload: { text: string; tone?: 'info' | 'warn' }) => void;
}

/** Abendpunkte nach Rang: Platz 1 = 10 Punkte. */
export const RANK_POINTS = [10, 7, 5, 3, 2];
export const RANK_POINTS_REST = 1;

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}
