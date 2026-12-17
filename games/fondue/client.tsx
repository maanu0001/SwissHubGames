import { useEffect, useRef, useState } from 'react';
import { avatarGlyph } from '../../packages/shared/src/avatars.ts';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import { radius, viewWidth } from './server.ts';
import './fondue.css';

interface BlobInfo {
  id: string;
  name: string;
  color: string;
  avatar: string;
  bot: boolean;
  best: number;
  kills: number;
  mass: number;
  alive: boolean;
}
interface FondueView {
  phase: 'countdown' | 'playing' | 'over';
  deadline: number | null;
  size: number;
  meIndex: number;
  blobs: BlobInfo[];
  feed: { id: number; text: string }[];
}
interface Frame {
  t: number;
  f: number;
  b: number[];
  p: number[];
  me: { alive: boolean; respawnAt: number; boostReady: number; mass: number } | null;
}

const ID = 'fondue';

interface Shown {
  x: number;
  y: number;
  m: number;
  boost: number;
  seen: number;
}

function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + (amount < 0 ? c * amount : (255 - c) * amount))));
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

function Arena({ view, frames, input, playing }: { view: FondueView; frames: GameViewProps['frames']; input: (i: unknown) => void; playing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const send = useRef(input);
  send.current = input;
  /** Wo der eigene Käse auf dem Bildschirm liegt (Anteil von Breite/Höhe). */
  const mePos = useRef({ x: 0.5, y: 0.5 });

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext('2d')!;
    let frame: Frame | null = frames.get() as Frame | null;
    const shown = new Map<number, Shown>();
    const cam = { x: viewRef.current.size / 2, y: viewRef.current.size / 2, w: 1400 };
    let raf = 0;
    let last = performance.now();
    let prevMass = 0;

    const unsub = frames.subscribe((f: Frame) => {
      if (!f || !Array.isArray(f.b)) return;
      // Töne: Wachsen und Geschlucktwerden
      if (f.me) {
        if (f.me.alive && prevMass && f.me.mass > prevMass + 8) sfx('thud', ID);
        else if (f.me.alive && f.me.mass > prevMass && prevMass) sfx('eat', ID);
        if (!f.me.alive && frame?.me?.alive) sfx('fail', ID);
        prevMass = f.me.alive ? f.me.mass : 0;
      }
      frame = f;
    });

    const resize = () => {
      const r = wrap.current!.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current!);

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const v = viewRef.current;
      const W = cv.width;
      const H = cv.height;
      const k = 1 - Math.exp(-dt * 14);

      // Positionen weich nachführen
      const live = new Set<number>();
      if (frame) {
        const b = frame.b;
        for (let i = 0; i < b.length; i += 5) {
          const idx = b[i];
          live.add(idx);
          const s = shown.get(idx);
          if (!s || Math.hypot(s.x - b[i + 1], s.y - b[i + 2]) > 600) shown.set(idx, { x: b[i + 1], y: b[i + 2], m: b[i + 3], boost: b[i + 4], seen: now });
          else {
            s.x += (b[i + 1] - s.x) * k;
            s.y += (b[i + 2] - s.y) * k;
            s.m += (b[i + 3] - s.m) * k;
            s.boost = b[i + 4];
            s.seen = now;
          }
        }
      }
      for (const idx of [...shown.keys()]) if (!live.has(idx)) shown.delete(idx);

      const focus = frame ? shown.get(frame.f) : undefined;
      if (focus) {
        cam.x += (focus.x - cam.x) * Math.min(1, k * 1.4);
        cam.y += (focus.y - cam.y) * Math.min(1, k * 1.4);
        const target = viewWidth(radius(focus.m)) * (W / H < 1 ? 0.7 : 1);
        cam.w += (target - cam.w) * Math.min(1, dt * 2);
      }
      // Kamera nicht weiter als nötig über den Rand schieben
      {
        const halfW = cam.w / 2;
        const halfH = (cam.w * H) / W / 2;
        const pad = 80;
        cam.x = v.size + 2 * pad > cam.w ? Math.min(v.size + pad - halfW, Math.max(halfW - pad, cam.x)) : v.size / 2;
        cam.y = v.size + 2 * pad > halfH * 2 ? Math.min(v.size + pad - halfH, Math.max(halfH - pad, cam.y)) : v.size / 2;
      }
      const scale = W / cam.w;
      const toX = (x: number) => (x - cam.x) * scale + W / 2;
      const toY = (y: number) => (y - cam.y) * scale + H / 2;

      // Hintergrund: ausserhalb dunkel, das Caquelon warm
      g.fillStyle = '#07080c';
      g.fillRect(0, 0, W, H);
      const ax = toX(0);
      const ay = toY(0);
      const as = v.size * scale;
      const grad = g.createRadialGradient(toX(v.size / 2), toY(v.size / 2), 0, toX(v.size / 2), toY(v.size / 2), as * 0.75);
      grad.addColorStop(0, '#2a1d0c');
      grad.addColorStop(1, '#140e07');
      g.fillStyle = grad;
      g.beginPath();
      g.roundRect(ax, ay, as, as, 60 * scale);
      g.fill();
      // feines Raster wie auf swisshub.gg
      g.strokeStyle = 'rgba(255, 214, 140, 0.05)';
      g.lineWidth = 1;
      const stepW = 100;
      const x0 = Math.max(0, Math.floor((cam.x - cam.w / 2) / stepW) * stepW);
      const x1 = Math.min(v.size, cam.x + cam.w / 2);
      const hh = (cam.w * H) / W / 2;
      const y0 = Math.max(0, Math.floor((cam.y - hh) / stepW) * stepW);
      const y1 = Math.min(v.size, cam.y + hh);
      g.beginPath();
      for (let x = x0; x <= x1; x += stepW) {
        g.moveTo(toX(x), toY(Math.max(0, cam.y - hh)));
        g.lineTo(toX(x), toY(y1));
      }
      for (let y = y0; y <= y1; y += stepW) {
        g.moveTo(toX(Math.max(0, cam.x - cam.w / 2)), toY(y));
        g.lineTo(toX(x1), toY(y));
      }
      g.stroke();
      g.strokeStyle = 'rgba(200, 18, 25, 0.75)';
      g.lineWidth = Math.max(2, 10 * scale);
      g.beginPath();
      g.roundRect(ax, ay, as, as, 60 * scale);
      g.stroke();

      // Brot, Kartoffeln, Cornichons
      if (frame) {
        const p = frame.p;
        for (let i = 0; i < p.length; i += 3) {
          const x = toX(p[i]);
          const y = toY(p[i + 1]);
          if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
          const kind = p[i + 2];
          if (kind === 0) {
            const s = 11 * scale;
            g.fillStyle = '#d9a45b';
            g.beginPath();
            g.roundRect(x - s / 2, y - s / 2, s, s, 3 * scale);
            g.fill();
            g.fillStyle = '#f3d29b';
            g.fillRect(x - s / 2 + 2 * scale, y - s / 2 + 2 * scale, s - 4 * scale, s / 3);
          } else if (kind === 1) {
            g.fillStyle = '#e8d49a';
            g.beginPath();
            g.ellipse(x, y, 10 * scale, 8 * scale, 0.4, 0, Math.PI * 2);
            g.fill();
          } else {
            g.fillStyle = '#7fa23a';
            g.beginPath();
            g.ellipse(x, y, 15 * scale, 7 * scale, -0.6, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = '#a6c95a';
            g.beginPath();
            g.ellipse(x - 3 * scale, y - 2 * scale, 6 * scale, 2.5 * scale, -0.6, 0, Math.PI * 2);
            g.fill();
          }
        }
      }

      // Käsekugeln, kleine zuerst
      const order = [...shown.entries()].sort((a, b) => a[1].m - b[1].m);
      for (const [idx, s] of order) {
        const info = v.blobs[idx];
        if (!info) continue;
        const x = toX(s.x);
        const y = toY(s.y);
        const r = radius(s.m) * scale;
        if (x + r < 0 || y + r < 0 || x - r > W || y - r > H) continue;
        if (s.boost) {
          g.fillStyle = 'rgba(255, 220, 150, 0.18)';
          g.beginPath();
          g.arc(x, y, r * 1.35, 0, Math.PI * 2);
          g.fill();
        }
        const body = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
        body.addColorStop(0, shade(info.color, 0.45));
        body.addColorStop(1, info.color);
        g.fillStyle = body;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = Math.max(2, r * 0.08);
        g.strokeStyle = shade(info.color, -0.35);
        g.stroke();
        // Käselöcher
        g.fillStyle = 'rgba(0, 0, 0, 0.12)';
        for (const [hx, hy, hr] of [[0.45, -0.3, 0.13], [-0.5, 0.35, 0.1], [0.3, 0.55, 0.08]]) {
          g.beginPath();
          g.arc(x + hx * r, y + hy * r, hr * r, 0, Math.PI * 2);
          g.fill();
        }
        const glyph = avatarGlyph(info.avatar);
        if (glyph && r > 9) {
          g.font = `${Math.round(r * 0.95)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          // Farbige Emojis übernehmen die Deckkraft von fillStyle – also voll deckend.
          g.fillStyle = '#fff';
          g.fillText(glyph, x, y - (r > 34 ? r * 0.12 : 0));
        }
        if (r > 22) {
          const fs = Math.max(11, Math.min(26, r * 0.32));
          g.font = `700 ${fs}px Inter, sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineWidth = Math.max(2, fs * 0.18);
          g.strokeStyle = 'rgba(10, 11, 16, 0.75)';
          const ty = y + (r > 34 ? r * 0.55 : r + fs);
          g.strokeText(info.name, x, ty);
          g.fillStyle = '#fff';
          g.fillText(info.name, x, ty);
        }
        if (idx === v.meIndex) {
          mePos.current = { x: x / W, y: y / H };
          g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
          g.lineWidth = Math.max(1.5, 2.5 * Math.min(1, scale * 2));
          g.setLineDash([6, 6]);
          g.beginPath();
          g.arc(x, y, r + 6, 0, Math.PI * 2);
          g.stroke();
          g.setLineDash([]);
        }
      }

      // Mini-Karte
      const mm = Math.min(W, H) * 0.2;
      const mx = W - mm - 12;
      const my = H - mm - 12;
      g.fillStyle = 'rgba(10, 11, 16, 0.6)';
      g.strokeStyle = 'rgba(255, 255, 255, 0.15)';
      g.lineWidth = 1;
      g.beginPath();
      g.roundRect(mx, my, mm, mm, 8);
      g.fill();
      g.stroke();
      for (const [idx, s] of shown) {
        const info = v.blobs[idx];
        if (!info) continue;
        g.fillStyle = idx === v.meIndex ? '#fff' : info.color;
        g.beginPath();
        g.arc(mx + (s.x / v.size) * mm, my + (s.y / v.size) * mm, Math.max(2, (radius(s.m) / v.size) * mm), 0, Math.PI * 2);
        g.fill();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      unsub();
      ro.disconnect();
    };
  }, [frames]);

  // Steuern: Richtung vom eigenen Käse zum Zeiger
  useEffect(() => {
    if (!playing) return;
    const cv = canvas.current!;
    let aim = { x: 0, y: 0 };
    let sent = { x: 9, y: 9 };
    const update = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width * mePos.current.x);
      const dy = e.clientY - (r.top + r.height * mePos.current.y);
      const reach = Math.min(r.width, r.height) * 0.3;
      aim = { x: dx / reach, y: dy / reach };
    };
    const id = setInterval(() => {
      if (Math.abs(aim.x - sent.x) + Math.abs(aim.y - sent.y) < 0.04) return;
      sent = aim;
      send.current({ t: 'aim', x: Math.round(aim.x * 100) / 100, y: Math.round(aim.y * 100) / 100 });
    }, 60);
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        send.current({ t: 'boost' });
        sfx('whoosh', ID);
      }
    };
    cv.addEventListener('pointermove', update);
    cv.addEventListener('pointerdown', update);
    window.addEventListener('keydown', key);
    return () => {
      clearInterval(id);
      cv.removeEventListener('pointermove', update);
      cv.removeEventListener('pointerdown', update);
      window.removeEventListener('keydown', key);
    };
  }, [playing]);

  return (
    <div className="fd-arena" ref={wrap}>
      <canvas ref={canvas} className="fd-canvas" aria-label="Arena" />
    </div>
  );
}

