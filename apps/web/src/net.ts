import { io, type Socket } from 'socket.io-client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ClientToServer, JoinResponse, RoomView, ServerToClient } from '@shared/protocol.ts';

export type AppSocket = Socket<ServerToClient, ClientToServer>;

export const socket: AppSocket = io({ autoConnect: true, transports: ['websocket', 'polling'] });

// ---------------------------------------------------------------------------
// Sitzung: bleibt im Browser, damit ein Reload an den gleichen Platz führt.
// ---------------------------------------------------------------------------

const SESSION_KEY = 'swisshub-gamenight:session';
const NAME_KEY = 'swisshub-gamenight:name';

interface Session {
  code: string;
  token: string;
  playerId: string;
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* privater Modus – dann eben ohne */
  }
}

export function loadSession(): Session | null {
  const raw = safeGet(SESSION_KEY);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    return typeof s?.code === 'string' && typeof s?.token === 'string' ? s : null;
  } catch {
    return null;
  }
}
export const saveSession = (s: Session | null) => safeSet(SESSION_KEY, s ? JSON.stringify(s) : null);
export const loadName = () => safeGet(NAME_KEY) ?? '';
export const saveName = (name: string) => safeSet(NAME_KEY, name);

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export interface Notice {
  id: number;
  text: string;
  tone: 'info' | 'warn';
}

interface Store {
  room: RoomView | null;
  /** Abstand zur Serveruhr in ms. */
  offset: number;
  connected: boolean;
  closed: string | null;
  notices: Notice[];
  resuming: boolean;
}

let state: Store = { room: null, offset: 0, connected: socket.connected, closed: null, notices: [], resuming: false };
const listeners = new Set<() => void>();
function set(patch: Partial<Store>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function useStore(): Store {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

let noticeId = 0;
export function notify(text: string, tone: Notice['tone'] = 'info') {
  const notice = { id: ++noticeId, text, tone };
  set({ notices: [...state.notices, notice].slice(-3) });
  setTimeout(() => set({ notices: state.notices.filter((n) => n.id !== notice.id) }), 4200);
}

socket.on('room:state', (room) => {
  set({ room, offset: room.serverNow - Date.now(), closed: null });
  if (location.pathname !== `/r/${room.code}`) history.replaceState(null, '', `/r/${room.code}`);
});
socket.on('room:closed', ({ reason }) => {
  saveSession(null);
  set({ room: null, closed: reason });
  history.replaceState(null, '', '/');
});
socket.on('notice', ({ text, tone }) => notify(text, tone));
socket.on('connect', () => {
  set({ connected: true });
  const session = loadSession();
  if (session) resume(session);
});
socket.on('disconnect', () => set({ connected: false }));

function resume(session: Session) {
  set({ resuming: true });
  socket.emit('room:resume', { code: session.code, token: session.token }, (res) => {
    set({ resuming: false });
    if (!res.ok) {
      saveSession(null);
      set({ room: null });
    }
  });
}

// Beim ersten Laden: Sitzung nur fortsetzen, wenn die Adresse dazu passt.
{
  const match = location.pathname.match(/^\/r\/([A-Za-z0-9]{5})/);
  const session = loadSession();
  if (session && match && match[1].toUpperCase() !== session.code) saveSession(null);
  if (session && !match && location.pathname !== '/') saveSession(null);
  if (loadSession()) set({ resuming: true });
}

function handleJoin(res: Parameters<Parameters<ClientToServer['room:join']>[1]>[0]): string | null {
  if (!res.ok) return res.error;
  const { code, token, playerId } = res as JoinResponse & { ok: true };
  saveSession({ code, token, playerId });
  return null;
}

export function createRoom(name: string): Promise<string | null> {
  saveName(name);
  return new Promise((resolve) => socket.emit('room:create', { name }, (res) => resolve(handleJoin(res))));
}

export function joinRoom(code: string, name: string): Promise<string | null> {
  saveName(name);
  return new Promise((resolve) => socket.emit('room:join', { code, name }, (res) => resolve(handleJoin(res))));
}

export function leaveRoom() {
  socket.emit('room:leave');
  saveSession(null);
  set({ room: null, closed: null });
  history.replaceState(null, '', '/');
}

/** Host- und Lobby-Befehle mit Fehlermeldung als Toast. */
export function command(event: 'lobby:start' | 'host:abort' | 'host:lobby' | 'host:resetScores'): void;
export function command(event: 'lobby:select', payload: { gameId: string }): void;
export function command(event: 'lobby:settings', payload: { settings: Record<string, unknown> }): void;
export function command(event: 'host:kick' | 'host:transfer', payload: { playerId: string }): void;
export function command(event: string, payload?: unknown) {
  const ack = (res: { ok: boolean; error?: string }) => {
    if (!res.ok && res.error) notify(res.error, 'warn');
  };
  if (payload === undefined) (socket.emit as any)(event, ack);
  else (socket.emit as any)(event, payload, ack);
}

export function sendAction(action: unknown) {
  socket.emit('game:action', { action });
}

export function sendChat(text: string): Promise<string | null> {
  return new Promise((resolve) => socket.emit('chat:send', { text }, (res) => resolve(res.ok ? null : res.error)));
}

/** Serverzeit, aktualisiert alle `interval` ms. */
export function useServerNow(interval = 250): number {
  const { offset } = useStore();
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offset), interval);
    setNow(Date.now() + offset);
    return () => clearInterval(id);
  }, [offset, interval]);
  return now;
}
