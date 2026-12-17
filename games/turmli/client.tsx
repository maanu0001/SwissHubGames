import { useEffect, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import { BASE_W, BLOCK_H, H, PERFECT, W, speedAt } from './physics.ts';
import './turmli.css';

interface TPlayer {
  id: string;
  name: string;
  color: string;
  avatar: string;
  best: number;
  last: number | null;
  tries: number;
}
interface TView {
  phase: 'intro' | 'play' | 'over';
  seed: number;
  deadline: number | null;
  feed: { id: number; text: string }[];
  players: TPlayer[];
}

const ID = 'turmli';
type Mode = 'ready' | 'build' | 'dead';

interface Block {
  x: number;
  w: number;
  hue: number;
}
interface Chip {
  x: number;
  y: number;
  w: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  hue: number;
}

const color = (hue: number, l = 58) => `hsl(${hue} 78% ${l}%)`;

function Game({ view, send, input, canPlay, best }: { view: TView; send: (a: unknown) => void; input: (i: unknown) => void; canPlay: boolean; best: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const api = useRef({ send, input });
  api.current = { send, input };
  const bestRef = useRef(best);
  bestRef.current = best;
  const [hud, setHud] = useState<{ mode: Mode; score: number; combo: number }>({ mode: 'ready', score: 0, combo: 0 });

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext('2d')!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr;
    cv.height = H * dpr;
    g.scale(dpr, dpr);

    const baseHue = (viewRef.current.seed % 360) | 0;
    let mode: Mode = 'ready';
    let stack: Block[] = [];
    let moving: Block & { dir: number } = { x: 0, w: BASE_W, hue: 0, dir: 1 };
    let chips: Chip[] = [];
    let cam = 0;
    let combo = 0;
    let flash = 0;
    let shake = 0;
    let deadAt = 0;
    let t = performance.now();
    let raf = 0;
    const rings: { x: number; y: number; w: number; age: number }[] = [];

    const reset = () => {
      stack = [{ x: (W - BASE_W) / 2, w: BASE_W, hue: baseHue }];
      combo = 0;
      chips = [];
      spawn();
    };
    const spawn = () => {
      const top = stack[stack.length - 1];
      const dir = stack.length % 2 ? 1 : -1;
      moving = { x: dir > 0 ? -top.w * 0.35 : W - top.w * 0.65, w: top.w, hue: (baseHue + stack.length * 9) % 360, dir };
    };
    reset();

    const drop = () => {
      if (!canPlay || viewRef.current.phase !== 'play') return;
      if (mode === 'dead') {
        if (performance.now() - deadAt < 600) return;
        mode = 'ready';
        reset();
        setHud({ mode, score: 0, combo: 0 });
        return;
      }
      if (mode === 'ready') {
        mode = 'build';
        api.current.send({ type: 'start' });
        setHud({ mode, score: 0, combo: 0 });
        return;
      }
      const top = stack[stack.length - 1];
      const level = stack.length;
      const y = level;
      const diff = moving.x - top.x;
      if (Math.abs(diff) <= PERFECT) {
        combo++;
        const grow = combo >= 3 ? Math.min(12, BASE_W - top.w) : 0;
        const block = { x: top.x - grow / 2, w: top.w + grow, hue: moving.hue };
        stack.push(block);
        rings.push({ x: block.x, y, w: block.w, age: 0 });
        flash = 1;
        sfx(combo >= 3 ? 'perfectBig' : 'perfect', ID);
      } else {
        const left = Math.max(moving.x, top.x);
        const right = Math.min(moving.x + moving.w, top.x + top.w);
        const w = right - left;
        if (w <= 0) {
          chips.push({ x: moving.x, y, w: moving.w, vx: moving.dir * 60, vy: 0, rot: 0, vr: moving.dir * 2, hue: moving.hue });
          mode = 'dead';
          deadAt = performance.now();
          shake = 1;
          const score = stack.length - 1;
          api.current.send({ type: 'dead', score });
          api.current.input({ t: 'h', n: 0 });
          sfx('crash', ID);
          setHud({ mode, score, combo: 0 });
          return;
        }
        combo = 0;
        const cutX = diff > 0 ? right : moving.x;
        const cutW = moving.w - w;
        chips.push({ x: cutX, y, w: cutW, vx: Math.sign(diff) * 90, vy: -60, rot: 0, vr: Math.sign(diff) * 2.4, hue: moving.hue });
        stack.push({ x: left, w, hue: moving.hue });
        sfx('place', ID);
      }
      const score = stack.length - 1;
      api.current.input({ t: 'h', n: score });
      setHud({ mode, score, combo });
      spawn();
    };

    const onKey = (e: KeyboardEvent) => {
      if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowDown') && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        if (!e.repeat) drop();
      }
    };
    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      drop();
    };
    cv.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);

    // Ein Block in Pseudo-3D: Front, Oberseite, Glanz.
    const DEPTH = 14;
    const drawBlock = (x: number, sy: number, w: number, hue: number, alpha = 1) => {
      g.globalAlpha = alpha;
      g.fillStyle = color(hue, 70);
      g.beginPath();
      g.moveTo(x, sy);
      g.lineTo(x + DEPTH, sy - DEPTH);
      g.lineTo(x + w + DEPTH, sy - DEPTH);
      g.lineTo(x + w, sy);
      g.closePath();
      g.fill();
      g.fillStyle = color(hue, 42);
      g.beginPath();
      g.moveTo(x + w, sy);
      g.lineTo(x + w + DEPTH, sy - DEPTH);
      g.lineTo(x + w + DEPTH, sy - DEPTH + BLOCK_H);
      g.lineTo(x + w, sy + BLOCK_H);
      g.closePath();
      g.fill();
      const front = g.createLinearGradient(x, sy, x, sy + BLOCK_H);
      front.addColorStop(0, color(hue, 60));
      front.addColorStop(1, color(hue, 50));
      g.fillStyle = front;
      g.fillRect(x, sy, w, BLOCK_H);
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.fillRect(x, sy, w, 3);
      g.globalAlpha = 1;
    };

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.033, (now - t) / 1000);
      t = now;
      const level = stack.length;
      if (mode === 'build') {
        moving.x += moving.dir * speedAt(level) * dt;
        const top = stack[stack.length - 1];
        const lo = Math.min(-moving.w * 0.4, top.x - moving.w - 40);
        const hi = Math.max(W - moving.w * 0.6, top.x + top.w + 40);
        if (moving.x > hi) moving.dir = -1;
        if (moving.x < lo) moving.dir = 1;
      }
      // Kamera folgt dem Turm
      const targetCam = Math.max(0, level - 9) * BLOCK_H;
      cam += (targetCam - cam) * Math.min(1, dt * 5);
      flash = Math.max(0, flash - dt * 3);
      shake = Math.max(0, shake - dt * 2.5);

      // Himmel: wird mit der Höhe dunkler, oben Sterne
      const k = Math.min(1, level / 60);
      const sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, `hsl(${(baseHue + 220) % 360} ${40 - k * 20}% ${22 - k * 16}%)`);
      sky.addColorStop(1, `hsl(${(baseHue + 180) % 360} ${45 - k * 20}% ${34 - k * 22}%)`);
      g.fillStyle = sky;
      g.fillRect(0, 0, W, H);
      g.fillStyle = `rgba(255,255,255,${0.15 + k * 0.6})`;
      for (let i = 0; i < 46; i++) {
        const sx = (i * 131) % W;
        const sy = (((i * 89 + cam * 0.3) % H) + H) % H;
        g.fillRect(sx, sy, 1.6, 1.6);
      }
      // Wolken, die beim Bauen nach unten ziehen
      g.fillStyle = 'rgba(255,255,255,0.06)';
      for (let i = 0; i < 5; i++) {
        const cy = (((i * 170 + cam * 0.6) % (H + 200)) + H + 200) % (H + 200) - 100;
        const cx = ((i * 211 + now * 0.01 * (i % 2 ? 1 : -1)) % (W + 200) + W + 200) % (W + 200) - 100;
        g.beginPath();
        g.ellipse(cx, cy, 90, 22, 0, 0, Math.PI * 2);
        g.fill();
      }

      g.save();
      if (shake) g.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);
      const baseY = H - 120;
      const screenY = (i: number) => baseY - i * BLOCK_H + cam;

      // Sockel
      g.fillStyle = '#10131b';
      g.fillRect((W - BASE_W) / 2 - 30, screenY(0) + BLOCK_H, BASE_W + 60 + DEPTH, H);
      // Turm
      const first = Math.max(0, Math.floor(cam / BLOCK_H) - 2);
      for (let i = first; i < stack.length; i++) {
        const b = stack[i];
        const sy = screenY(i);
        if (sy > H + 40) continue;
        drawBlock(b.x, sy, b.w, b.hue);
      }
      // Perfekt-Ringe
      for (const r of rings) {
        r.age += dt;
        const a = Math.max(0, 1 - r.age * 1.8);
        if (!a) continue;
        const grow = r.age * 40;
        g.strokeStyle = `rgba(255,255,255,${a})`;
        g.lineWidth = 2;
        g.strokeRect(r.x - grow, screenY(r.y) - grow * 0.5, r.w + grow * 2, BLOCK_H + grow);
      }
      while (rings.length && rings[0].age > 1) rings.shift();
      // Schwebender Block
      if (mode === 'build') drawBlock(moving.x, screenY(level), moving.w, moving.hue);
      if (mode === 'ready') drawBlock(stack[0].x, screenY(1) - Math.abs(Math.sin(now / 350)) * 14, stack[0].w, (baseHue + 9) % 360, 0.5);
      // Abgeschnittene Stücke fallen
      for (const c of chips) {
        c.vy += 1400 * dt;
        c.x += c.vx * dt;
        c.rot += c.vr * dt;
        const sy = screenY(c.y);
        c.y -= (c.vy * dt) / BLOCK_H;
        g.save();
        g.translate(c.x + c.w / 2, sy + BLOCK_H / 2);
        g.rotate(c.rot);
        drawBlock(-c.w / 2, -BLOCK_H / 2, c.w, c.hue, 0.9);
        g.restore();
      }
      chips = chips.filter((c) => screenY(c.y) < H + 100);
      g.restore();

      if (flash) {
        g.fillStyle = `rgba(255,255,255,${flash * 0.12})`;
        g.fillRect(0, 0, W, H);
      }
      // Höhe
      if (mode !== 'ready') {
        const score = stack.length - 1;
        g.font = '900 72px Inter, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'alphabetic';
        g.fillStyle = 'rgba(255,255,255,0.92)';
        g.fillText(String(score), W / 2, 110);
        if (bestRef.current > 0 && score > bestRef.current) {
          g.font = '800 14px Inter, sans-serif';
          g.fillStyle = '#fde047';
          g.fillText('NEUER REKORD', W / 2, 136);
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      cv.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [canPlay]);

  return (
    <div className="tm-stage">
      <canvas ref={canvas} className="tm-canvas" aria-label="Turmli – tippen zum Stapeln" />
      {hud.combo >= 2 && hud.mode === 'build' && (
        <div className="tm-combo" key={hud.combo}>
          Perfekt ×{hud.combo}
        </div>
      )}
      {view.phase === 'play' && canPlay && hud.mode === 'ready' && (
        <div className="tm-overlay">
          <span className="tm-tap">Tippen zum Bauen</span>
          <span className="muted">Leertaste, Klick oder Finger</span>
        </div>
      )}
      {view.phase === 'play' && canPlay && hud.mode === 'dead' && (
        <div className="tm-overlay dead">
          <span className="tm-score">{hud.score}</span>
          <span className="tm-best">{hud.score > 0 && hud.score >= best ? 'Neuer Rekord!' : `Rekord ${best}`}</span>
          <span className="tm-tap small">Nochmal? Tippen!</span>
        </div>
      )}
      {view.phase === 'intro' && (
        <div className="tm-overlay">
          <span className="tm-tap">Gleich geht's los</span>
          <span className="muted">Perfekte Treffer geben Breite zurück</span>
        </div>
      )}
    </div>
  );
}

