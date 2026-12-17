/**
 * GameModule-Schnittstelle
 * ========================
 * Jedes Spiel im Magazin erfüllt diese Schnittstelle. Der Kern kümmert sich um
 * Räume, Verbindungen, Timer, Chat und Scoreboard – ein Modul enthält nur
 * Regeln (Server) und Ansicht (Client).
 *
 * Regeln für jedes Modul:
 * - Jede Aktion in `onAction` prüfen. Ungültiges wird ignoriert, nie vertraut.
 * - Geheimes verlässt den Server nur über `view` – und dort nur für die,
 *   die es sehen dürfen.
 * - Zustand ist ein einfaches, serialisierbares Objekt.
 * - Kein eigener Netzwerk-Code: Zeit und Zufall nur über `ctx`.
 */

export type PlayerId = string;

export interface GameMeta {
  /** Eindeutige ID, auch Ordnername unter `games/`. */
  id: string;
  name: string;
  /** Ein Satz fürs Magazin. */
  tagline: string;
  description: string;
  minPlayers: number;
  maxPlayers: number;
  /** Ungefähre Dauer in Minuten. */
  durationMin: number;
  version: string;
  /** Ausblenden, ohne das Modul zu löschen. */
  enabled: boolean;
  /** Akzentfarbe der Magazin-Karte (CSS-Farbe). */
  accent: string;
  tags: string[];
}

export type SettingField =
  | { key: string; label: string; type: 'number'; min: number; max: number; step?: number; unit?: string; hint?: string }
  | { key: string; label: string; type: 'toggle'; hint?: string }
  | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; hint?: string }
  | { key: string; label: string; type: 'tags'; suggestions: string[]; maxItems: number; hint?: string };

export type Settings = Record<string, unknown>;

export interface GamePlayer {
  id: PlayerId;
  name: string;
  color: string;
  /** Avatar-ID aus `AVATARS` (siehe avatars.ts). */
  avatar: string;
}

/** Werkzeuge, die der Kern jedem Spiel zur Verfügung stellt. */
export interface GameContext {
  /** Startet (oder ersetzt) einen Timer. Gibt die Endzeit in ms zurück. */
  setTimer(id: string, ms: number): number;
  clearTimer(id: string): void;
  now(): number;
  /** Zufallszahl 0 ≤ x < 1 – im Test deterministisch. */
  random(): number;
  /** Systemnachricht in den Raum-Chat. */
  announce(text: string): void;
  /**
   * Fordert eine volle Ansicht für alle an. Nur in `onTick` und `onInput`
   * nötig – nach `onAction` und `onTimer` sendet der Kern ohnehin neu.
   */
  refresh(): void;
}

export interface ChatPolicy {
  /** Kanal, in den dieser Spieler schreibt – `null` = gesperrt. */
  write: string | null;
  /** Kanäle, die dieser Spieler lesen darf. */
  read: string[];
  /** Hinweis im Chatfeld, z. B. «Nur Werwölfe lesen mit». */
  hint?: string;
}

export interface GameResult {
  playerId: PlayerId;
  /** Spielinterne Punkte – der Kern rechnet sie in Abendpunkte um. */
  points: number;
}

export interface GameModule<State = any> {
  meta: GameMeta;
  settingsFields: SettingField[];
  defaultSettings: Settings;

  setup(ctx: GameContext, players: GamePlayer[], settings: Settings): State;
  onAction(ctx: GameContext, state: State, playerId: PlayerId, action: unknown): void;
  onTimer?(ctx: GameContext, state: State, timerId: string): void;
  onPlayerLeave?(ctx: GameContext, state: State, playerId: PlayerId): void;
  onPlayerReturn?(ctx: GameContext, state: State, playerId: PlayerId): void;

  /** Nur das, was dieser Spieler sehen darf. `null` = Zuschauer. */
  view(state: State, playerId: PlayerId | null): unknown;

  // --- Echtzeit (optional) -------------------------------------------
  // Für Spiele mit Bewegung oder Zeichnen. `onInput` und `onTick` lösen
  // keine volle Ansicht aus; Änderungen gehen über `frame` an die Browser.

  /** Takt in ms, z. B. 50 für 20 Bilder pro Sekunde. */
  tickMs?: number;
  onTick?(ctx: GameContext, state: State, dtMs: number): void;
  /** Häufige, kleine Eingaben (Steuern, Striche). */
  onInput?(ctx: GameContext, state: State, playerId: PlayerId, input: unknown): void;
  /** Daten für diesen Takt und Spieler. `null` = nichts senden. */
  frame?(state: State, playerId: PlayerId | null): unknown;
  chat?(state: State, playerId: PlayerId | null): ChatPolicy;
  isOver(state: State): boolean;
  results(state: State): GameResult[];
}

/** Liest eine Zahl aus den Einstellungen und begrenzt sie. */
export function numberSetting(settings: Settings, key: string, fallback: number, min: number, max: number): number {
  const raw = Number(settings[key]);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.round(raw)));
}

export function boolSetting(settings: Settings, key: string, fallback: boolean): boolean {
  const raw = settings[key];
  return typeof raw === 'boolean' ? raw : fallback;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
