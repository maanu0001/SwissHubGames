import { randomBytes, randomUUID } from 'node:crypto';
import type { GameContext, GameModule, GamePlayer, PlayerId, Settings, SettingField, ChatPolicy } from '../../../packages/shared/src/game-sdk.ts';
import {
  LIMITS,
  RANK_POINTS,
  RANK_POINTS_REST,
  type ChatMessage,
  type RoomPhase,
  type RoomView,
  type RoundResult,
} from '../../../packages/shared/src/protocol.ts';
import { cleanText, filterWords } from '../../../packages/shared/src/text.ts';
import { AVATARS, PLAYER_COLORS, isAvatar, isPlayerColor } from '../../../packages/shared/src/avatars.ts';

export { PLAYER_COLORS };

/** So viele verlassene Plätze merkt sich ein Raum für «Wieder beitreten». */
export const DEPARTED_MAX = 60;

export const RECONNECT_GRACE_MS = 60_000;
export const HOST_HANDOVER_MS = 20_000;

export interface PlayerRecord {
  id: PlayerId;
  token: string;
  name: string;
  color: string;
  avatar: string;
  connected: boolean;
  /** Hat die laufende Runde bewusst verlassen. */
  left: boolean;
  spectator: boolean;
  score: number;
  joinedAt: number;
  graceTimer: NodeJS.Timeout | null;
  /** Letzte bekannte IP (für den Adminbereich und Sperren). */
  ip?: string;
  /** Mit Discord angemeldet: Statistik wird gespeichert. */
  userId?: string | null;
}

/** Wer beitritt – zusätzlich zu Name, Avatar und Farbe. */
export interface JoinMeta {
  ip?: string;
  userId?: string | null;
}

interface ActiveGame {
  module: GameModule;
  state: any;
  participants: GamePlayer[];
  timers: Map<string, NodeJS.Timeout>;
  ticker: NodeJS.Timeout | null;
  over: boolean;
}

export type RoomError = { ok: false; error: string };
export type RoomOk<T = {}> = { ok: true } & T;

export interface RoomHooks {
  /** Zustand hat sich geändert – alle Ansichten neu senden. */
  changed(room: Room): void;
  /** Spieler wurde entfernt (gekickt oder Frist abgelaufen). */
  removed(room: Room, player: PlayerRecord, reason: string): void;
  /** Echtzeit-Takt: Frames an alle senden. */
  frame?(room: Room): void;
  /** Ein Spiel ist zu Ende (für die Statistik). */
  finished?(room: Room, result: RoundResult): void;
}

const fail = (error: string): RoomError => ({ ok: false, error });

export class Room {
  readonly players = new Map<PlayerId, PlayerRecord>();
  /** Verlassene Plätze (Token → Spieler), damit man wieder beitreten kann. */
  readonly departed = new Map<string, PlayerRecord>();
  hostId: PlayerId | null = null;
  phase: RoomPhase = 'lobby';
  selectedGameId: string | null = null;
  settings: Settings = {};
  game: ActiveGame | null = null;
  chat: ChatMessage[] = [];
  lastResult: RoundResult | null = null;
  history: { gameId: string; gameName: string }[] = [];
  lastActivity = Date.now();
  private hostTimer: NodeJS.Timeout | null = null;

  constructor(
    readonly code: string,
    private readonly catalog: GameModule[],
    private readonly hooks: RoomHooks,
    private readonly random: () => number = Math.random,
  ) {
    const first = catalog.find((g) => g.meta.enabled);
    if (first) this.selectGameInternal(first);
  }

  // ------------------------------------------------------------------
  // Spieler
  // ------------------------------------------------------------------

  get connectedCount() {
    return [...this.players.values()].filter((p) => p.connected).length;
  }

