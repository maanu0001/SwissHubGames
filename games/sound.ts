/**
 * Ton und Musik
 * =============
 * Jedes Spiel kann Hintergrundmusik und Effekte haben. Ohne Audiodateien
 * erzeugt der Browser beides selbst (Web Audio) – so gibt es keine
 * Lizenzfragen und nichts zu laden. Eigene Dateien ersetzen die Rezepte:
 *
 *   games/<spiel>/sounds/music-<stimmung>.mp3   z. B. music-main.mp3, music-night.mp3
 *   games/<spiel>/sounds/<effekt>.mp3           z. B. eat.mp3, correct.mp3
 *   games/sounds/<effekt>.mp3                   Kern: join, start, fanfare, tick …
 *   games/sounds/music-lobby.mp3                Musik im Magazin
 *
 * Erlaubt sind .mp3, .ogg, .wav und .m4a. Nach dem Ablegen neu bauen.
 */

export type Wave = OscillatorType | 'noise';

/** Ein kurzer Effekt aus einer Tonfolge. Noten als Halbtöne über A4 (0 = 440 Hz). */
export interface SfxSpec {
  wave: Wave;
  notes: number[];
  /** Abstand der Töne in Sekunden. */
  step?: number;
  /** Länge eines Tons in Sekunden. */
  dur?: number;
  gain?: number;
  /** Tonhöhe gleitet pro Ton um diesen Faktor (z. B. 0.5 = eine Oktave runter). */
  slide?: number;
  /** Tiefpass in Hz. */
  filter?: number;
}

/** Werkzeuge für frei gebaute Effekte (Holzklack, Explosion, Würfelklappern …). */
export interface SfxKit {
  ctx: AudioContext;
  /** Startzeit im Audio-Takt. */
  t: number;
  /** Tonhöhen-Faktor aus `sfx(…, { pitch })` (1 = normal). */
  pitch: number;
  /** Zufall zwischen a und b – damit kein Klick klingt wie der andere. */
  rnd(a: number, b: number): number;
  /** Ein Ton mit perkussiver Hüllkurve; `to` gleitet die Frequenz. */
  tone(o: { wave?: OscillatorType; hz: number; to?: number; at?: number; dur: number; gain?: number; attack?: number; filter?: number; hold?: boolean }): void;
  /** Gefiltertes Rauschen; `sweep` gleitet den Filter. */
  noise(o: { at?: number; dur: number; gain?: number; filter: number; sweep?: number; type?: BiquadFilterType; q?: number; attack?: number; hold?: boolean }): void;
}
export type SfxRecipe = (k: SfxKit) => void;
export type SfxDef = SfxSpec | SfxRecipe;

export interface SfxOptions {
  /** Halbtöne höher/tiefer (z. B. aufsteigende Hüpfer). */
  pitch?: number;
  /** Verzögerung in Sekunden, auf dem Audio-Takt genau. */
  delay?: number;
}

export type ScaleName = 'major' | 'minor' | 'dorian' | 'phrygian' | 'pentatonic' | 'minorPentatonic' | 'lydian';
export type DrumStyle = 'none' | 'soft' | 'groove' | 'drive' | 'heartbeat' | 'shuffle';

/** Rezept für eine endlose, ruhige Hintergrundschleife. */
export interface MusicSpec {
  bpm: number;
  /** Grundton als MIDI-Nummer (57 = A3). */
  root: number;
  scale: ScaleName;
  /** Akkordfolge als Stufen der Tonleiter (0 = Grundakkord), ein Akkord pro Takt. */
  chords: number[];
  lead: OscillatorType;
  pad: OscillatorType;
  bass: boolean;
  drums: DrumStyle;
  /** 0–1: wie viele Melodietöne. */
  density: number;
  /** Startwert für die Melodie – gleiche Zahl, gleiche Melodie. */
  seed: number;
  /** Lautstärke relativ (Standard 1). */
  level?: number;
}

const SCALES: Record<ScaleName, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  pentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
};