function View({ view, send, input, frames, me, room }: GameViewProps<TView>) {
  const isPlayer = view.players.some((p) => p.id === me.id);
  const [live, setLive] = useState<Record<string, number>>({});
  useEffect(() => frames.subscribe((f: { height: Record<string, number> }) => f?.height && setLive(f.height)), [frames]);
  const ranked = [...view.players].sort((a, b) => b.best - a.best);
  const top = Math.max(1, ...view.players.map((p) => Math.max(p.best, live[p.id] ?? 0)));
  const mine = view.players.find((p) => p.id === me.id);
  return (
    <div className="tm">
      <Game view={view} send={send} input={input} canPlay={isPlayer && room.phase === 'playing'} best={mine?.best ?? 0} />
      <aside className="tm-side">
        <p className="meta">Skyline</p>
        <div className="tm-skyline" aria-hidden="true">
          {ranked.map((p) => (
            <div key={p.id} className={`tm-tower${p.id === me.id ? ' me' : ''}`} style={{ ['--pc' as string]: p.color }}>
              <span className="best" style={{ height: `${(p.best / top) * 100}%` }} />
              <span className="live" style={{ height: `${((live[p.id] ?? 0) / top) * 100}%` }} />
            </div>
          ))}
        </div>
        <ol className="tm-board">
          {ranked.map((p, i) => (
            <li key={p.id} className={p.id === me.id ? 'me' : ''}>
              <span className="rank">{i === 0 && p.best > 0 ? '👑' : i + 1}</span>
              <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
              <span className="n">{p.name}</span>
              {live[p.id] ? <small className="live-n">baut {live[p.id]}</small> : <small>{p.tries} Vers.</small>}
              <strong className="numeric">{p.best}</strong>
            </li>
          ))}
        </ol>
        <div className="tm-feed">
          {view.feed.slice(-3).map((f) => (
            <p key={f.id}>{f.text}</p>
          ))}
        </div>
      </aside>
    </div>
  );
}

