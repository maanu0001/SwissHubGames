import { io, type Socket } from 'socket.io-client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ClientToServer, JoinResponse, PeekResponse, RoomView, ServerToClient } from '@shared/protocol.ts';
import { AVATARS, isAvatar, isPlayerColor } from '@shared/avatars.ts';
import type { FrameSource } from '@games/client-sdk.ts';

export type AppSocket = Socket<ServerToClient, ClientToServer>;

export const socket: AppSocket = io({ autoConnect: true, transports: ['websocket', 'polling'] });

// ---------------------------------------------------------------------------
// Sitzung: bleibt im Browser, damit ein Reload an den gleichen Platz führt.
// ---------------------------------------------------------------------------

const SESSION_KEY = 'swisshub-gamenight:session';
const NAME_KEY = 'swisshub-gamenight:name';
const AVATAR_KEY = 'swisshub-gamenight:avatar';
const COLOR_KEY = 'swisshub-gamenight:color';
const LAST_KEY = 'swisshub-gamenight:last';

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

export function loadAvatar(): string {
  const saved = safeGet(AVATAR_KEY);
  if (isAvatar(saved)) return saved;
  const pick = AVATARS[Math.floor(Math.random() * AVATARS.length)].id;
  safeSet(AVATAR_KEY, pick);
  return pick;
}
export const saveAvatar = (id: string) => safeSet(AVATAR_KEY, id);
export function loadColor(): string | undefined {
  const c = safeGet(COLOR_KEY);
  return isPlayerColor(c) ? c : undefined;
}
export const saveColor = (c: string) => safeSet(COLOR_KEY, c);

/** Zuletzt verlassener Raum – für «Wieder beitreten». */
export interface LastRoom {
  code: string;
  token: string;
  at: number;
}
export function loadLastRoom(): LastRoom | null {
  try {
    const v = JSON.parse(safeGet(LAST_KEY) ?? 'null');
    // Nach 3 Stunden ist der Abend sowieso vorbei.
    if (typeof v?.code === 'string' && typeof v?.token === 'string' && Date.now() - v.at < 3 * 3600_000) return v;
  } catch {
    /* egal */
  }
  return null;
}
export const saveLastRoom = (v: LastRoom | null) => safeSet(LAST_KEY, v ? JSON.stringify(v) : null);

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
  const session = loadSession();
  // Verbindung verloren: Platz ist gemerkt, also «Wieder beitreten» anbieten.
  if (session && /Verbindung/.test(reason)) saveLastRoom({ code: session.code, token: session.token, at: Date.now() });
  saveSession(null);
  set({ room: null, closed: reason });
  history.replaceState(null, '', '/');
});
socket.on('notice', ({ text, tone }) => notify(text, tone));
socket.on('blocked', ({ reason }) => {
  saveSession(null);
  saveLastRoom(null);
  // Nicht endlos neu verbinden – die Sperre gilt ja weiter.
  socket.io.opts.reconnection = false;
  set({ room: null, closed: reason, resuming: false });
  if (location.pathname.startsWith('/r/')) history.replaceState(null, '', '/');
});

// ---------------------------------------------------------------------------
// Echtzeit-Frames: eigener Kanal, damit nicht die ganze App neu zeichnet.
// ---------------------------------------------------------------------------

let lastFrame: { gameId: string; frame: unknown } | null = null;
const frameListeners = new Set<(frame: unknown) => void>();
socket.on('game:frame', (payload) => {
  lastFrame = payload;
  frameListeners.forEach((l) => l(payload.frame));
});

export const frames: FrameSource = {
  get: () => (lastFrame && state.room?.game?.id === lastFrame.gameId ? lastFrame.frame : null),
  subscribe(cb) {
    frameListeners.add(cb);
    return () => frameListeners.delete(cb);
  },
};

export function sendInput(input: unknown) {
  if (socket.connected) socket.volatile.emit('game:input', { input });
}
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

/** Fragt, ob der alte Platz noch existiert. */
export function peekLastRoom(last: LastRoom): Promise<PeekResponse | null> {
  return new Promise((resolve) => {
    const done = () =>
      socket.emit('room:peek', { code: last.code, token: last.token }, (res) => {
        if (!res.ok) saveLastRoom(null);
        resolve(res.ok ? (res as PeekResponse & { ok: true }) : null);
      });
    if (socket.connected) done();
    else socket.once('connect', done);
  });
}

/** «Wieder beitreten»: setzt den gemerkten Platz fort. */
export function rejoin(last: LastRoom): Promise<string | null> {
  return new Promise((resolve) => {
    socket.emit('room:resume', { code: last.code, token: last.token }, (res) => {
      if (!res.ok) {
        saveLastRoom(null);
        return resolve(res.error);
      }
      saveLastRoom(null);
      resolve(handleJoin(res));
    });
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

export function createRoom(name: string, avatar: string, color?: string): Promise<string | null> {
  saveName(name);
  saveAvatar(avatar);
  return new Promise((resolve) => socket.emit('room:create', { name, avatar, color }, (res) => resolve(handleJoin(res))));
}

/** Sofort spielen: eigener Raum, Spiel gewählt und gestartet. Freunde können per Code dazukommen. */
export async function playNow(gameId: string, name: string, avatar: string, color?: string): Promise<string | null> {
  const err = await createRoom(name, avatar, color);
  if (err) return err;
  const step = (event: 'lobby:select' | 'lobby:start', payload?: unknown) =>
    new Promise<string | null>((resolve) => {
      const ack = (res: { ok: boolean; error?: string }) => resolve(res.ok ? null : (res.error ?? 'Das hat nicht geklappt.'));
      if (payload === undefined) (socket.emit as any)(event, ack);
      else (socket.emit as any)(event, payload, ack);
    });
  return (await step('lobby:select', { gameId })) ?? (await step('lobby:start'));
}

export function joinRoom(code: string, name: string, avatar: string, color?: string): Promise<string | null> {
  saveName(name);
  saveAvatar(avatar);
  return new Promise((resolve) => socket.emit('room:join', { code, name, avatar, color }, (res) => resolve(handleJoin(res))));
}

export function updateProfile(patch: { avatar?: string; color?: string }) {
  if (patch.avatar) saveAvatar(patch.avatar);
  if (patch.color) saveColor(patch.color);
  socket.emit('player:profile', patch, (res) => {
    if (!res.ok) notify(res.error, 'warn');
  });
}

export function leaveRoom() {
  socket.emit('room:leave');
  const session = loadSession();
  if (session) saveLastRoom({ code: session.code, token: session.token, at: Date.now() });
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
