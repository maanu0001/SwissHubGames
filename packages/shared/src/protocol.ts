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
  avatar: string;
  /** Hat die laufende Runde verlassen und kann wieder beitreten. */
  left: boolean;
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
  avatar?: string;
}

export interface RoundResult {
  gameId: string;
  gameName: string;
  rows: { playerId: PlayerId; name: string; color: string; avatar: string; raw: number; rank: number; points: number }[];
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

export interface Profile {
  name: string;
  avatar?: string;
  color?: string;
}

/** Antwort auf `room:peek`: Gibt es meinen alten Platz noch? */
export interface PeekResponse {
  name: string;
  phase: RoomPhase;
  /** Spiel, das gerade läuft. */
  gameName: string | null;
  /** Ich war in diesem laufenden Spiel und kann direkt weiterspielen. */
  inRunningGame: boolean;
  players: number;
}

export interface ClientToServer {
  'room:create': (payload: Profile, ack: Ack<JoinResponse>) => void;
  'room:join': (payload: Profile & { code: string }, ack: Ack<JoinResponse>) => void;
  'room:resume': (payload: { code: string; token: string }, ack: Ack<JoinResponse>) => void;
  'room:peek': (payload: { code: string; token: string }, ack: Ack<PeekResponse>) => void;
  'room:leave': () => void;
  'player:profile': (payload: { avatar?: string; color?: string }, ack?: Ack) => void;
  'lobby:select': (payload: { gameId: string }, ack?: Ack) => void;
  'lobby:settings': (payload: { settings: Settings }, ack?: Ack) => void;
  'lobby:start': (ack?: Ack) => void;
  'host:kick': (payload: { playerId: PlayerId }, ack?: Ack) => void;
  'host:transfer': (payload: { playerId: PlayerId }, ack?: Ack) => void;
  'host:abort': (ack?: Ack) => void;
  'host:lobby': (ack?: Ack) => void;
  'host:resetScores': (ack?: Ack) => void;
  'game:action': (payload: { action: unknown }) => void;
  /** Häufige Eingaben für Echtzeit-Spiele (eigenes Rate-Limit). */
  'game:input': (payload: { input: unknown }) => void;
  'chat:send': (payload: { text: string }, ack?: Ack) => void;
}

export interface ServerToClient {
  'room:state': (state: RoomView) => void;
  'room:closed': (payload: { reason: string }) => void;
  'notice': (payload: { text: string; tone?: 'info' | 'warn' }) => void;
  /** Echtzeit-Daten des laufenden Spiels. */
  'game:frame': (payload: { gameId: string; frame: unknown }) => void;
  /** Gesperrt: Verbindung wird getrennt. */
  'blocked': (payload: { reason: string }) => void;
}

/** Antwort auf GET /api/catalog. */
export interface PublicInfo {
  /** IDs der eingeschalteten Spiele (Adminbereich). */
  enabled: string[];
  announcement: string;
  maintenance: boolean;
  /** Discord-Anmeldung eingerichtet? */
  login: boolean;
}

/** Abendpunkte nach Rang: Platz 1 = 10 Punkte. */
export const RANK_POINTS = [10, 7, 5, 3, 2];
export const RANK_POINTS_REST = 1;

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}
