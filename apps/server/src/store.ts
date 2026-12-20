import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Kleiner, dateibasierter Speicher für das, was einen Neustart überleben
 * soll: Einstellungen aus dem Adminbereich, IP-Sperren und die Statistiken
 * der mit Discord angemeldeten Spieler. Bewusst ohne Datenbank – eine
 * JSON-Datei pro Thema im Ordner `DATA_DIR` (Docker: Volume `./data`).
 *
 * Schreiben passiert gebündelt und atomar (erst .tmp, dann umbenennen).
 */

export interface Ban {
  /** IP-Adresse oder `discord:<id>`. */
  key: string;
  reason: string;
  /** Name, unter dem die Person zuletzt gesehen wurde. */
  label: string;
  by: string;
  at: number;
  /** `null` = für immer. */
  until: number | null;
}

export interface AuditEntry {
  at: number;
  by: string;
  text: string;
}

export interface AdminConfig {
  /** Spiel-ID → an/aus (überschreibt `meta.enabled`). */
  games: Record<string, boolean>;
  bans: Ban[];
  /** Hinweis oben auf der Startseite, leer = keiner. */
  announcement: string;
  /** Wartung: keine neuen Räume. */
  maintenance: boolean;
  /** Admin-Protokoll (neueste zuletzt). */
  audit: AuditEntry[];
}

export interface GameStat {
  played: number;
  wins: number;
  /** Beste Rohpunktzahl im Spiel (Masse, Länge, Punkte …). */
  best: number;
  /** Summe der Abendpunkte. */
  points: number;
  last: number;
}

export interface UserStats {
  id: string;
  name: string;
  avatar: string | null;
  /** Selbst gebauter Spiel-Avatar (`av.…`) oder Figur-ID. */
  look?: string | null;
  firstSeen: number;
  lastSeen: number;
  played: number;
  wins: number;
  points: number;
  games: Record<string, GameStat>;
}

export interface StatsFile {
  users: Record<string, UserStats>;
}

const AUDIT_MAX = 300;

class JsonFile<T> {
  private timer: NodeJS.Timeout | null = null;
  data: T;

  constructor(
    private path: string,
    fallback: T,
  ) {
    this.data = fallback;
    try {
      if (existsSync(path)) this.data = { ...fallback, ...JSON.parse(readFileSync(path, 'utf8')) };
    } catch (error) {
      console.error(`[store] ${path} ist beschädigt – starte leer.`, error);
    }
  }

  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 1000);
    this.timer.unref?.();
  }

  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    try {
      const tmp = `${this.path}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.data, null, 1));
      renameSync(tmp, this.path);
    } catch (error) {
      console.error(`[store] ${this.path} konnte nicht gespeichert werden.`, error);
    }
  }
}

export class Store {
  readonly config: JsonFile<AdminConfig>;
  readonly stats: JsonFile<StatsFile>;

  constructor(dir: string) {
    const full = resolve(dir);
    try {
      mkdirSync(full, { recursive: true });
    } catch (error) {
      console.error(`[store] Ordner ${full} fehlt und lässt sich nicht anlegen.`, error);
    }
    this.config = new JsonFile<AdminConfig>(resolve(full, 'config.json'), { games: {}, bans: [], announcement: '', maintenance: false, audit: [] });
    this.stats = new JsonFile<StatsFile>(resolve(full, 'stats.json'), { users: {} });
  }

  flush() {
    this.config.flush();
    this.stats.flush();
  }

  audit(by: string, text: string) {
    const list = this.config.data.audit;
    list.push({ at: Date.now(), by, text });
    if (list.length > AUDIT_MAX) list.splice(0, list.length - AUDIT_MAX);
    this.config.save();
  }

  // ----------------------------------------------------------------- Sperren

  activeBans(now = Date.now()) {
    const before = this.config.data.bans.length;
    this.config.data.bans = this.config.data.bans.filter((b) => b.until === null || b.until > now);
    if (this.config.data.bans.length !== before) this.config.save();
    return this.config.data.bans;
  }

  /** Gesperrt? Prüft IP und (falls angemeldet) das Discord-Konto. */
  banFor(ip: string, discordId?: string | null): Ban | null {
    const keys = [normalizeIp(ip)];
    if (discordId) keys.push(`discord:${discordId}`);
    return this.activeBans().find((b) => keys.includes(b.key)) ?? null;
  }

  ban(entry: Omit<Ban, 'at'>) {
    const key = entry.key.startsWith('discord:') ? entry.key : normalizeIp(entry.key);
    this.config.data.bans = this.config.data.bans.filter((b) => b.key !== key);
    this.config.data.bans.push({ ...entry, key, at: Date.now() });
    this.config.save();
  }

  unban(key: string) {
    const before = this.config.data.bans.length;
    this.config.data.bans = this.config.data.bans.filter((b) => b.key !== key);
    this.config.save();
    return this.config.data.bans.length !== before;
  }

  // ----------------------------------------------------------------- Statistik

  touchUser(id: string, name: string, avatar: string | null) {
    const users = this.stats.data.users;
    const now = Date.now();
    const u = (users[id] ??= { id, name, avatar, firstSeen: now, lastSeen: now, played: 0, wins: 0, points: 0, games: {} });
    u.name = name;
    u.avatar = avatar;
    u.lastSeen = now;
    this.stats.save();
    return u;
  }

  /**
   * Ein Spiel ist vorbei: Zeile pro angemeldetem Spieler eintragen.
   * `opponents`: Anzahl Mitspieler insgesamt – allein gibt es keinen Sieg.
   */
  record(gameId: string, rows: { userId: string; name: string; rank: number; raw: number; points: number }[], opponents = 2) {
    const now = Date.now();
    for (const r of rows) {
      const u = this.touchUser(r.userId, r.name, this.stats.data.users[r.userId]?.avatar ?? null);
      const g = (u.games[gameId] ??= { played: 0, wins: 0, best: 0, points: 0, last: 0 });
      g.played += 1;
      g.points += r.points;
      g.best = Math.max(g.best, r.raw);
      g.last = now;
      u.played += 1;
      u.points += r.points;
      if (r.rank === 1 && opponents > 1) {
        g.wins += 1;
        u.wins += 1;
      }
    }
    this.stats.save();
  }

  setLook(id: string, look: string | null) {
    const u = this.stats.data.users[id];
    if (!u) return false;
    u.look = look;
    this.stats.save();
    return true;
  }

  user(id: string): UserStats | null {
    return this.stats.data.users[id] ?? null;
  }

  top(limit = 20) {
    return Object.values(this.stats.data.users)
      .sort((a, b) => b.points - a.points || b.wins - a.wins)
      .slice(0, limit);
  }

  deleteUser(id: string) {
    delete this.stats.data.users[id];
    this.stats.save();
  }
}

/** `::ffff:1.2.3.4` und `1.2.3.4` sind dieselbe Adresse. */
export function normalizeIp(ip: string) {
  const trimmed = ip.trim().toLowerCase();
  return trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
}
