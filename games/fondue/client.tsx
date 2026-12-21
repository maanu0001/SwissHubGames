import { useEffect, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar, drawAvatar } from '../ui-kit.tsx';
import { radius, viewWidth } from './server.ts';
import './fondue.css';
import { attachTouchStick } from '../touch-stick.ts';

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
  /** Pro Teil: Besitzer, Teil-ID, x, y, Masse */
  c: number[];
  /** Ausgespuckter Käse: ID, x, y, Besitzer */
  g?: number[];
  p: number[];
  me: { alive: boolean; respawnAt: number; mass: number; parts: number; canSplit: boolean } | null;
}

const ID = 'fondue';

interface Shown {
  owner: number;
  x: number;
  y: number;
  m: number;
  seen: number;
  /** Zufällige Phase fürs Wabbeln, damit nicht alle gleich schwappen. */
  seed: number;
  /** Letzte Bewegung, für die Verformung in Fahrtrichtung. */
  vx: number;
  vy: number;
}

function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + (amount < 0 ? c * amount : (255 - c) * amount))));
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

/**
 * Zeichnet einen Klecks flüssigen Käse: weicher, wabbelnder Rand, leicht in
 * Fahrtrichtung gezogen, unten ein paar Tropfen.
 */
function cheesePath(g: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, seed: number, vx: number, vy: number) {
  const n = Math.max(18, Math.min(64, Math.round(r * 0.9)));
  const sp = Math.hypot(vx, vy);
  const stretch = Math.min(0.12, sp / 4000);
  const ang = Math.atan2(vy, vx);
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const wob =
      0.035 * Math.sin(a * 3 + t * 2.1 + seed) +
      0.025 * Math.sin(a * 5 - t * 2.9 + seed * 1.7) +
      0.015 * Math.sin(a * 8 + t * 4.3 + seed * 0.6);
    const dir = Math.cos(a - ang);
    const rr = r * (1 + wob + stretch * dir * Math.abs(dir));
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
}

