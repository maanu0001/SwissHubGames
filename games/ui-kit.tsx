/** Kleine Bausteine, die Kern und Spiele teilen. */
import { useEffect, useRef, useState } from 'react';
import { avatarUrl } from '../packages/shared/src/avatars.ts';

export function Avatar({ name, color, avatar, size }: { name: string; color: string; avatar?: string | null; size?: 'sm' | 'lg' | 'xl' }) {
  const art = avatarUrl(avatar);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <span className={`avatar${size ? ` avatar-${size}` : ''}${art ? ' avatar-art' : ''}`} style={{ ['--pc' as string]: color }} aria-hidden="true">
      {art ? <img src={art} alt="" draggable={false} /> : initials || '?'}
    </span>
  );
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Zahl, die weich auf den neuen Wert hochzählt (Punkte, Bestwerte). */
export function CountUp({ value, ms = 700, className }: { value: number; ms?: number; className?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value || reducedMotion()) {
      from.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = Math.round(start + (value - start) * eased);
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <span className={`numeric${className ? ` ${className}` : ''}`}>{shown}</span>;
}

/** Einmaliger Konfetti-Regen über dem Element (in SwissHub-Farben). */
const CONFETTI_COLORS = ['#e2252c', '#ffffff', '#facc15', '#3ddc97', '#60a5fa', '#f472b6'];

export function Confetti({ colors = CONFETTI_COLORS, count = 140 }: { colors?: string[]; count?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (reducedMotion()) return;
    const cv = ref.current!;
    const g = cv.getContext('2d')!;
    const rect = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = rect.width * dpr;
    cv.height = rect.height * dpr;
    g.scale(dpr, dpr);
    const W = rect.width;
    const H = rect.height;
    const bits = Array.from({ length: count }, (_, i) => ({
      x: W / 2 + (Math.random() - 0.5) * W * 0.3,
      y: H * 0.35,
      vx: (Math.random() - 0.5) * 900,
      vy: -300 - Math.random() * 700,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 14,
      w: 5 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      c: colors[i % colors.length],
      delay: Math.random() * 0.25,
    }));
    let t = performance.now();
    const t0 = t;
    let raf = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.033, (now - t) / 1000);
      t = now;
      const age = (now - t0) / 1000;
      g.clearRect(0, 0, W, H);
      let alive = 0;
      for (const b of bits) {
        if (age < b.delay) {
          alive++;
          continue;
        }
        b.vy += 1100 * dt;
        b.vx *= 1 - dt * 1.4;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.r += b.vr * dt;
        if (b.y > H + 20) continue;
        alive++;
        g.save();
        g.translate(b.x, b.y);
        g.rotate(b.r);
        g.globalAlpha = Math.max(0, Math.min(1, 3.2 - age));
        g.fillStyle = b.c;
        g.fillRect(-b.w / 2, -b.h / 2 * Math.abs(Math.cos(b.r * 1.7)), b.w, b.h * Math.abs(Math.cos(b.r * 1.7)) + 1);
        g.restore();
      }
      if (alive && age < 4) raf = requestAnimationFrame(draw);
      else g.clearRect(0, 0, W, H);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [colors, count]);
  return <canvas ref={ref} className="confetti" aria-hidden="true" />;
}

const IMAGES = new Map<string, HTMLImageElement>();
/** Avatar-Bild für Canvas-Spiele; `null`, solange es noch lädt. */
export function avatarImage(id: string | null | undefined): HTMLImageElement | null {
  const url = avatarUrl(id);
  if (!url) return null;
  let img = IMAGES.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    IMAGES.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** Avatar rund auf Canvas malen (Mitte x, y; Grösse = Durchmesser). */
export function drawAvatar(g: CanvasRenderingContext2D, id: string | null | undefined, x: number, y: number, size: number) {
  const img = avatarImage(id);
  if (!img) return false;
  g.drawImage(img, x - size / 2, y - size / 2, size, size);
  return true;
}