/** Effekte des Kerns. Spiele können eigene ergänzen oder diese überschreiben. */
export const CORE_SFX: Record<string, SfxSpec> = {
  click: { wave: 'triangle', notes: [12], dur: 0.05, gain: 0.25 },
  pop: { wave: 'sine', notes: [7, 14], step: 0.04, dur: 0.07, gain: 0.25 },
  join: { wave: 'triangle', notes: [0, 4, 7], step: 0.07, dur: 0.14, gain: 0.3 },
  leave: { wave: 'triangle', notes: [7, 4, 0], step: 0.07, dur: 0.14, gain: 0.25 },
  start: { wave: 'square', notes: [0, 4, 7, 12], step: 0.09, dur: 0.16, gain: 0.18, filter: 2400 },
  tick: { wave: 'square', notes: [19], dur: 0.04, gain: 0.12, filter: 3000 },
  urgent: { wave: 'square', notes: [24], dur: 0.06, gain: 0.16, filter: 3500 },
  success: { wave: 'triangle', notes: [7, 12, 16, 19], step: 0.06, dur: 0.18, gain: 0.3 },
  correct: { wave: 'triangle', notes: [12, 19], step: 0.08, dur: 0.22, gain: 0.32 },
  wrong: { wave: 'sawtooth', notes: [-5, -8], step: 0.12, dur: 0.2, gain: 0.16, filter: 900 },
  fail: { wave: 'sawtooth', notes: [0, -3, -7], step: 0.12, dur: 0.22, gain: 0.16, filter: 900 },
  fanfare: { wave: 'square', notes: [0, 4, 7, 12, 7, 12, 16], step: 0.11, dur: 0.2, gain: 0.16, filter: 2600 },
  reveal: { wave: 'sine', notes: [0, 7, 12, 19, 24], step: 0.05, dur: 0.3, gain: 0.22 },
  whoosh: { wave: 'noise', notes: [0], dur: 0.35, gain: 0.25, filter: 1800, slide: 0.3 },
  bell: { wave: 'sine', notes: [12, 24], step: 0, dur: 1.4, gain: 0.25 },
  buzz: { wave: 'sawtooth', notes: [-12], dur: 0.35, gain: 0.18, filter: 600 },
  coin: { wave: 'square', notes: [19, 24], step: 0.07, dur: 0.12, gain: 0.14, filter: 4000 },
  eat: { wave: 'sine', notes: [10], dur: 0.06, gain: 0.18, slide: 1.6 },
  thud: { wave: 'sine', notes: [-24], dur: 0.25, gain: 0.4, slide: 0.5 },
};

export const CORE_MUSIC: Record<string, MusicSpec> = {
  // Lockerer Lounge-Groove fürs Magazin.
  lobby: { bpm: 92, root: 50, scale: 'dorian', chords: [0, 3, 4, 3], lead: 'triangle', pad: 'sine', bass: true, drums: 'soft', density: 0.32, seed: 7, level: 0.8 },
};

// ---------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------

const PREFS_KEY = 'swisshub-gamenight:sound';

export interface SoundPrefs {
  music: number;
  sfx: number;
  muted: boolean;
}

function loadPrefs(): SoundPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
    if (raw && typeof raw.music === 'number' && typeof raw.sfx === 'number') return { music: raw.music, sfx: raw.sfx, muted: Boolean(raw.muted) };
  } catch {
    /* egal */
  }
  return { music: 0.45, sfx: 0.7, muted: false };
}

let prefs: SoundPrefs = typeof localStorage === 'undefined' ? { music: 0.45, sfx: 0.7, muted: false } : loadPrefs();
const prefListeners = new Set<() => void>();

export function getSoundPrefs(): SoundPrefs {
  return prefs;
}

export function setSoundPrefs(patch: Partial<SoundPrefs>) {
  prefs = { ...prefs, ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* egal */
  }
  applyVolumes();
  prefListeners.forEach((l) => l());
}

export function subscribeSoundPrefs(cb: () => void) {
  prefListeners.add(cb);
  return () => prefListeners.delete(cb);
}

// ---------------------------------------------------------------------------
// Register: Rezepte und Dateien
// ---------------------------------------------------------------------------

const sfxSpecs = new Map<string, SfxDef>(Object.entries(CORE_SFX).map(([k, v]) => [`core/${k}`, v]));
const musicSpecs = new Map<string, MusicSpec>(Object.entries(CORE_MUSIC).map(([k, v]) => [`core/${k}`, v]));
const files = new Map<string, string>();

export function registerGameSounds(gameId: string, music?: Record<string, MusicSpec>, sfx?: Record<string, SfxDef>) {
  for (const [k, v] of Object.entries(music ?? {})) musicSpecs.set(`${gameId}/${k}`, v);
  for (const [k, v] of Object.entries(sfx ?? {})) sfxSpecs.set(`${gameId}/${k}`, v);
}

/**
 * Nimmt die Ergebnisse von `import.meta.glob` entgegen.
 * `./werwolf/sounds/music-night.mp3` → `werwolf/music-night`,
 * `./sounds/join.mp3` → `core/join`.
 */