function useLatestFrame(frames: GameViewProps['frames']) {
  const [f, setF] = useState<Frame | null>(() => frames.get());
  useEffect(() => {
    let pending: Frame | null = null;
    const unsub = frames.subscribe((x: Frame) => (pending = x));
    // HUD nur viermal pro Sekunde aktualisieren
    const id = setInterval(() => pending && setF(pending), 250);
    return () => {
      unsub();
      clearInterval(id);
    };
  }, [frames]);
  return f;
}

function View({ view, frames, input, room }: GameViewProps<FondueView>) {
  const f = useLatestFrame(frames);
  const isPlayer = view.meIndex >= 0;
  const playing = isPlayer && view.phase === 'playing' && room.phase === 'playing';
  const masses = new Map<number, number>();
  if (f) for (let i = 0; i < f.b.length; i += 5) masses.set(f.b[i], f.b[i + 3]);
  const board = view.blobs
    .map((b, i) => ({ ...b, now: Math.round(masses.get(i) ?? 0), i }))
    .sort((a, b) => b.now - a.now)
    .slice(0, 6);
  const mine = f?.me;
  const now = f?.t ?? 0;
  const respawnIn = mine && !mine.alive ? Math.max(0, Math.ceil((mine.respawnAt - now) / 1000)) : 0;
  const boostReady = mine ? mine.boostReady <= now : false;
  const meInfo = view.blobs[view.meIndex];

  const lastFeed = useRef(view.feed.at(-1)?.id ?? 0);
  useEffect(() => {
    for (const e of view.feed) if (e.id > lastFeed.current && meInfo && e.text.startsWith(`${meInfo.name} hat`)) sfx('success', ID);
    lastFeed.current = view.feed.at(-1)?.id ?? lastFeed.current;
  }, [view.feed, meInfo]);

  return (
    <div className="fd">
      <div className="fd-stage">
        <Arena view={view} frames={frames} input={input} playing={playing} />

        <div className="fd-hud fd-board" aria-label="Rangliste">
          <p className="meta">Jetzt am grössten</p>
          <ol>
            {board.map((b) => (
              <li key={b.id} className={b.i === view.meIndex ? 'me' : ''}>
                <span className="dot" style={{ background: b.color }} />
                <span className="n">{b.name}</span>
                <strong className="numeric">{b.now || '–'}</strong>
              </li>
            ))}
          </ol>
        </div>

        <div className="fd-hud fd-feed">
          {view.feed.slice(-4).map((e) => (
            <p key={e.id}>{e.text}</p>
          ))}
        </div>

        {isPlayer && mine && (
          <div className="fd-hud fd-me">
            <span className="meta">Deine Masse</span>
            <strong className="numeric">{mine.alive ? mine.mass : 0}</strong>
            <span className="meta">Rekord {meInfo?.best ?? 0}</span>
          </div>
        )}

        {playing && (
          <button
            type="button"
            className={`fd-boost${boostReady ? ' ready' : ''}`}
            onPointerDown={(e) => {
              e.preventDefault();
              input({ t: 'boost' });
              sfx('whoosh', ID);
            }}
            aria-label="Schwung"
          >
            Schwung
            <small>Leertaste</small>
          </button>
        )}

        {view.phase === 'countdown' && (
          <div className="fd-overlay">
            <p className="meta-brand">Gleich geht's los</p>
            <h2>Friss Brot. Werde gross.</h2>
            <p className="muted">Maus oder Finger zeigen die Richtung · Leertaste für Schwung</p>
          </div>
        )}
        {isPlayer && mine && !mine.alive && view.phase === 'playing' && (
          <div className="fd-overlay danger">
            <h2>Geschluckt!</h2>
            <p className="muted">Du tauchst in {respawnIn} s wieder auf.</p>
          </div>
        )}
      </div>
      {!isPlayer && <p className="muted">Du schaust zu – die Kamera folgt der grössten Kugel.</p>}
      {view.phase === 'over' && (
        <div className="fd-final">
          {[...view.blobs]
            .sort((a, b) => b.best - a.best)
            .map((b) => (
              <span key={b.id} className="badge">
                <Avatar name={b.name} color={b.color} avatar={b.avatar} size="sm" /> {b.name}: {b.best}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

function Cover() {
  return (
    <div className="fd-cover" aria-hidden="true">
      <svg viewBox="0 0 300 160" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="fdc-bg" cx="50%" cy="40%" r="70%">
            <stop offset="0" stopColor="#3a2810" />
            <stop offset="1" stopColor="#140e07" />
          </radialGradient>
          <radialGradient id="fdc-a" cx="35%" cy="30%" r="75%">
            <stop offset="0" stopColor="#fff1c2" />
            <stop offset="1" stopColor="#f6bd60" />
          </radialGradient>
          <radialGradient id="fdc-b" cx="35%" cy="30%" r="75%">
            <stop offset="0" stopColor="#ffd0d2" />
            <stop offset="1" stopColor="#ff5a5f" />
          </radialGradient>
        </defs>
        <rect width="300" height="160" fill="url(#fdc-bg)" />
        <circle className="fd-cover-big" cx="150" cy="88" r="52" fill="url(#fdc-a)" stroke="#b9822c" strokeWidth="4" />
        <circle cx="132" cy="70" r="8" fill="rgb(0 0 0 / 0.12)" />
        <circle cx="172" cy="104" r="6" fill="rgb(0 0 0 / 0.12)" />
        <circle className="fd-cover-flee" cx="240" cy="48" r="20" fill="url(#fdc-b)" stroke="#a3262a" strokeWidth="3" />
        <circle className="fd-cover-flee b" cx="60" cy="120" r="14" fill="#4ea8ff" stroke="#2b6aa8" strokeWidth="3" />
        {[[40, 40], [90, 30], [220, 120], [260, 100], [200, 30], [30, 80], [100, 140], [250, 145]].map(([x, y], i) => (
          <rect key={i} x={x} y={y} width="9" height="9" rx="2" fill="#d9a45b" />
        ))}
      </svg>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Deine Käsekugel folgt der Maus oder deinem Finger.',
    'Brotwürfel, Kartoffeln und Cornichons lassen dich wachsen.',
    'Ab einem Fünftel grösser schluckst du andere Kugeln – und umgekehrt.',
    'Leertaste oder «Schwung»: kurzer Satz nach vorn, kostet etwas Masse.',
    'Es zählt die grösste Masse, die du im Spiel erreicht hast.',
  ],
  music: {
    main: { bpm: 124, root: 52, scale: 'minor', chords: [0, 5, 2, 6], lead: 'square', pad: 'sawtooth', bass: true, drums: 'drive', density: 0.35, seed: 33, level: 0.6 },
  },
  sfx: {
    eat: { wave: 'sine', notes: [14], dur: 0.05, gain: 0.08, slide: 1.5 },
    thud: { wave: 'triangle', notes: [-5, 2], step: 0.05, dur: 0.18, gain: 0.3 },
  },
};

export default module;