function Arena({ view, frames, input, action, playing, feedRef }: { view: FondueView; frames: GameViewProps['frames']; input: (i: unknown) => void; action: (a: unknown) => void; playing: boolean; feedRef: { current: (() => void) | null } }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const send = useRef(input);
  send.current = input;
  // Teilen geht als Aktion: Eingaben sind «volatile» und dürfen verloren gehen, ein Tastendruck nicht.
  const act = useRef(action);
  act.current = action;
  /** Wo die Mitte des eigenen Käses auf dem Bildschirm liegt (Anteil von Breite/Höhe). */
  const mePos = useRef({ x: 0.5, y: 0.5 });

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext('2d')!;
    let frame: Frame | null = frames.get() as Frame | null;
    const shown = new Map<number, Shown>();
    const globShown = new Map<number, { x: number; y: number; seen: number }>();
    const cam = { x: viewRef.current.size / 2, y: viewRef.current.size / 2, w: 1400 };
    let raf = 0;
    let last = performance.now();
    let prevMass = 0;
    let prevParts = 1;

    const unsub = frames.subscribe((f: Frame) => {
      if (!f || !Array.isArray(f.c)) return;
      // Töne: Wachsen, Teilen und Geschlucktwerden
      if (f.me) {
        if (f.me.alive && prevMass && f.me.mass > prevMass + 8) sfx('thud', ID);
        else if (f.me.alive && f.me.mass > prevMass && prevMass) sfx('eat', ID);
        if (!f.me.alive && frame?.me?.alive) sfx('fail', ID);
        if (f.me.alive && f.me.parts < prevParts) sfx('merge', ID);
        prevMass = f.me.alive ? f.me.mass : 0;
        prevParts = f.me.parts;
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
      const t = now / 1000;
      const v = viewRef.current;
      const W = cv.width;
      const H = cv.height;
      const k = 1 - Math.exp(-dt * 14);

      // Positionen weich nachführen
      const live = new Set<number>();
      if (frame) {
        const c = frame.c;
        for (let i = 0; i < c.length; i += 5) {
          const id = c[i + 1];
          live.add(id);
          const s = shown.get(id);
          if (!s) {
            // Neuer Teil (z. B. nach dem Teilen): beim Geschwister starten, damit er herausschiesst.
            let sx = c[i + 2];
            let sy = c[i + 3];
            for (const o of shown.values()) {
              if (o.owner === c[i] && Math.hypot(o.x - sx, o.y - sy) < radius(o.m) * 3) {
                sx = o.x;
                sy = o.y;
                break;
              }
            }
            shown.set(id, { owner: c[i], x: sx, y: sy, m: c[i + 4], seen: now, seed: (id * 2.39) % 6.28, vx: 0, vy: 0 });
          } else if (Math.hypot(s.x - c[i + 2], s.y - c[i + 3]) > 900) {
            Object.assign(s, { x: c[i + 2], y: c[i + 3], m: c[i + 4], vx: 0, vy: 0, seen: now });
          } else {
            const nx = s.x + (c[i + 2] - s.x) * k;
            const ny = s.y + (c[i + 3] - s.y) * k;
            if (dt > 0) {
              s.vx += ((nx - s.x) / dt - s.vx) * Math.min(1, dt * 8);
              s.vy += ((ny - s.y) / dt - s.vy) * Math.min(1, dt * 8);
            }
            s.x = nx;
            s.y = ny;
            s.m += (c[i + 4] - s.m) * k;
            s.seen = now;
          }
        }
      }
      for (const id of [...shown.keys()]) if (!live.has(id)) shown.delete(id);

      // Kamera: Schwerpunkt aller eigenen (bzw. verfolgten) Teile
      let fx = 0;
      let fy = 0;
      let fm = 0;
      let spread = 0;
      if (frame) {
        for (const s of shown.values()) {
          if (s.owner !== frame.f) continue;
          fx += s.x * s.m;
          fy += s.y * s.m;
          fm += s.m;
        }
        if (fm > 0) {
          fx /= fm;
          fy /= fm;
          for (const s of shown.values()) if (s.owner === frame.f) spread = Math.max(spread, Math.hypot(s.x - fx, s.y - fy) + radius(s.m));
          cam.x += (fx - cam.x) * Math.min(1, k * 1.4);
          cam.y += (fy - cam.y) * Math.min(1, k * 1.4);
          const target = viewWidth(Math.max(radius(fm), spread)) * (W / H < 1 ? 0.7 : 1);
          cam.w += (target - cam.w) * Math.min(1, dt * 2);
        }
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
      if (fm > 0 && frame && frame.f === v.meIndex) mePos.current = { x: toX(fx) / W, y: toY(fy) / H };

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

      // Ausgespuckter Käse (W): kleine, glänzende Tropfen
      if (frame?.g) {
        const gl = frame.g;
        for (let i = 0; i < gl.length; i += 4) {
          const info = v.blobs[gl[i + 3]];
          const id = gl[i];
          let gs = globShown.get(id);
          if (!gs) globShown.set(id, (gs = { x: gl[i + 1], y: gl[i + 2], seen: now }));
          gs.x += (gl[i + 1] - gs.x) * k;
          gs.y += (gl[i + 2] - gs.y) * k;
          gs.seen = now;
          const x = toX(gs.x);
          const y = toY(gs.y);
          const r = radius(12) * scale;
          if (x < -r || y < -r || x > W + r || y > H + r) continue;
          const col = info?.color ?? '#f6bd60';
          cheesePath(g, x, y, r, t * 1.6, id, 0, 0);
          g.fillStyle = col;
          g.fill();
          g.lineWidth = Math.max(1.5, r * 0.12);
          g.strokeStyle = shade(col, -0.3);
          g.stroke();
          g.fillStyle = 'rgba(255,255,255,0.35)';
          g.beginPath();
          g.ellipse(x - r * 0.3, y - r * 0.35, r * 0.3, r * 0.15, -0.5, 0, Math.PI * 2);
          g.fill();
        }
        for (const [id, gs] of globShown) if (now - gs.seen > 500) globShown.delete(id);
      }

      const cells = [...shown.values()].sort((a, b) => a.m - b.m);

      // Käsefäden zwischen Teilen desselben Spielers
      for (let i = 0; i < cells.length; i++) {
        for (let j = i + 1; j < cells.length; j++) {
          const a = cells[i];
          const b = cells[j];
          if (a.owner !== b.owner) continue;
          const ra = radius(a.m);
          const rb = radius(b.m);
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          const gap = d - ra - rb;
          if (gap > 140) continue;
          const info = v.blobs[a.owner];
          if (!info) continue;
          const alpha = Math.max(0, 0.55 * (1 - gap / 140));
          g.strokeStyle = shade(info.color, -0.05).replace('rgb', 'rgba').replace(')', `, ${alpha})`);
          g.lineCap = 'round';
          const sag = Math.sin(t * 3 + a.seed) * 6 * scale;
          const mx = (toX(a.x) + toX(b.x)) / 2;
          const my = (toY(a.y) + toY(b.y)) / 2 + 10 * scale + sag;
          for (const w of [0.35, 0.18]) {
            g.lineWidth = Math.max(1, Math.min(ra, rb) * w * scale);
            g.beginPath();
            g.moveTo(toX(a.x), toY(a.y));
            g.quadraticCurveTo(mx, my, toX(b.x), toY(b.y));
            g.stroke();
          }
        }
      }

      // Käse, kleine zuerst
      const placed = new Set<number>();
      for (const s of cells) {
        const info = v.blobs[s.owner];
        if (!info) continue;
        const x = toX(s.x);
        const y = toY(s.y);
        const r = radius(s.m) * scale;
        if (x + r < 0 || y + r < 0 || x - r > W || y - r > H) continue;

        // Schatten und Tropfen
        g.fillStyle = 'rgba(0, 0, 0, 0.28)';
        g.beginPath();
        g.ellipse(x, y + r * 0.12, r * 1.02, r * 0.98, 0, 0, Math.PI * 2);
        g.fill();
        const dark = shade(info.color, -0.3);
        g.fillStyle = dark;
        for (let d = 0; d < 3; d++) {
          const a = Math.PI * (0.3 + d * 0.2) + Math.sin(s.seed + d) * 0.12;
          const len = r * (0.18 + 0.1 * (0.5 + 0.5 * Math.sin(t * 1.3 + s.seed * 3 + d * 2)));
          const bx = x + Math.cos(a) * r * 0.92;
          const by = y + Math.sin(a) * r * 0.92;
          const w = r * 0.09;
          g.beginPath();
          g.moveTo(bx - w, by);
          g.quadraticCurveTo(bx - w * 0.6, by + len, bx, by + len + w);
          g.quadraticCurveTo(bx + w * 0.6, by + len, bx + w, by);
          g.closePath();
          g.fill();
          g.beginPath();
          g.arc(bx, by + len + w * 0.4, w * 0.75, 0, Math.PI * 2);
          g.fill();
        }

        // Körper: wabbelnder, glänzender Käse
        cheesePath(g, x, y, r, t, s.seed, s.vx, s.vy);
        const body = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.05, x, y, r * 1.05);
        body.addColorStop(0, shade(info.color, 0.55));
        body.addColorStop(0.55, info.color);
        body.addColorStop(1, shade(info.color, -0.18));
        g.fillStyle = body;
        g.fill();
        g.lineWidth = Math.max(2, r * 0.07);
        g.strokeStyle = dark;
        g.stroke();
        // Glanz
        g.fillStyle = 'rgba(255, 255, 255, 0.28)';
        g.beginPath();
        g.ellipse(x - r * 0.35, y - r * 0.48, r * 0.28, r * 0.12, -0.5, 0, Math.PI * 2);
        g.fill();
        // Blasen im geschmolzenen Käse
        g.fillStyle = 'rgba(255, 255, 255, 0.14)';
        for (let bI = 0; bI < 3; bI++) {
          const ph = (t * 0.35 + s.seed + bI * 0.33) % 1;
          const bx = x + Math.sin(s.seed * 5 + bI * 2.1) * r * 0.45;
          const by = y + r * 0.45 - ph * r * 0.9;
          g.beginPath();
          g.arc(bx, by, r * 0.05 * (1 - ph) + 1, 0, Math.PI * 2);
          g.fill();
        }

        // Avatar und Name nur auf dem grössten Teil jedes Spielers
        const isLargest = !placed.has(s.owner) && ![...shown.values()].some((o) => o.owner === s.owner && o.m > s.m);
        if (isLargest) {
          placed.add(s.owner);
          if (r > 9) drawAvatar(g, info.avatar, x, y - (r > 34 ? r * 0.12 : 0), r * 1.05);
          if (r > 22) {
            const fs = Math.max(11, Math.min(26, r * 0.3));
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
        }
        if (s.owner === v.meIndex) {
          g.strokeStyle = 'rgba(255, 255, 255, 0.8)';
          g.lineWidth = Math.max(1.5, 2.5 * Math.min(1, scale * 2));
          g.setLineDash([6, 6]);
          g.beginPath();
          g.arc(x, y, r + 7, 0, Math.PI * 2);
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
      for (const s of shown.values()) {
        const info = v.blobs[s.owner];
        if (!info) continue;
        g.fillStyle = s.owner === v.meIndex ? '#fff' : info.color;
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

  // Steuern: Richtung von der Mitte des eigenen Käses zum Zeiger
  useEffect(() => {
    if (!playing) return;
    const cv = canvas.current!;
    let aim = { x: 0, y: 0 };
    let sent = { x: 9, y: 9 };
    let pointer: { x: number; y: number } | null = null;
    let stick: { x: number; y: number } | null = null;
    const recompute = () => {
      if (stick) {
        aim = stick;
        return;
      }
      if (!pointer) return;
      const r = cv.getBoundingClientRect();
      const dx = pointer.x - (r.left + r.width * mePos.current.x);
      const dy = pointer.y - (r.top + r.height * mePos.current.y);
      const reach = Math.min(r.width, r.height) * 0.3;
      aim = { x: dx / reach, y: dy / reach };
    };
    const update = (e: PointerEvent) => {
      // Finger steuern über den Joystick (siehe unten)
      if (e.pointerType === 'touch') return;
      stick = null;
      pointer = { x: e.clientX, y: e.clientY };
      recompute();
    };
    const id = setInterval(() => {
      // Der Käse bewegt sich unter dem stillen Zeiger – Richtung laufend neu rechnen.
      recompute();
      if (Math.abs(aim.x - sent.x) + Math.abs(aim.y - sent.y) < 0.04) return;
      sent = aim;
      send.current({ t: 'aim', x: Math.round(aim.x * 100) / 100, y: Math.round(aim.y * 100) / 100 });
    }, 60);
    let lastFeed = 0;
    const feed = () => {
      // Gedrückt halten füttert laufend – aber nicht schneller, als der Server Aktionen annimmt.
      const t = performance.now();
      if (t - lastFeed < 150) return;
      lastFeed = t;
      recompute();
      act.current({ type: 'feed', x: Math.round(aim.x * 100) / 100, y: Math.round(aim.y * 100) / 100 });
      sfx('feed', ID);
    };
    feedRef.current = feed;
    const key = (e: KeyboardEvent) => {
      if (e.code === 'KeyW' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        feed();
        return;
      }
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        if (e.repeat) return;
        recompute();
        sent = aim;
        send.current({ t: 'aim', x: Math.round(aim.x * 100) / 100, y: Math.round(aim.y * 100) / 100 });
        act.current({ type: 'split', x: Math.round(aim.x * 100) / 100, y: Math.round(aim.y * 100) / 100 });
        sfx('whoosh', ID);
      }
    };
    cv.addEventListener('pointermove', update);
    cv.addEventListener('pointerdown', update);
    window.addEventListener('keydown', key);
    // Der Stick ist voll ausgelenkt = volle Fahrt; die Richtung bleibt nach dem Loslassen stehen
    const detachStick = attachTouchStick(cv, {
      onMove: (v) => {
        pointer = null;
        stick = { x: v.x * 1.05, y: v.y * 1.05 };
      },
    });
    return () => {
      clearInterval(id);
      detachStick();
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

function View({ view, frames, input, send, room }: GameViewProps<FondueView>) {
  const f = useLatestFrame(frames);
  const feedRef = useRef<(() => void) | null>(null);
  const feedHold = useRef<number | undefined>(undefined);
  useEffect(() => () => clearInterval(feedHold.current), []);
  const isPlayer = view.meIndex >= 0;
  const playing = isPlayer && view.phase === 'playing' && room.phase === 'playing';
  const masses = new Map<number, number>();
  if (f) for (let i = 0; i < f.c.length; i += 5) masses.set(f.c[i], (masses.get(f.c[i]) ?? 0) + f.c[i + 4]);
  const board = view.blobs
    .map((b, i) => ({ ...b, now: Math.round(masses.get(i) ?? 0), i }))
    .sort((a, b) => b.now - a.now)
    .slice(0, 6);
  const mine = f?.me;
  const now = f?.t ?? 0;
  const respawnIn = mine && !mine.alive ? Math.max(0, Math.ceil((mine.respawnAt - now) / 1000)) : 0;
  const canSplit = Boolean(mine?.alive && mine.canSplit);
  const meInfo = view.blobs[view.meIndex];

  const lastFeed = useRef(view.feed.at(-1)?.id ?? 0);
  useEffect(() => {
    for (const e of view.feed) if (e.id > lastFeed.current && meInfo && e.text.startsWith(`${meInfo.name} hat`)) sfx('success', ID);
    lastFeed.current = view.feed.at(-1)?.id ?? lastFeed.current;
  }, [view.feed, meInfo]);

  return (
    <div className="fd">
      <div className="fd-stage">
        <Arena view={view} frames={frames} input={input} action={send} playing={playing} feedRef={feedRef} />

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
            <span className="meta">
              Rekord {meInfo?.best ?? 0}
              {mine.alive && mine.parts > 1 ? ` · ${mine.parts} Teile` : ''}
            </span>
          </div>
        )}

        {playing && (
          <button
            type="button"
            className={`fd-boost${canSplit ? ' ready' : ''}`}
            onPointerDown={(e) => {
              e.preventDefault();
              send({ type: 'split' });
              sfx('whoosh', ID);
            }}
            aria-label="Teilen"
          >
            Teilen
            <small>Leertaste</small>
          </button>
        )}
        {playing && (
          <button
            type="button"
            className={`fd-boost fd-feed-btn${mine?.alive && mine.mass >= 32 ? ' ready' : ''}`}
            onPointerDown={(e) => {
              e.preventDefault();
              feedRef.current?.();
              // Gedrückt halten füttert laufend (wie W halten)
              clearInterval(feedHold.current);
              feedHold.current = window.setInterval(() => feedRef.current?.(), 160);
            }}
            onPointerUp={() => clearInterval(feedHold.current)}
            onPointerLeave={() => clearInterval(feedHold.current)}
            onPointerCancel={() => clearInterval(feedHold.current)}
            onContextMenu={(e) => e.preventDefault()}
            aria-label="Füttern"
          >
            Füttern
            <small>W</small>
          </button>
        )}

        {view.phase === 'countdown' && (
          <div className="fd-overlay">
            <p className="meta-brand">Gleich geht's los</p>
            <h2>Friss Brot. Werde gross.</h2>
            <p className="muted">Maus oder Daumen-Joystick zeigen die Richtung · Leertaste teilt · W füttert</p>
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
        <g className="fd-cover-big">
          <path d="M150 34 C 182 33, 204 58, 203 88 C 204 112, 190 130, 176 136 C 172 150, 166 156, 162 141 C 156 143, 146 143, 140 141 C 136 158, 128 160, 126 139 C 108 132, 96 114, 97 88 C 97 58, 120 35, 150 34 Z" fill="url(#fdc-a)" stroke="#b9822c" strokeWidth="4" />
          <ellipse cx="128" cy="58" rx="16" ry="7" fill="rgb(255 255 255 / 0.35)" transform="rotate(-25 128 58)" />
          <circle cx="132" cy="80" r="8" fill="rgb(0 0 0 / 0.12)" />
          <circle cx="172" cy="104" r="6" fill="rgb(0 0 0 / 0.12)" />
        </g>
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
    'Dein flüssiger Käse folgt der Maus. Auf dem Handy: Daumen irgendwo aufs Feld legen und ziehen (Joystick).',
    'Brotwürfel, Kartoffeln und Cornichons lassen dich wachsen.',
    'Ab einem Viertel grösser schluckst du andere Käse – und umgekehrt.',
    'Leertaste oder «Teilen»: Dein Käse teilt sich, die Hälfte schiesst nach vorn. Bis zu 16 Teile.',
    'Nach ein paar Sekunden fliessen deine Teile wieder zusammen.',
    'W oder «Füttern»: Du spuckst ein Stück Käse aus – zum Füttern von Freunden oder als Köder.',
    'Es zählt die grösste Masse, die du im Spiel erreicht hast.',
  ],
  music: {
    main: { bpm: 124, root: 52, scale: 'minor', chords: [0, 5, 2, 6], lead: 'square', pad: 'sawtooth', bass: true, drums: 'drive', density: 0.35, seed: 33, level: 0.6 },
  },
  sfx: {
    eat: { wave: 'sine', notes: [14], dur: 0.05, gain: 0.08, slide: 1.5 },
    thud: { wave: 'triangle', notes: [-5, 2], step: 0.05, dur: 0.18, gain: 0.3 },
    feed: { wave: 'sine', notes: [5], dur: 0.05, gain: 0.07, slide: 0.6 },
    merge: { wave: 'sine', notes: [0, 7], step: 0.06, dur: 0.16, gain: 0.12, slide: 0.7 },
  },
};

export default module;