export function registerSoundFiles(glob: Record<string, string>) {
  for (const [path, url] of Object.entries(glob)) {
    const m = path.match(/^\.\/(?:([^/]+)\/)?sounds\/([^/]+)\.(?:mp3|ogg|wav|m4a)$/i);
    if (!m) continue;
    files.set(`${m[1] ?? 'core'}/${m[2].toLowerCase()}`, url);
  }
}

// ---------------------------------------------------------------------------
// Audio-Graph
// ---------------------------------------------------------------------------

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let musicBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let noise: AudioBuffer | null = null;

function ensure(): AudioContext | null {
  if (ac) return ac;
  const Ctor = typeof window !== 'undefined' ? window.AudioContext ?? (window as any).webkitAudioContext : null;
  if (!Ctor) return null;
  ac = new Ctor();
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  comp.connect(ac.destination);
  master = ac.createGain();
  master.connect(comp);
  musicBus = ac.createGain();
  musicBus.connect(master);
  sfxBus = ac.createGain();
  sfxBus.connect(master);
  noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  applyVolumes();
  return ac;
}

function applyVolumes() {
  const m = prefs.muted ? 0 : 1;
  if (ac && master && musicBus && sfxBus) {
    const t = ac.currentTime;
    master.gain.setTargetAtTime(m, t, 0.05);
    musicBus.gain.setTargetAtTime(prefs.music * prefs.music * 0.55, t, 0.05);
    sfxBus.gain.setTargetAtTime(prefs.sfx, t, 0.02);
  }
  if (musicEl) musicEl.volume = prefs.muted ? 0 : Math.min(1, prefs.music * prefs.music);
}

/** Browser erlauben Ton erst nach einer Berührung oder Taste. */
let unlocked = false;
function unlock() {
  if (unlocked) return;
  const ctx = ensure();
  if (!ctx) return;
  ctx.resume().then(() => {
    unlocked = true;
    if (wanted) startMusic(wanted);
    if (musicEl && musicEl.paused) musicEl.play().catch(() => {});
  });
}
if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlock, { capture: true, passive: true });
}

const freq = (semitonesFromA4: number) => 440 * Math.pow(2, semitonesFromA4 / 12);
const midiFreq = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

function voice(ctx: AudioContext, out: AudioNode, wave: Wave, hz: number, at: number, dur: number, gain: number, opts: { attack?: number; filter?: number; slide?: number; release?: number } = {}) {
  const env = ctx.createGain();
  const attack = opts.attack ?? 0.005;
  const release = opts.release ?? Math.min(0.3, dur * 0.6);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + attack);
  env.gain.setValueAtTime(Math.max(0.0002, gain), at + Math.max(attack, dur - release));
  env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  let node: AudioNode = env;
  if (opts.filter) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = opts.filter;
    f.connect(out);
    env.connect(f);
  } else env.connect(out);
  void node;
  if (wave === 'noise') {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    if (opts.slide) src.playbackRate.setValueAtTime(1, at), src.playbackRate.exponentialRampToValueAtTime(Math.max(0.05, opts.slide), at + dur);
    src.connect(env);
    src.start(at, Math.random() * 0.5);
    src.stop(at + dur + 0.02);
    return;
  }
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(hz, at);
  if (opts.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, hz * opts.slide), at + dur);
  osc.connect(env);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

// ---------------------------------------------------------------------------
// Effekte
// ---------------------------------------------------------------------------

const lastPlayed = new Map<string, number>();

/**
 * Spielt einen Effekt. Sucht zuerst `<spiel>/<name>`, dann `core/<name>`;
 * eine abgelegte Datei hat Vorrang vor dem Rezept.
 */