function Cover() {
  return (
    <div className="tm-cover" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <span key={i} className="tm-cover-block" style={{ ['--i' as string]: i }} />
      ))}
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Ein Block schwebt hin und her. Tippen, Klick oder Leertaste lässt ihn fallen.',
    'Was über den Turm hinausragt, wird abgeschnitten – der Turm wird schmaler.',
    'Perfekt getroffen? Ab drei in Folge wächst der Block wieder.',
    'Unbegrenzt Versuche, bis die Zeit um ist. Es zählt dein höchster Turm.',
  ],
  music: {
    main: { bpm: 100, root: 55, scale: 'lydian', chords: [0, 4, 5, 3], lead: 'triangle', pad: 'sine', bass: true, drums: 'soft', density: 0.32, seed: 77, level: 0.5 },
  },
  sfx: {
    place: { wave: 'triangle', notes: [0], dur: 0.09, gain: 0.14, filter: 1800 },
    perfect: { wave: 'sine', notes: [12, 19], step: 0.05, dur: 0.12, gain: 0.14 },
    perfectBig: { wave: 'square', notes: [12, 16, 19, 24], step: 0.04, dur: 0.1, gain: 0.1, filter: 4000 },
    crash: { wave: 'noise', notes: [0], dur: 0.35, gain: 0.2, filter: 900 },
  },
};

export default module;
