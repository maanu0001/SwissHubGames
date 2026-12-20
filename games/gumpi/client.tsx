import { useEffect, useRef, useState } from 'react';
import { drawAvatar } from '../ui-kit.tsx';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import { BIRD_R, BIRD_X, FLAP, GAP, GRAVITY, GROUND, H, PIPE_W, SPACING, W, gapCenter, pipeX } from './physics.ts';
import './gumpi.css';

interface GPlayer {
  id: string;
  name: string;
  color: string;
  avatar: string;
  best: number;
  last: number | null;
  tries: number;
}
interface GView {
  phase: 'intro' | 'play' | 'over';
  seed: number;
  deadline: number | null;
  feed: { id: number; text: string }[];
  players: GPlayer[];
}

const ID = 'gumpi';
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

type Mode = 'ready' | 'fly' | 'dead';

function Game({ view, me, send, input, frames, canPlay }: { view: GView; me: string; send: (a: unknown) => void; input: (i: unknown) => void; frames: GameViewProps['frames']; canPlay: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const api = useRef({ send, input });
  api.current = { send, input };
  const [hud, setHud] = useState<{ mode: Mode; score: number }>({ mode: 'ready', score: 0 });

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext('2d')!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr;
    cv.height = H * dpr;
    g.scale(dpr, dpr);

    let mode: Mode = 'ready';
    let y = H / 2 - 40;
    let vy = 0;
    let dist = 0;
    let score = 0;
    let deadAt = 0;
    let t = performance.now();
    let lastSend = 0;
    let raf = 0;
    let ghosts: Record<string, [number, number, number]> = {};
    const shown = new Map<string, { d: number; y: number }>();
    const unsub = frames.subscribe((f: { pos: Record<string, [number, number, number]> }) => {
      if (f?.pos) ghosts = f.pos;
    });

    const flap = () => {
      if (!canPlay || viewRef.current.phase !== 'play') return;
      if (mode === 'dead') {
        if (performance.now() - deadAt < 550) return;
        mode = 'ready';
        y = H / 2 - 40;
        vy = 0;
        dist = 0;
        score = 0;
        setHud({ mode, score });
        return;
      }
      if (mode === 'ready') {
        mode = 'fly';
        api.current.send({ type: 'start' });
        setHud({ mode, score });
      }
      vy = FLAP;
      sfx('flap', ID);
    };

    const die = () => {
      mode = 'dead';
      deadAt = performance.now();
      api.current.send({ type: 'dead', score });
      api.current.input({ t: 'pos', d: dist, y, a: 0 });
      sfx('thud', ID);
      setHud({ mode, score });
    };

    const onKey = (e: KeyboardEvent) => {
      if ((e.code === 'Space' || e.code === 'ArrowUp') && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        flap();
      }
    };
    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      flap();
    };
    cv.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.033, (now - t) / 1000);
      t = now;
      const seed = viewRef.current.seed;

      if (mode === 'fly') {
        vy += GRAVITY * dt;
        y += vy * dt;
        dist += 175 * dt;
        // Punkte: Pfosten überquert
        const passed = Math.max(0, Math.floor((dist + BIRD_X - pipeX(0, 0) - PIPE_W) / SPACING) + 1);
        if (passed > score) {
          score = passed;
          sfx('coin', ID);
          setHud({ mode, score });
        }
        // Kollision
        if (y - BIRD_R < 0) {
          y = BIRD_R;
          vy = Math.max(vy, 0);
        }
        if (y + BIRD_R >= GROUND) die();
        else {
          const i0 = Math.max(0, Math.floor((dist + BIRD_X - pipeX(0, 0) - PIPE_W) / SPACING));
          for (let i = i0; i <= i0 + 1; i++) {
            const px = pipeX(i, dist);
            if (BIRD_X + BIRD_R > px && BIRD_X - BIRD_R < px + PIPE_W) {
              const c = gapCenter(seed, i);
              if (y - BIRD_R + 3 < c - GAP / 2 || y + BIRD_R - 3 > c + GAP / 2) die();
            }
          }
        }
        if (now - lastSend > 100) {
          lastSend = now;
          api.current.input({ t: 'pos', d: dist, y, a: 1 });
        }
      } else if (mode === 'ready') {
        y = H / 2 - 40 + Math.sin(now / 300) * 8;
      } else if (mode === 'dead' && y < GROUND - BIRD_R) {
        vy += GRAVITY * dt;
        y = Math.min(GROUND - BIRD_R, y + vy * dt);
      }

      // --- Zeichnen ---
      const sky = g.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#0d1b33');
      sky.addColorStop(0.65, '#1d3557');
      sky.addColorStop(1, '#3a5a80');
      g.fillStyle = sky;
      g.fillRect(0, 0, W, H);
      // Sterne (fest verteilt, ziehen langsam)
      g.fillStyle = 'rgba(255,255,255,0.55)';
      for (let i = 0; i < 40; i++) {
        const hx = Math.abs(Math.sin(i * 127.1) * 43758.5453) % 1;
        const hy = Math.abs(Math.sin(i * 311.7) * 24634.6345) % 1;
        const sx = (((hx * W * 2 - dist * 0.04) % W) + W) % W;
        const tw = 1 + (Math.sin(now / 600 + i) > 0.6 ? 0.8 : 0);
        g.fillRect(sx, hy * 300, tw, tw);
      }
      // Berge (zwei Ebenen, Parallaxe) aus überlagerten Wellen
      const ridge = (wx: number, seedK: number) =>
        Math.sin(wx * 0.011 + seedK) * 0.5 + Math.sin(wx * 0.023 + seedK * 2.1) * 0.3 + Math.abs(Math.sin(wx * 0.006 + seedK * 0.7)) * 0.6;
      const mountains = (offset: number, base: number, amp: number, color: string, seedK: number, snow: boolean) => {
        const pts: [number, number][] = [];
        for (let x = 0; x <= W + 8; x += 8) pts.push([x, base - amp * ridge(x + offset, seedK)]);
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(0, GROUND);
        for (const [x, y2] of pts) g.lineTo(x, y2);
        g.lineTo(W, GROUND);
        g.closePath();
        g.fill();
        if (snow) {
          g.save();
          g.clip();
          g.fillStyle = 'rgba(255,255,255,0.18)';
          g.fillRect(0, 0, W, base - amp * 0.75);
          g.restore();
        }
      };
      mountains(dist * 0.15, 440, 150, '#1f3050', 0.3, true);
      mountains(dist * 0.35, 520, 110, '#15233d', 2.2, false);

      // Slalomstangen
      const first = Math.max(0, Math.floor((dist - pipeX(0, 0) - PIPE_W) / SPACING));
      for (let i = first; i < first + 4; i++) {
        const px = pipeX(i, dist);
        if (px > W || px + PIPE_W < 0) continue;
        const c = gapCenter(seed, i);
        const top = c - GAP / 2;
        const bot = c + GAP / 2;
        const pole = (x: number, y0: number, y1: number) => {
          const grad = g.createLinearGradient(x, 0, x + PIPE_W, 0);
          grad.addColorStop(0, '#a20a10');
          grad.addColorStop(0.45, '#e2252c');
          grad.addColorStop(1, '#83060a');
          g.fillStyle = grad;
          g.fillRect(x, y0, PIPE_W, y1 - y0);
          g.fillStyle = 'rgba(255,255,255,0.85)';
          for (let sy = y0 + 18; sy < y1 - 10; sy += 48) g.fillRect(x, sy, PIPE_W, 14);
        };
        pole(px, 0, top);
        pole(px, bot, GROUND);
        // Kappen
        g.fillStyle = '#f5f6f8';
        g.beginPath();
        g.roundRect(px - 6, top - 22, PIPE_W + 12, 22, 6);
        g.roundRect(px - 6, bot, PIPE_W + 12, 22, 6);
        g.fill();
      }

      // Boden
      g.fillStyle = '#e8eef7';
      g.fillRect(0, GROUND, W, H - GROUND);
      g.fillStyle = '#c7d3e6';
      for (let x = -((dist * 1) % 32); x < W; x += 32) g.fillRect(x, GROUND + 6, 16, 4);

      // Geister der anderen
      const v = viewRef.current;
      for (const p of v.players) {
        if (p.id === me) continue;
        const gpos = ghosts[p.id];
        if (!gpos || !gpos[2]) continue;
        const prev = shown.get(p.id) ?? { d: gpos[0], y: gpos[1] };
        const k = Math.min(1, dt * 10);
        const cur = { d: prev.d + (gpos[0] - prev.d) * k, y: prev.y + (gpos[1] - prev.y) * k };
        shown.set(p.id, cur);
        const gx = BIRD_X + (cur.d - dist);
        if (gx < -30 || gx > W + 30) continue;
        g.globalAlpha = 0.38;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        if (!drawAvatar(g, p.avatar, gx, cur.y, 36)) {
          g.font = `30px ${EMOJI_FONT}`;
          g.fillText('🐿️', gx, cur.y);
        }
        g.font = '600 11px Inter, sans-serif';
        g.fillStyle = p.color;
        g.fillText(p.name, gx, cur.y - 26);
        g.globalAlpha = 1;
      }

      // Murmeli
      g.save();
      g.translate(BIRD_X, y);
      g.rotate(Math.max(-0.5, Math.min(1.2, vy / 900)));
      g.font = `38px ${EMOJI_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#fff';
      g.scale(-1, 1);
      g.fillText('🐿️', 0, 0);
      g.restore();

      // Punkte
      if (mode !== 'ready') {
        g.font = '900 64px Inter, sans-serif';
        g.textAlign = 'center';
        g.lineWidth = 8;
        g.strokeStyle = 'rgba(10,11,16,0.6)';
        g.strokeText(String(score), W / 2, 90);
        g.fillStyle = '#fff';
        g.fillText(String(score), W / 2, 90);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      unsub();
      cv.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [frames, me, canPlay]);

  const mine = view.players.find((p) => p.id === me);
  return (
    <div className="gp-stage">
      <canvas ref={canvas} className="gp-canvas" aria-label="Gumpi – tippen zum Hüpfen" />
      {view.phase === 'play' && canPlay && hud.mode === 'ready' && (
        <div className="gp-overlay">
          <span className="gp-tap">Tippen zum Gumpe</span>
          <span className="muted">Leertaste, Klick oder Finger</span>
        </div>
      )}
      {view.phase === 'play' && canPlay && hud.mode === 'dead' && (
        <div className="gp-overlay dead">
          <span className="gp-score">{hud.score}</span>
          <span className="gp-best">{hud.score >= (mine?.best ?? 0) && hud.score > 0 ? 'Neuer Rekord!' : `Rekord ${mine?.best ?? 0}`}</span>
          <span className="gp-tap small">Nochmal? Tippen!</span>
        </div>
      )}
      {view.phase === 'intro' && (
        <div className="gp-overlay">
          <span className="gp-tap">Gleich geht's los</span>
          <span className="muted">Unbegrenzt Versuche – es zählt der beste</span>
        </div>
      )}
    </div>
  );
}

function View({ view, send, input, frames, me, room }: GameViewProps<GView>) {
  const isPlayer = view.players.some((p) => p.id === me.id);
  const ranked = [...view.players].sort((a, b) => b.best - a.best);
  return (
    <div className="gp">
      <Game view={view} me={me.id} send={send} input={input} frames={frames} canPlay={isPlayer && room.phase === 'playing'} />
      <aside className="gp-side">
        <p className="meta">Bestwerte</p>
        <ol className="gp-board">
          {ranked.map((p, i) => (
            <li key={p.id} className={p.id === me.id ? 'me' : ''}>
              <span className="rank">{i === 0 && p.best > 0 ? '👑' : i + 1}</span>
              <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
              <span className="n">{p.name}</span>
              <small>{p.tries} Vers.</small>
              <strong className="numeric">{p.best}</strong>
            </li>
          ))}
        </ol>
        <div className="gp-feed">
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
    <div className="gp-cover" aria-hidden="true">
      <span className="gp-cover-pole p1" />
      <span className="gp-cover-pole p2" />
      <span className="gp-cover-bird">🐿️</span>
      <span className="gp-cover-score">17</span>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Tippen, Klicken oder Leertaste: Das Murmeli gumpt nach oben.',
    'Flieg durch die Lücken zwischen den Slalomstangen – jede Lücke gibt einen Punkt.',
    'Alle fliegen denselben Parcours. Die anderen siehst du als Geister.',
    'Unbegrenzt Versuche, bis die Zeit um ist. Es zählt dein bester Lauf.',
  ],
  music: {
    main: { bpm: 126, root: 60, scale: 'pentatonic', chords: [0, 3, 1, 4], lead: 'square', pad: 'triangle', bass: true, drums: 'groove', density: 0.38, seed: 64, level: 0.5 },
  },
  sfx: {
    flap: { wave: 'triangle', notes: [5], dur: 0.08, gain: 0.12, slide: 1.6 },
    coin: { wave: 'square', notes: [19, 26], step: 0.05, dur: 0.09, gain: 0.1, filter: 4500 },
    thud: { wave: 'sawtooth', notes: [-10, -17], step: 0.08, dur: 0.2, gain: 0.18, filter: 700 },
  },
};

export default module;