export function sfx(name: string, gameId?: string, opts: SfxOptions = {}) {
  if (prefs.muted || prefs.sfx <= 0) return;
  const keys = gameId ? [`${gameId}/${name}`, `core/${name}`] : [`core/${name}`];
  const key = keys.find((k) => files.has(k) || sfxSpecs.has(k));
  if (!key) return;
  // Nicht mehr als ein gleicher Effekt alle 40 ms – sonst wird's laut.
  const now = performance.now();
  const dedupe = `${key}@${opts.pitch ?? 0}@${opts.delay ?? 0}`;
  if (now - (lastPlayed.get(dedupe) ?? 0) < 40) return;
  lastPlayed.set(dedupe, now);

  const file = files.get(key);
  if (file) {
    const play = () => {
      const el = new Audio(file);
      el.volume = Math.min(1, prefs.sfx);
      if (opts.pitch) {
        el.preservesPitch = false;
        el.playbackRate = Math.pow(2, opts.pitch / 12);
      }
      el.play().catch(() => {});
    };
    if (opts.delay) setTimeout(play, opts.delay * 1000);
    else play();
    return;
  }
  const ctx = ensure();
  if (!ctx || !sfxBus || ctx.state !== 'running') return;
  const def = sfxSpecs.get(key)!;
  const t0 = ctx.currentTime + 0.01 + (opts.delay ?? 0);
  const pitch = Math.pow(2, (opts.pitch ?? 0) / 12);
  if (typeof def === 'function') {
    def(kit(ctx, sfxBus, t0, pitch));
    return;
  }
  const step = def.step ?? 0.08;
  const dur = def.dur ?? 0.15;
  def.notes.forEach((n, i) => voice(ctx, sfxBus!, def.wave, freq(n) * pitch, t0 + i * step, dur, def.gain ?? 0.25, { filter: def.filter, slide: def.slide }));
}

function kit(ctx: AudioContext, out: AudioNode, t: number, pitch: number): SfxKit {
  // Perkussive Hüllkurve: kurzer Anstieg, dann exponentiell weg.
  const env = (at: number, dur: number, gain: number, attack: number, hold?: boolean) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + attack);
    if (hold) g.gain.setValueAtTime(Math.max(0.0002, gain), at + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    g.connect(out);
    return g;
  };
  return {
    ctx,
    t,
    pitch,
    rnd: (a, b) => a + Math.random() * (b - a),
    tone(o) {
      const at = t + (o.at ?? 0);
      let dest: AudioNode = env(at, o.dur, o.gain ?? 0.25, o.attack ?? 0.004, o.hold);
      if (o.filter) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = o.filter;
        f.connect(dest);
        dest = f;
      }
      const osc = ctx.createOscillator();
      osc.type = o.wave ?? 'sine';
      osc.frequency.setValueAtTime(o.hz * pitch, at);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to * pitch), at + o.dur);
      osc.connect(dest);
      osc.start(at);
      osc.stop(at + o.dur + 0.03);
    },
    noise(o) {
      const at = t + (o.at ?? 0);
      const g = env(at, o.dur, o.gain ?? 0.25, o.attack ?? 0.002, o.hold);
      const f = ctx.createBiquadFilter();
      f.type = o.type ?? 'lowpass';
      f.Q.value = o.q ?? 0.8;
      f.frequency.setValueAtTime(o.filter * pitch, at);
      if (o.sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.sweep * pitch), at + o.dur);
      f.connect(g);
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      src.connect(f);
      src.start(at, Math.random() * 0.8);
      src.stop(at + o.dur + 0.03);
    },
  };
}

// ---------------------------------------------------------------------------
// Musik: kleiner Sequenzer, der aus dem Rezept eine Schleife spielt
// ---------------------------------------------------------------------------

let wanted: string | null = null;
let current: string | null = null;
let musicEl: HTMLAudioElement | null = null;
let seq: Sequencer | null = null;

class Sequencer {
  private step = 0;
  private nextAt = 0;
  private timer: ReturnType<typeof setInterval>;
  private out: GainNode;
  private stopped = false;

