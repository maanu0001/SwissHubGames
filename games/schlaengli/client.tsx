import { useEffect, useRef, useState } from 'react';
import { avatarGlyph } from '../../packages/shared/src/avatars.ts';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import './schlaengli.css';

interface SnakeInfo {
  id: string;
  name: string;
  color: string;
  avatar: string;
  bot: boolean;
  best: number;
  kills: number;
  alive: boolean;
  len: number;
}
interface SView {
  phase: 'countdown' | 'play' | 'over';
  deadline: number | null;
  cols: number;
  rows: number;
  meIndex: number;
  snakes: SnakeInfo[];
  feed: { id: number; text: string }[];
}
interface Frame {
  tick: number;
  step: number;
  snakes: number[][];
  food: number[];
}

const ID = 'schlaengli';
const KEYS: Record<string, number> = { ArrowRight: 0, KeyD: 0, ArrowDown: 1, KeyS: 1, ArrowLeft: 2, KeyA: 2, ArrowUp: 3, KeyW: 3 };

function Arena({ view, frames, input, playing }: { view: SView; frames: GameViewProps['frames']; input: (i: unknown) => void; playing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const send = useRef(input);
  send.current = input;

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext('2d')!;
    let cur: Frame | null = frames.get();
    let prev: Frame | null = null;
    let at = performance.now();
    let raf = 0;
    let myLen = 0;
    const unsub = frames.subscribe((f: Frame) => {
      if (!f?.snakes) return;
      prev = cur;
      cur = f;
      at = performance.now();
      const me = f.snakes.find((s) => s[0] === viewRef.current.meIndex);
      const len = me ? (me.length - 2) / 2 : 0;
      if (len > myLen && myLen > 0) sfx('eat', ID);
      if (!me && myLen > 0) sfx('fail', ID);
      myLen = len;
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
      const v = viewRef.current;
      const W = cv.width;
      const H = cv.height;
      const cell = Math.min(W / v.cols, H / v.rows);
      const ox = (W - cell * v.cols) / 2;
      const oy = (H - cell * v.rows) / 2;
      g.fillStyle = '#07080c';
      g.fillRect(0, 0, W, H);
      // Spielfeld mit Punkteraster
      g.fillStyle = '#0d1017';
      g.beginPath();
      g.roundRect(ox, oy, cell * v.cols, cell * v.rows, cell * 0.8);
      g.fill();
      g.fillStyle = 'rgba(163, 230, 53, 0.07)';
      for (let x = 0; x < v.cols; x += 2) for (let y = 0; y < v.rows; y += 2) g.fillRect(ox + (x + 0.5) * cell - 1, oy + (y + 0.5) * cell - 1, 2, 2);
      g.strokeStyle = 'rgba(163, 230, 53, 0.25)';
      g.lineWidth = 2;
      g.stroke();
      if (!cur) return;

      const cx = (x: number) => ox + (x + 0.5) * cell;
      const cy = (y: number) => oy + (y + 0.5) * cell;
      const alpha = Math.min(1, (now - at) / (cur.step || 110));

      // Futter: pulsierende Leuchtpunkte
      const pulse = 0.8 + Math.sin(now / 220) * 0.2;
      for (let i = 0; i < cur.food.length; i += 3) {
        const big = cur.food[i + 2] > 1;
        g.fillStyle = big ? '#facc15' : '#ff6b70';
        g.shadowColor = g.fillStyle;
        g.shadowBlur = cell * (big ? 1.2 : 0.6);
        g.beginPath();
        g.arc(cx(cur.food[i]), cy(cur.food[i + 1]), cell * (big ? 0.42 : 0.26) * pulse, 0, Math.PI * 2);
        g.fill();
      }
      g.shadowBlur = 0;

      // Schlangen, weich zwischen den Schritten
      for (const s of cur.snakes) {
        const info = v.snakes[s[0]];
        if (!info) continue;
        const old = prev?.snakes.find((p) => p[0] === s[0]);
        const n = (s.length - 2) / 2;
        const pts: [number, number][] = [];
        for (let i = 0; i < n; i++) {
          const x = s[2 + i * 2];
          const y = s[3 + i * 2];
          // Segment i war vorher bei Segment i-1 der alten Schlange
          const ox2 = old && i > 0 && 2 + (i - 1) * 2 < old.length ? old[2 + (i - 1) * 2] : x;
          const oy2 = old && i > 0 && 3 + (i - 1) * 2 < old.length ? old[3 + (i - 1) * 2] : y;
          const px = i === 0 && old ? old[2] : ox2;
          const py = i === 0 && old ? old[3] : oy2;
          const jump = Math.abs(px - x) + Math.abs(py - y) > 1;
          pts.push([cx(jump ? x : px + (x - px) * alpha), cy(jump ? y : py + (y - py) * alpha)]);
        }
        const me = s[0] === v.meIndex;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.shadowColor = info.color;
        g.shadowBlur = me ? cell * 1.1 : cell * 0.5;
        g.strokeStyle = info.color;
        g.lineWidth = cell * 0.78;
        g.beginPath();
        pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
        g.shadowBlur = 0;
        // Muster
        g.strokeStyle = 'rgba(0,0,0,0.22)';
        g.lineWidth = cell * 0.22;
        g.setLineDash([cell * 0.3, cell * 0.7]);
        g.beginPath();
        pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
        g.setLineDash([]);
        // Kopf
        const [hx, hy] = pts[0];
        g.fillStyle = info.color;
        g.beginPath();
        g.arc(hx, hy, cell * 0.62, 0, Math.PI * 2);
        g.fill();
        const glyph = avatarGlyph(info.avatar);
        if (glyph && cell > 7) {
          g.font = `${Math.round(cell * 0.95)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = '#fff';
          g.fillText(glyph, hx, hy + 1);
        }
        if (me) {
          g.strokeStyle = '#fff';
          g.lineWidth = 2;
          g.beginPath();
          g.arc(hx, hy, cell * 0.85, 0, Math.PI * 2);
          g.stroke();
        }
        g.font = `700 ${Math.max(10, cell * 0.7)}px Inter, sans-serif`;
        g.textAlign = 'center';
        g.fillStyle = 'rgba(255,255,255,0.8)';
        g.fillText(info.name, hx, hy - cell * 1.2);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      unsub();
      ro.disconnect();
    };
  }, [frames]);

  // Steuern: Tastatur und Wischen
  useEffect(() => {
    if (!playing) return;
    const dir = (d: number) => send.current({ t: 'dir', d });
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const d = KEYS[e.code];
      if (d === undefined) return;
      e.preventDefault();
      dir(d);
    };
    let start: [number, number] | null = null;
    const cv = canvas.current!;
    const down = (e: PointerEvent) => (start = [e.clientX, e.clientY]);
    const move = (e: PointerEvent) => {
      if (!start) return;
      const dx = e.clientX - start[0];
      const dy = e.clientY - start[1];
      if (Math.hypot(dx, dy) < 24) return;
      dir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3);
      start = [e.clientX, e.clientY];
    };
    const up = () => (start = null);
    window.addEventListener('keydown', onKey);
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('keydown', onKey);
      cv.removeEventListener('pointerdown', down);
      cv.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [playing]);

  return (
    <div className="sl-arena" ref={wrap} style={{ aspectRatio: `${view.cols} / ${view.rows}` }}>
      <canvas ref={canvas} className="sl-canvas" aria-label="Schlangen-Arena" />
    </div>
  );
}

function View({ view, frames, input, me, room }: GameViewProps<SView>) {
  const isPlayer = view.meIndex >= 0;
  const playing = isPlayer && view.phase === 'play' && room.phase === 'playing';
  const [liveLen, setLiveLen] = useState<Record<number, number>>({});
  useEffect(() => {
    let pending: Frame | null = null;
    const unsub = frames.subscribe((f: Frame) => (pending = f));
    const id = setInterval(() => {
      if (!pending) return;
      const lens: Record<number, number> = {};
      for (const s of pending.snakes) lens[s[0]] = (s.length - 2) / 2;
      setLiveLen(lens);
    }, 300);
    return () => {
      unsub();
      clearInterval(id);
    };
  }, [frames]);
  const meInfo = view.snakes[view.meIndex];
  const ranked = view.snakes.map((s, i) => ({ ...s, i, now: liveLen[i] ?? 0 })).sort((a, b) => b.now - a.now || b.best - a.best);
  const pad = (d: number) => input({ t: 'dir', d });

  return (
    <div className="sl">
      <div className="sl-stage">
        <Arena view={view} frames={frames} input={input} playing={playing} />
        <div className="sl-hud sl-board">
          <p className="meta">Jetzt am längsten</p>
          <ol>
            {ranked.slice(0, 5).map((s) => (
              <li key={s.id} className={s.i === view.meIndex ? 'me' : ''}>
                <span className="dot" style={{ background: s.color }} />
                <span className="n">{s.name}</span>
                <strong className="numeric">{s.now || '–'}</strong>
              </li>
            ))}
          </ol>
        </div>
        <div className="sl-hud sl-feed">
          {view.feed.slice(-3).map((f) => (
            <p key={f.id}>{f.text}</p>
          ))}
        </div>
        {view.phase === 'countdown' && (
          <div className="sl-overlay">
            <h2>Bereit?</h2>
            <p className="muted">Pfeiltasten, WASD oder Wischen</p>
          </div>
        )}
        {playing && meInfo && !meInfo.alive && (
          <div className="sl-overlay bad">
            <h2>Verknotet!</h2>
            <p className="muted">Gleich geht's weiter …</p>
          </div>
        )}
      </div>
      <div className="sl-bottom">
        {isPlayer && meInfo && (
          <div className="sl-me">
            <Avatar name={meInfo.name} color={meInfo.color} avatar={meInfo.avatar} />
            <span>
              Länge <strong className="numeric">{liveLen[view.meIndex] ?? meInfo.len}</strong> · Rekord <strong className="numeric">{meInfo.best}</strong>
            </span>
          </div>
        )}
        {playing && (
          <div className="sl-pad" aria-label="Steuerkreuz">
            <button type="button" className="up" onPointerDown={() => pad(3)} aria-label="Hoch">▲</button>
            <button type="button" className="left" onPointerDown={() => pad(2)} aria-label="Links">◀</button>
            <button type="button" className="right" onPointerDown={() => pad(0)} aria-label="Rechts">▶</button>
            <button type="button" className="down" onPointerDown={() => pad(1)} aria-label="Runter">▼</button>
          </div>
        )}
      </div>
      {!isPlayer && <p className="muted">Du schaust zu. {me.name}, nächstes Spiel bist du dabei.</p>}
    </div>
  );
}

function Cover() {
  return (
    <div className="sl-cover" aria-hidden="true">
      <svg viewBox="0 0 300 170" preserveAspectRatio="xMidYMid slice">
        <rect width="300" height="170" fill="#0d1017" />
        {Array.from({ length: 15 }, (_, x) => Array.from({ length: 9 }, (_, y) => <circle key={`${x}-${y}`} cx={10 + x * 20} cy={10 + y * 20} r="1.2" fill="rgb(163 230 53 / 0.18)" />))}
        <path className="sl-cover-snake" d="M30 130 H110 V70 H190 V110 H250" fill="none" stroke="#a3e635" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M60 40 H120" fill="none" stroke="#e879f9" strokeWidth="14" strokeLinecap="round" />
        <circle cx="250" cy="110" r="10" fill="#a3e635" />
        <circle cx="270" cy="60" r="6" fill="#ff6b70" />
        <circle cx="150" cy="140" r="6" fill="#facc15" />
      </svg>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Steuere deine Schlange mit Pfeiltasten, WASD, Wischen oder dem Steuerkreuz.',
    'Rote Punkte machen dich länger, gelbe gleich um drei.',
    'Kopf gegen Wand oder Schlange: Du zerfällst zu Futter und startest neu.',
    'Es zählt die grösste Länge, die du erreicht hast.',
  ],
  music: {
    main: { bpm: 116, root: 50, scale: 'dorian', chords: [0, 2, 3, 2], lead: 'sawtooth', pad: 'sine', bass: true, drums: 'groove', density: 0.3, seed: 90, level: 0.5 },
  },
  sfx: {
    eat: { wave: 'square', notes: [12, 19], step: 0.03, dur: 0.06, gain: 0.08, filter: 3500 },
  },
};

export default module;