  uniqueName(raw: string): string | null {
    const base = filterWords(cleanText(raw, LIMITS.nameMax));
    if (base.length < LIMITS.nameMin) return null;
    const taken = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let i = 2; i < 100; i++) {
      const candidate = `${base.slice(0, LIMITS.nameMax - 3)} ${i}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
    return null;
  }

  private freeColor() {
    const used = new Set([...this.players.values()].map((p) => p.color));
    return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[this.players.size % PLAYER_COLORS.length];
  }

  addPlayer(rawName: string, avatar?: unknown, color?: unknown, meta: JoinMeta = {}): RoomOk<{ player: PlayerRecord }> | RoomError {
    if (this.players.size >= LIMITS.playersPerRoom) return fail('Dieser Raum ist voll.');
    const name = this.uniqueName(rawName);
    if (!name) return fail('Bitte gib einen Namen ein.');
    const player: PlayerRecord = {
      id: randomUUID().slice(0, 12),
      token: randomBytes(24).toString('base64url'),
      name,
      color: isPlayerColor(color) ? color : this.freeColor(),
      avatar: isAvatar(avatar) ? avatar : AVATARS[Math.floor(this.random() * AVATARS.length)].id,
      connected: true,
      left: false,
      // Nachzügler schauen bis zum nächsten Spiel zu.
      spectator: this.phase !== 'lobby',
      score: 0,
      joinedAt: Date.now(),
      graceTimer: null,
      ip: meta.ip,
      userId: meta.userId ?? null,
    };
    this.players.set(player.id, player);
    if (!this.hostId) this.hostId = player.id;
    this.system(`${name} ist dabei.`);
    this.touch();
    return { ok: true, player };
  }

  findByToken(token: string): PlayerRecord | undefined {
    for (const p of this.players.values()) if (p.token === token) return p;
    return undefined;
  }

  /** Was weiss der Raum über einen alten Platz? Für «Wieder beitreten». */
  peek(token: string) {
    const active = this.findByToken(token);
    const player = active ?? this.departed.get(token);
    if (!player) return null;
    return {
      name: player.name,
      phase: this.phase,
      gameName: this.phase === 'playing' && this.game ? this.game.module.meta.name : null,
      inRunningGame: Boolean(active && this.isParticipant(active.id)),
      players: this.connectedCount,
    };
  }

  /** Setzt einen Platz fort: aktiv (Reload) oder verlassen (Wieder beitreten). */
  resume(token: string): RoomOk<{ player: PlayerRecord }> | RoomError {
    const active = this.findByToken(token);
    if (active) {
      this.connect(active);
      return { ok: true, player: active };
    }
    const old = this.departed.get(token);
    if (!old) return fail('Diese Sitzung ist abgelaufen.');
    if (this.players.size >= LIMITS.playersPerRoom) return fail('Dieser Raum ist inzwischen voll.');
    this.departed.delete(token);
    const taken = [...this.players.values()].some((p) => p.name.toLowerCase() === old.name.toLowerCase());
    const player: PlayerRecord = {
      ...old,
      name: taken ? (this.uniqueName(old.name) ?? old.name) : old.name,
      connected: true,
      left: false,
      spectator: this.phase !== 'lobby',
      graceTimer: null,
    };
    this.players.set(player.id, player);
    if (!this.hostId) this.hostId = player.id;
    this.system(`${player.name} ist wieder da.`);
    this.checkHost();
    this.touch();
    return { ok: true, player };
  }

  /** Avatar oder Farbe ändern. */
  updateProfile(playerId: PlayerId, raw: { avatar?: unknown; color?: unknown }) {
    const player = this.players.get(playerId);
    if (!player) return fail('Du bist nicht im Raum.');
    if (raw.avatar !== undefined) {
      if (!isAvatar(raw.avatar)) return fail('Diesen Avatar gibt es nicht.');
      player.avatar = raw.avatar;
    }
    if (raw.color !== undefined) {
      if (!isPlayerColor(raw.color)) return fail('Diese Farbe gibt es nicht.');
      player.color = raw.color;
    }
    // Laufendes Spiel: neue Farbe und neuer Avatar gelten ab sofort auch dort.
    const gp = this.game?.participants.find((p) => p.id === playerId);
    if (gp) {
      gp.avatar = player.avatar;
      gp.color = player.color;
    }
    this.touch();
    return { ok: true } as const;
  }

  /**
   * Bewusst gehen. In einem laufenden Spiel bleibt der Platz reserviert
   * (das Spiel behandelt dich als abwesend); sonst wird er gemerkt, damit
   * du mit «Wieder beitreten» samt Abendpunkten zurückkommst.
   */
  leave(playerId: PlayerId) {
    const player = this.players.get(playerId);
    if (!player) return;
    if (this.isParticipant(playerId)) {
      if (player.graceTimer) clearTimeout(player.graceTimer);
      player.graceTimer = null;
      const wasConnected = player.connected;
      player.connected = false;
      player.left = true;
      if (wasConnected) this.runGame((ctx, g) => g.module.onPlayerLeave?.(ctx, g.state, playerId));
      this.system(`${player.name} hat die Runde verlassen.`);
      if (this.hostId === playerId) this.pickNewHost();
      this.touch();
      return;
    }
    this.remove(playerId, 'Du hast den Raum verlassen.', true);
  }

  connect(player: PlayerRecord) {
    if (player.graceTimer) clearTimeout(player.graceTimer);
    player.graceTimer = null;
    const wasAway = !player.connected;
    player.connected = true;
    const wasLeft = player.left;
    player.left = false;
    if (wasAway) {
      this.system(wasLeft ? `${player.name} ist wieder in der Runde.` : `${player.name} ist zurück.`);
      if (this.isParticipant(player.id)) this.runGame((ctx, g) => g.module.onPlayerReturn?.(ctx, g.state, player.id));
    }
    this.checkHost();
    this.touch();
  }

  disconnect(player: PlayerRecord) {
    if (!player.connected) return;
    player.connected = false;
    if (this.isParticipant(player.id)) this.runGame((ctx, g) => g.module.onPlayerLeave?.(ctx, g.state, player.id));
    player.graceTimer = setTimeout(() => {
      player.graceTimer = null;
      // In der Lobby wird der Platz frei, in einem laufenden Spiel bleibt er reserviert.
      if (!player.connected && !this.isParticipant(player.id)) this.remove(player.id, 'Verbindung verloren.', true);
    }, RECONNECT_GRACE_MS);
    player.graceTimer.unref?.();
    this.checkHost();
    this.touch();
  }

  /** Entfernt einen Spieler. `keep` merkt sich den Platz für «Wieder beitreten». */
  remove(playerId: PlayerId, reason: string, keep = false) {
    const player = this.players.get(playerId);
    if (!player) return;
    if (player.graceTimer) clearTimeout(player.graceTimer);
    player.graceTimer = null;
    if (player.connected && this.isParticipant(playerId)) {
      this.runGame((ctx, g) => g.module.onPlayerLeave?.(ctx, g.state, playerId));
    }
    this.players.delete(playerId);
    if (keep) {
      this.departed.set(player.token, { ...player, connected: false });
      while (this.departed.size > DEPARTED_MAX) this.departed.delete(this.departed.keys().next().value!);
    }
    this.system(`${player.name} hat den Raum verlassen.`);
    if (this.hostId === playerId) {
      this.hostId = null;
      this.pickNewHost();
    }
    this.hooks.removed(this, player, reason);
    this.touch();
  }

  private pickNewHost() {
    const candidates = [...this.players.values()].filter((p) => p.connected && !p.left).sort((a, b) => a.joinedAt - b.joinedAt);
    const next = candidates[0] ?? [...this.players.values()].find((p) => !p.left) ?? [...this.players.values()][0];
    this.hostId = next?.id ?? null;
    if (next) this.system(`${next.name} ist jetzt Host.`);
  }

  /** Host-Übergabe, wenn der Host zu lange weg ist. */
  private checkHost() {
    const host = this.hostId ? this.players.get(this.hostId) : undefined;
    if (host?.connected) {
      if (this.hostTimer) clearTimeout(this.hostTimer);
      this.hostTimer = null;
      return;
    }
    if (this.hostTimer) return;
    this.hostTimer = setTimeout(() => {
      this.hostTimer = null;
      const current = this.hostId ? this.players.get(this.hostId) : undefined;
      if (current?.connected) return;
      if (![...this.players.values()].some((p) => p.connected)) return;
      this.pickNewHost();
      this.touch();
    }, HOST_HANDOVER_MS);
    this.hostTimer.unref?.();
  }

  isHost(playerId: PlayerId) {
    return this.hostId === playerId;
  }

  transferHost(from: PlayerId, to: PlayerId) {
    if (!this.isHost(from)) return fail('Nur der Host kann das.');
    const target = this.players.get(to);
    if (!target) return fail('Diese Person ist nicht mehr im Raum.');
    this.hostId = to;
    this.system(`${target.name} ist jetzt Host.`);
    this.touch();
    return { ok: true } as const;
  }

  isParticipant(playerId: PlayerId) {
    return Boolean(this.game && !this.game.over && this.game.participants.some((p) => p.id === playerId));
  }

  // ------------------------------------------------------------------
  // Lobby
  // ------------------------------------------------------------------

  private module(id: string | null) {
    return this.catalog.find((g) => g.meta.id === id && g.meta.enabled);
  }

  private selectGameInternal(module: GameModule) {
    this.selectedGameId = module.meta.id;
    this.settings = structuredClone(module.defaultSettings);
  }

  selectGame(by: PlayerId, gameId: string) {
    if (!this.isHost(by)) return fail('Nur der Host wählt das Spiel.');
    if (this.phase !== 'lobby') return fail('Gerade läuft ein Spiel.');
    const module = this.module(gameId);
    if (!module) return fail('Dieses Spiel gibt es nicht.');
    if (this.selectedGameId !== gameId) this.selectGameInternal(module);
    this.touch();
    return { ok: true } as const;
  }

  updateSettings(by: PlayerId, raw: unknown) {
    if (!this.isHost(by)) return fail('Nur der Host ändert Einstellungen.');
    if (this.phase !== 'lobby') return fail('Gerade läuft ein Spiel.');
    const module = this.module(this.selectedGameId);
    if (!module || typeof raw !== 'object' || raw === null) return fail('Ungültige Einstellungen.');
    this.settings = sanitizeSettings(module.settingsFields, { ...this.settings, ...(raw as Settings) }, module.defaultSettings);
    this.touch();
    return { ok: true } as const;
  }

  start(by: PlayerId) {
    if (!this.isHost(by)) return fail('Nur der Host startet das Spiel.');
    if (this.phase !== 'lobby') return fail('Es läuft bereits ein Spiel.');
    const module = this.module(this.selectedGameId);
    if (!module) return fail('Wähle zuerst ein Spiel.');
    const ready = [...this.players.values()].filter((p) => p.connected).sort((a, b) => a.joinedAt - b.joinedAt);
    if (ready.length < module.meta.minPlayers) return fail(`${module.meta.name} braucht mindestens ${module.meta.minPlayers} Spieler.`);
    if (ready.length > module.meta.maxPlayers) return fail(`${module.meta.name} ist für höchstens ${module.meta.maxPlayers} Spieler.`);

    const participants: GamePlayer[] = ready.map((p) => ({ id: p.id, name: p.name, color: p.color, avatar: p.avatar }));
    for (const p of this.players.values()) p.spectator = !participants.some((x) => x.id === p.id);

    this.game = { module, state: null, participants, timers: new Map(), ticker: null, over: false };
    this.phase = 'playing';
    this.lastResult = null;
    const ok = this.runGame((ctx, g) => {
      g.state = module.setup(ctx, participants, this.settings);
    });
    if (!ok) return fail('Das Spiel konnte nicht starten.');
    this.startTicker(this.game);
    this.system(`${module.meta.name} beginnt!`);
    this.touch();
    return { ok: true } as const;
  }

  action(playerId: PlayerId, action: unknown) {
    if (this.phase !== 'playing' || !this.isParticipant(playerId)) return;
    this.runGame((ctx, g) => g.module.onAction(ctx, g.state, playerId, action));
  }

  /** Häufige Eingaben: ohne volle Ansicht, Ergebnis kommt mit dem nächsten Frame. */
  input(playerId: PlayerId, input: unknown) {
    if (this.phase !== 'playing' || !this.isParticipant(playerId)) return;
    const game = this.game;
    if (!game?.module.onInput) return;
    this.runGame((ctx, g) => g.module.onInput!(ctx, g.state, playerId, input), true);
  }

  private startTicker(game: ActiveGame) {
    const ms = game.module.tickMs;
    if (!ms || !game.module.onTick) return;
    let last = Date.now();
    game.ticker = setInterval(() => {
      if (this.game !== game || game.over) return;
      const now = Date.now();
      const dt = Math.min(250, now - last);
      last = now;
      this.runGame((ctx, g) => g.module.onTick!(ctx, g.state, dt), true);
      if (this.game === game && !game.over) this.hooks.frame?.(this);
    }, Math.max(16, ms));
    game.ticker.unref?.();
  }

  /** Frame für einen Spieler (oder Zuschauer), `null` = nichts zu senden. */
  frameFor(playerId: PlayerId | null): unknown {
    const game = this.game;
    if (!game?.state || !game.module.frame || game.over) return null;
    const participant = playerId && game.participants.some((p) => p.id === playerId) ? playerId : null;
    try {
      return game.module.frame(game.state, participant);
    } catch (error) {
      console.error(`[room ${this.code}] frame-Fehler:`, error);
      return null;
    }
  }

  abort(by: PlayerId) {
    if (!this.isHost(by)) return fail('Nur der Host kann das Spiel beenden.');
    if (!this.game) return fail('Es läuft kein Spiel.');
    const name = this.game.module.meta.name;
    this.stopGame();
    this.backToLobby();
    this.system(`${name} wurde vom Host beendet.`);
    return { ok: true } as const;
  }

  toLobby(by: PlayerId) {
    if (!this.isHost(by)) return fail('Nur der Host kann das.');
    if (this.phase !== 'results') return fail('Das Spiel läuft noch.');
    this.stopGame();
    this.backToLobby();
    return { ok: true } as const;
  }

  resetScores(by: PlayerId) {
    if (!this.isHost(by)) return fail('Nur der Host kann das.');
    for (const p of this.players.values()) p.score = 0;
    this.history = [];
    this.lastResult = null;
    this.system('Das Abend-Scoreboard wurde zurückgesetzt.');
    this.touch();
    return { ok: true } as const;
  }

  private backToLobby() {
    this.phase = 'lobby';
    for (const p of this.players.values()) p.spectator = false;
    // Wer während des Spiels die Verbindung verlor, wird jetzt wie in der Lobby behandelt.
    for (const p of [...this.players.values()]) {
      if (!p.connected && !p.graceTimer) this.remove(p.id, p.left ? 'Du hast den Raum verlassen.' : 'Verbindung verloren.', true);
    }
    this.touch();
  }

  private stopGame() {
    if (!this.game) return;
    for (const t of this.game.timers.values()) clearTimeout(t);
    if (this.game.ticker) clearInterval(this.game.ticker);
    this.game = null;
  }

  // ------------------------------------------------------------------
  // Spiel ausführen
  // ------------------------------------------------------------------

  private context(game: ActiveGame, onRefresh: () => void = () => {}): GameContext {
    return {
      refresh: onRefresh,
      setTimer: (id, ms) => {
        const existing = game.timers.get(id);
        if (existing) clearTimeout(existing);
        const delay = Math.max(0, Math.min(ms, 60 * 60_000));
        const timer = setTimeout(() => {
          game.timers.delete(id);
          if (this.game !== game) return;
          this.runGame((ctx, g) => g.module.onTimer?.(ctx, g.state, id));
        }, delay);
        game.timers.set(id, timer);
        return Date.now() + delay;
      },
      clearTimer: (id) => {
        const t = game.timers.get(id);
        if (t) clearTimeout(t);
        game.timers.delete(id);
      },
      now: () => Date.now(),
      random: this.random,
      announce: (text) => this.system(cleanText(text, 200)),
    };
  }

  /**
   * Führt Spielcode geschützt aus. Ein Fehler beendet das Spiel, nicht den Server.
   * `quiet`: keine volle Ansicht senden, ausser das Spiel verlangt es (`ctx.refresh`).
   */
  private runGame(fn: (ctx: GameContext, game: ActiveGame) => void, quiet = false): boolean {
    const game = this.game;
    if (!game || game.over) return false;
    let refresh = !quiet;
    try {
      fn(this.context(game, () => (refresh = true)), game);
      if (game.state && game.module.isOver(game.state)) {
        this.finish(game);
        refresh = true;
      }
      if (refresh) this.touch();
      else this.lastActivity = Date.now();
      return true;
    } catch (error) {
      console.error(`[room ${this.code}] Fehler in ${game.module.meta.id}:`, error);
      this.stopGame();
      this.backToLobby();
      this.system('Hoppla – im Spiel ist ein Fehler passiert. Zurück in der Lobby.');
      return false;
    }
  }

  private finish(game: ActiveGame) {
    game.over = true;
    for (const t of game.timers.values()) clearTimeout(t);
    game.timers.clear();
    if (game.ticker) clearInterval(game.ticker);
    game.ticker = null;
    const raw = game.module.results(game.state);
    const sorted = [...raw].sort((a, b) => b.points - a.points);
    const rows: RoundResult['rows'] = [];
    for (const r of sorted) {
      const rank = sorted.findIndex((x) => x.points === r.points) + 1;
      const points = r.points > 0 || sorted.every((x) => x.points === 0) ? (RANK_POINTS[rank - 1] ?? RANK_POINTS_REST) : 0;
      const player = this.players.get(r.playerId);
      const fallback = game.participants.find((p) => p.id === r.playerId);
      if (player) player.score += points;
      rows.push({
        playerId: r.playerId,
        name: player?.name ?? fallback?.name ?? '–',
        color: player?.color ?? fallback?.color ?? '#888',
        avatar: player?.avatar ?? fallback?.avatar ?? '',
        raw: r.points,
        rank,
        points,
      });
    }
    this.lastResult = { gameId: game.module.meta.id, gameName: game.module.meta.name, rows };
    this.history.push({ gameId: game.module.meta.id, gameName: game.module.meta.name });
    this.phase = 'results';
    try {
      this.hooks.finished?.(this, this.lastResult);
    } catch (error) {
      console.error(`[room ${this.code}] Statistik-Fehler:`, error);
    }
  }

  // ------------------------------------------------------------------
  // Chat
  // ------------------------------------------------------------------

  private chatPolicy(playerId: PlayerId): ChatPolicy {
    const game = this.game;
    if (this.phase === 'playing' && game?.module.chat && game.state) {
      return game.module.chat(game.state, this.isParticipant(playerId) ? playerId : null);
    }
    return { write: 'all', read: ['all', 'wolves', 'dead', 'solved'].filter((c) => c === 'all' || this.phase !== 'lobby') };
  }

  system(text: string) {
    this.pushChat({ id: randomUUID().slice(0, 10), ts: Date.now(), channel: 'all', text });
  }

  say(playerId: PlayerId, raw: unknown) {
    const player = this.players.get(playerId);
    if (!player) return fail('Du bist nicht im Raum.');
    const text = filterWords(cleanText(raw, LIMITS.chatMax));
    if (!text) return fail('Leere Nachricht.');
    const policy = this.chatPolicy(playerId);
    if (!policy.write) return fail(policy.hint ?? 'Der Chat ist gerade gesperrt.');
    this.pushChat({
      id: randomUUID().slice(0, 10),
      ts: Date.now(),
      channel: policy.write,
      text,
      playerId,
      name: player.name,
      color: player.color,
      avatar: player.avatar,
    });
    this.touch();
    return { ok: true } as const;
  }

  private pushChat(message: ChatMessage) {
    this.chat.push(message);
    if (this.chat.length > LIMITS.chatHistory * 3) this.chat.splice(0, this.chat.length - LIMITS.chatHistory * 3);
  }

  // ------------------------------------------------------------------
  // Ansicht
  // ------------------------------------------------------------------

  viewFor(playerId: PlayerId): RoomView {
    const me = this.players.get(playerId)!;
    const policy = this.chatPolicy(playerId);
    const game = this.game;
    let gameView: RoomView['game'] = null;
    if (game?.state) {
      try {
        const participant = game.participants.some((p) => p.id === playerId) ? playerId : null;
        gameView = { id: game.module.meta.id, view: game.module.view(game.state, participant) };
      } catch (error) {
        console.error(`[room ${this.code}] view-Fehler:`, error);
      }
    }
    return {
      code: this.code,
      serverNow: Date.now(),
      me: { id: me.id, isHost: this.isHost(me.id), spectator: me.spectator },
      phase: this.phase,
      players: [...this.players.values()]
        .sort((a, b) => a.joinedAt - b.joinedAt)
        .map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          avatar: p.avatar,
          left: p.left,
          isHost: this.isHost(p.id),
          connected: p.connected,
          spectator: p.spectator,
          score: p.score,
          joinedAt: p.joinedAt,
        })),
      catalog: this.catalog
        .filter((g) => g.meta.enabled)
        .map((g) => ({ meta: g.meta, settingsFields: g.settingsFields, defaultSettings: g.defaultSettings })),
      selectedGameId: this.selectedGameId,
      settings: this.settings,
      game: gameView,
      lastResult: this.lastResult,
      history: this.history,
      chat: {
        canWrite: policy.write !== null,
        hint: policy.hint,
        messages: this.chat.filter((m) => policy.read.includes(m.channel)).slice(-LIMITS.chatHistory),
      },
    };
  }

  touch() {
    this.lastActivity = Date.now();
    this.hooks.changed(this);
  }

  dispose() {
    this.stopGame();
    if (this.hostTimer) clearTimeout(this.hostTimer);
    for (const p of this.players.values()) if (p.graceTimer) clearTimeout(p.graceTimer);
  }
}

/** Bringt Einstellungen in die erlaubte Form – alles andere wird verworfen. */
export function sanitizeSettings(fields: SettingField[], raw: Settings, defaults: Settings): Settings {
  const out: Settings = {};
  for (const field of fields) {
    const value = raw[field.key];
    const fallback = defaults[field.key];
    switch (field.type) {
      case 'number': {
        const n = Number(value);
        out[field.key] = Number.isFinite(n) ? Math.min(field.max, Math.max(field.min, Math.round(n))) : fallback;
        break;
      }
      case 'toggle':
        out[field.key] = typeof value === 'boolean' ? value : fallback;
        break;
      case 'select':
        out[field.key] = field.options.some((o) => o.value === value) ? value : fallback;
        break;
      case 'tags': {
        const list = Array.isArray(value) ? value : [];
        const clean = [...new Set(list.map((v) => filterWords(cleanText(v, 28))).filter(Boolean))].slice(0, field.maxItems);
        out[field.key] = clean.length ? clean : fallback;
        break;
      }
    }
  }
  return out;
}
