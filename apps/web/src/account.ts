import { useEffect, useSyncExternalStore } from 'react';
import type { PublicInfo } from '@shared/protocol.ts';

/**
 * Freiwilliges Discord-Konto und öffentliche Infos (eingeschaltete Spiele,
 * Hinweis, Wartung). Ohne Anmeldung läuft alles wie bisher – es wird nur
 * nichts gespeichert.
 */

export interface AccountUser {
  id: string;
  name: string;
  avatar: string | null;
  admin: boolean;
}

export interface GameStat {
  played: number;
  wins: number;
  best: number;
  points: number;
  last: number;
}

export interface UserStats {
  played: number;
  wins: number;
  points: number;
  firstSeen: number;
  lastSeen?: number;
  /** Eigener Spiel-Avatar. */
  look?: string | null;
  games: Record<string, GameStat>;
}

interface AccountState {
  loaded: boolean;
  /** Discord-Anmeldung auf dem Server eingerichtet? */
  enabled: boolean;
  user: AccountUser | null;
  stats: UserStats | null;
  info: PublicInfo | null;
}

let state: AccountState = { loaded: false, enabled: false, user: null, stats: null, info: null };
const listeners = new Set<() => void>();
function set(patch: Partial<AccountState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export async function refreshAccount() {
  try {
    const [me, info] = await Promise.all([
      fetch('/auth/me', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/catalog').then((r) => (r.ok ? r.json() : null)),
    ]);
    set({ loaded: true, enabled: Boolean(me?.enabled), user: me?.user ?? null, stats: me?.stats ?? null, info: info ?? null });
  } catch {
    set({ loaded: true });
  }
}

let started = false;
export function useAccount(): AccountState {
  useEffect(() => {
    if (started) return;
    started = true;
    refreshAccount();
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function loginUrl(back = location.pathname) {
  return `/auth/discord?back=${encodeURIComponent(back.startsWith('/r/') ? '/' : back)}`;
}

/** POST mit Schutz gegen fremde Seiten (siehe Server). */
export async function post<T = { ok: boolean; error?: string }>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'swisshub' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  try {
    return (await res.json()) as T;
  } catch {
    return { ok: false, error: `Fehler ${res.status}` } as T;
  }
}

export async function logout() {
  await post('/auth/logout');
  // Neu verbinden, damit auch der Spielserver weiss, dass du abgemeldet bist.
  location.reload();
}

export async function forgetMe() {
  await post('/auth/forget');
  location.reload();
}