  constructor(private ctx: AudioContext, private spec: MusicSpec, bus: GainNode) {
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.out.gain.exponentialRampToValueAtTime(spec.level ?? 1, ctx.currentTime + 1.5);
    this.out.connect(bus);
    this.nextAt = ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 30);
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    setTimeout(() => {
      clearInterval(this.timer);
      this.out.disconnect();
    }, 900);
  }

  private rand(n: number) {
    // Deterministisch je Position, damit sich Motive wiederholen.
    let x = (this.spec.seed * 7919 + n * 104729) >>> 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 10000) / 10000;
  }

  private note(degree: number, octave = 0) {
    const scale = SCALES[this.spec.scale];
    const len = scale.length;
    const oct = Math.floor(degree / len);
    const idx = ((degree % len) + len) % len;
    return this.spec.root + scale[idx] + 12 * (oct + octave);
  }

  private schedule() {
    if (this.stopped) return;
    const s = this.spec;
    const sixteenth = 60 / s.bpm / 4;
    while (this.nextAt < this.ctx.currentTime + 0.15) {
      const at = this.nextAt;
      const pos = this.step % 16;
      const bar = Math.floor(this.step / 16);
      const chord = s.chords[bar % s.chords.length];
      const swing = s.drums === 'shuffle' && pos % 2 === 1 ? sixteenth * 0.33 : 0;
      const t = at + swing;

      // Flächenklang zu Beginn jedes Takts
      if (pos === 0) {
        for (const d of [0, 2, 4]) voice(this.ctx, this.out, s.pad, midiFreq(this.note(chord + d)), t, sixteenth * 16, 0.045, { attack: 0.4, release: 0.8, filter: 1400 });
      }
      // Bass
      if (s.bass) {
        const hits = s.drums === 'drive' ? [0, 4, 8, 12] : s.drums === 'groove' || s.drums === 'shuffle' ? [0, 6, 8, 14] : [0, 8];
        if (hits.includes(pos)) voice(this.ctx, this.out, 'triangle', midiFreq(this.note(chord, -1)), t, sixteenth * 3, 0.16, { filter: 700 });
      }
      // Melodie: Motiv über zwei Takte, wiederholt sich
      const motifPos = (bar % 2) * 16 + pos;
      const phrase = Math.floor(bar / (s.chords.length * 2)) % 2;
      if (pos % 2 === 0 && this.rand(motifPos + phrase * 97) < s.density) {
        const degree = chord + Math.floor(this.rand(motifPos + 500 + phrase * 31) * 6) - 1;
        const len = this.rand(motifPos + 900) < 0.3 ? 4 : 2;
        voice(this.ctx, this.out, s.lead, midiFreq(this.note(degree, 1)), t, sixteenth * len, 0.06, { filter: 2600, release: 0.12 });
      }
      // Schlagzeug
      this.drums(pos, t, sixteenth);

      this.nextAt += sixteenth;
      this.step++;
    }
  }

  private drums(pos: number, t: number, sixteenth: number) {
    const ctx = this.ctx;
    const kick = (g = 0.5) => voice(ctx, this.out, 'sine', 110, t, 0.22, g, { slide: 0.35 });
    const hat = (g = 0.05) => voice(ctx, this.out, 'noise', 1, t, 0.04, g, { filter: 9000 });
    const snare = (g = 0.12) => voice(ctx, this.out, 'noise', 1, t, 0.14, g, { filter: 3200 });
    switch (this.spec.drums) {
      case 'soft':
        if (pos === 0 || pos === 10) kick(0.3);
        if (pos % 4 === 2) hat(0.03);
        break;
      case 'groove':
      case 'shuffle':
        if (pos === 0 || pos === 6 || pos === 8) kick(0.4);
        if (pos === 4 || pos === 12) snare(0.09);
        if (pos % 2 === 0) hat(0.03);
        break;
      case 'drive':
        if (pos % 4 === 0) kick(0.45);
        if (pos === 4 || pos === 12) snare(0.1);
        hat(pos % 2 === 0 ? 0.035 : 0.02);
        break;
      case 'heartbeat':
        if (pos === 0) kick(0.4);
        if (pos === 3) kick(0.25);
        void sixteenth;
        break;
    }
  }
}

function startMusic(key: string) {
  if (current === key && (seq || musicEl)) return;
  stopMusic();
  current = key;
  const file = files.get(key.replace(/\/([^/]+)$/, '/music-$1'));
  if (file) {
    musicEl = new Audio(file);
    musicEl.loop = true;
    musicEl.volume = prefs.muted ? 0 : Math.min(1, prefs.music * prefs.music);
    musicEl.play().catch(() => {});
    return;
  }
  const spec = musicSpecs.get(key);
  const ctx = ensure();
  if (!spec || !ctx || !musicBus || ctx.state !== 'running') return;
  seq = new Sequencer(ctx, spec, musicBus);
}

function stopMusic() {
  seq?.stop();
  seq = null;
  if (musicEl) {
    const el = musicEl;
    musicEl = null;
    el.pause();
  }
  current = null;
}

/**
 * Wählt die Hintergrundmusik: `setMusic('werwolf', 'night')`.
 * `null` schaltet sie aus. Gibt es die Stimmung nicht, läuft `main`.
 */
export function setMusic(gameId: string | null, track: string | null = 'main') {
  if (!gameId || !track) {
    wanted = null;
    stopMusic();
    return;
  }
  let key = `${gameId}/${track}`;
  if (!musicSpecs.has(key) && !files.has(`${gameId}/music-${track}`)) key = `${gameId}/main`;
  if (!musicSpecs.has(key) && !files.has(`${gameId}/music-main`)) {
    wanted = null;
    stopMusic();
    return;
  }
  wanted = key;
  if (unlocked) startMusic(key);
}
