import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import { CANVAS_H, CANVAS_W, PALETTE, SIZES, type CzOp } from './server.ts';
import './chribble.css';

interface CzPlayer {
  id: string;
  name: string;
  color: string;
  avatar: string;
  score: number;
  absent: boolean;
}
interface CzView {
  phase: 'choosing' | 'drawing' | 'reveal' | 'over';
  round: number;
  totalRounds: number;
  turn: number;
  deadline: number | null;
  drawer: string | null;
  isDrawer: boolean;
  options: string[] | null;
  word: string | null;
  mask: string | null;
  guessed: string[];
  turnPoints: Record<string, number>;
  players: CzPlayer[];
  feed: { id: number; kind: 'guess' | 'close' | 'correct' | 'solved' | 'system'; playerId?: string; text: string }[];
}
type Frame = { turn: number; full?: boolean; from?: number; ops: CzOp[] };

const ID = 'chribble';

// ---------------------------------------------------------------------------
// Zeichnen
// ---------------------------------------------------------------------------

function strokeOp(g: CanvasRenderingContext2D, op: Extract<CzOp, { t: 's' }>) {
  g.strokeStyle = PALETTE[op.c];
  g.fillStyle = PALETTE[op.c];
  g.lineWidth = SIZES[op.w];
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const p = op.p;
  if (p.length === 2) {
    g.beginPath();
    g.arc(p[0], p[1], SIZES[op.w] / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.stroke();
}

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Füllt die zusammenhängende Fläche (Scanline, mit etwas Toleranz für Kanten). */
function floodFill(g: CanvasRenderingContext2D, x0: number, y0: number, hex: string) {
  const img = g.getImageData(0, 0, CANVAS_W, CANVAS_H);
  const d = img.data;
  const at = (x: number, y: number) => (y * CANVAS_W + x) * 4;
  const start = at(x0, y0);
  const [tr, tg, tb] = [d[start], d[start + 1], d[start + 2]];
  const [fr, fg, fb] = hexToRgb(hex);
  if (Math.abs(tr - fr) + Math.abs(tg - fg) + Math.abs(tb - fb) < 8) return;
  const tol = 90;
  const match = (i: number) => Math.abs(d[i] - tr) + Math.abs(d[i + 1] - tg) + Math.abs(d[i + 2] - tb) <= tol;
  const seen = new Uint8Array(CANVAS_W * CANVAS_H);
  const stack = [x0, y0];
  while (stack.length) {
    const y = stack.pop()!;
    let x = stack.pop()!;
    while (x > 0 && match(at(x - 1, y)) && !seen[y * CANVAS_W + x - 1]) x--;
    let up = false;
    let down = false;
    for (; x < CANVAS_W; x++) {
      const i = at(x, y);
      if (seen[y * CANVAS_W + x] || !match(i)) break;
      seen[y * CANVAS_W + x] = 1;
      d[i] = fr;
      d[i + 1] = fg;
      d[i + 2] = fb;
      d[i + 3] = 255;
      if (y > 0) {
        const m = match(at(x, y - 1)) && !seen[(y - 1) * CANVAS_W + x];
        if (m && !up) stack.push(x, y - 1);
        up = m;
      }
      if (y < CANVAS_H - 1) {
        const m = match(at(x, y + 1)) && !seen[(y + 1) * CANVAS_W + x];
        if (m && !down) stack.push(x, y + 1);
        down = m;
      }
    }
  }
  g.putImageData(img, 0, 0);
}

function apply(g: CanvasRenderingContext2D, op: CzOp) {
  if (op.t === 's') strokeOp(g, op);
  else floodFill(g, op.x, op.y, PALETTE[op.c]);
}

function redraw(g: CanvasRenderingContext2D, ops: CzOp[]) {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, CANVAS_W, CANVAS_H);
  for (const op of ops) apply(g, op);
}

type Tool = 'pen' | 'fill' | 'eraser';

function Board({ view, frames, input, canDraw }: { view: CzView; frames: GameViewProps['frames']; input: (i: unknown) => void; canDraw: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ops = useRef<CzOp[]>([]);
  const turn = useRef<number>(-1);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(0);
  const [size, setSize] = useState(1);
  const live = useRef<{ id: number; c: number; w: number; pending: number[]; last: [number, number] | null } | null>(null);
  const toolRef = useRef({ tool, color, size });
  toolRef.current = { tool, color, size };
  const send = useRef(input);
  send.current = input;

  // Server-Frames anwenden
  useEffect(() => {
    const g = canvas.current?.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    const input = (i: unknown) => send.current(i);
    const onFrame = (f: Frame) => {
      if (!f || typeof f.turn !== 'number') return;
      if (f.turn !== turn.current && !f.full) {
        input({ t: 'sync' });
        return;
      }
      if (f.full) {
        turn.current = f.turn;
        ops.current = f.ops.slice();
        redraw(g, ops.current);
        return;
      }
      if (f.from === ops.current.length) {
        for (const op of f.ops) {
          ops.current.push(op);
          // Eigene Striche sind schon gezeichnet – nur Füllungen und fremde Striche malen.
          if (!canDraw || op.t === 'f') apply(g, op);
        }
      } else input({ t: 'sync' });
    };
    redraw(g, ops.current);
    const first = frames.get() as Frame | null;
    if (first) onFrame(first);
    input({ t: 'sync' });
    return frames.subscribe(onFrame);
  }, [frames, canDraw]);

  // Neuer Zug: Tafel leeren, bis der Server die neue Zeichnung schickt
  useEffect(() => {
    if (view.turn !== turn.current) {
      const g = canvas.current?.getContext('2d', { willReadFrequently: true });
      if (g) {
        ops.current = [];
        redraw(g, []);
      }
      turn.current = view.turn;
    }
  }, [view.turn]);

  // Gesammelte Punkte alle 50 ms senden
  useEffect(() => {
    if (!canDraw) return;
    const id = setInterval(() => flush(), 50);
    return () => clearInterval(id);
  }, [canDraw]);

  const flush = () => {
    const l = live.current;
    if (!l || l.pending.length === 0) return;
    const pts = l.last && l.pending.length >= 2 && (l.pending[0] !== l.last[0] || l.pending[1] !== l.last[1]) ? [...l.last, ...l.pending] : l.pending;
    for (let i = 0; i < pts.length; i += 150) {
      const chunk = pts.slice(Math.max(0, i - 2), i + 150);
      send.current({ t: 's', id: l.id, c: l.c, w: l.w, p: chunk });
    }
    l.last = [l.pending[l.pending.length - 2], l.pending[l.pending.length - 1]];
    l.pending = [];
  };

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * CANVAS_W), Math.round(((e.clientY - r.top) / r.height) * CANVAS_H)] as [number, number];
  };

  const onDown = (e: React.PointerEvent) => {
    if (!canDraw) return;
    e.preventDefault();
    const g = canvas.current!.getContext('2d', { willReadFrequently: true })!;
    const [x, y] = pos(e);
    const { tool: t, color: c, size: w } = toolRef.current;
    const id = Math.floor(Math.random() * 1e9);
    if (t === 'fill') {
      floodFill(g, Math.min(CANVAS_W - 1, x), Math.min(CANVAS_H - 1, y), PALETTE[c]);
      input({ t: 'f', id, c, x, y });
      sfx('pop', ID);
      return;
    }
    canvas.current!.setPointerCapture(e.pointerId);
    const color = t === 'eraser' ? 1 : c;
    live.current = { id, c: color, w, pending: [x, y], last: null };
    strokeOp(g, { t: 's', id, c: color, w, p: [x, y] });
  };
  const onMove = (e: React.PointerEvent) => {
    const l = live.current;
    if (!l) return;
    const g = canvas.current!.getContext('2d', { willReadFrequently: true })!;
    const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of events) {
      const r = canvas.current!.getBoundingClientRect();
      const x = Math.round(((ev.clientX - r.left) / r.width) * CANVAS_W);
      const y = Math.round(((ev.clientY - r.top) / r.height) * CANVAS_H);
      const prevX = l.pending.length ? l.pending[l.pending.length - 2] : l.last?.[0];
      const prevY = l.pending.length ? l.pending[l.pending.length - 1] : l.last?.[1];
      if (prevX === x && prevY === y) continue;
      if (prevX !== undefined && prevY !== undefined) strokeOp(g, { t: 's', id: l.id, c: l.c, w: l.w, p: [prevX, prevY, x, y] });
      l.pending.push(x, y);
    }
  };
  const onUp = () => {
    flush();
    live.current = null;
  };

  return (
    <div className="cz-board">
      <div className={`cz-canvas-wrap${canDraw ? ` can-draw tool-${tool}` : ''}`}>
        <canvas
          ref={canvas}
          width={CANVAS_W}
          height={CANVAS_H}
          className="cz-canvas"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          aria-label="Zeichenfläche"
        />
      </div>
      {canDraw && (
        <div className="cz-tools" role="toolbar" aria-label="Werkzeuge">
          <div className="cz-palette">
            {PALETTE.map((c, i) => (
              <button
                key={c}
                type="button"
                className={`cz-color${i === color && tool !== 'eraser' ? ' on' : ''}`}
                style={{ background: c }}
                aria-label={`Farbe ${i + 1}`}
                onClick={() => {
                  setColor(i);
                  if (tool === 'eraser') setTool('pen');
                }}
              />
            ))}
          </div>
          <div className="cz-toolgroup">
            {SIZES.map((s, i) => (
              <button key={s} type="button" className={`cz-tool${i === size ? ' on' : ''}`} aria-label={`Stiftgrösse ${i + 1}`} onClick={() => setSize(i)}>
                <i style={{ width: Math.max(4, s / 2.2), height: Math.max(4, s / 2.2) }} />
              </button>
            ))}
          </div>
          <div className="cz-toolgroup">
            <button type="button" className={`cz-tool${tool === 'pen' ? ' on' : ''}`} onClick={() => setTool('pen')} title="Stift" aria-label="Stift">
              ✏️
            </button>
            <button type="button" className={`cz-tool${tool === 'fill' ? ' on' : ''}`} onClick={() => setTool('fill')} title="Füllen" aria-label="Füllen">
              🪣
            </button>
            <button type="button" className={`cz-tool${tool === 'eraser' ? ' on' : ''}`} onClick={() => setTool('eraser')} title="Radierer" aria-label="Radierer">
              🧽
            </button>
            <button type="button" className="cz-tool" onClick={() => input({ t: 'u' })} title="Rückgängig" aria-label="Rückgängig">
              ↶
            </button>
            <button
              type="button"
              className="cz-tool"
              onClick={() => {
                input({ t: 'c' });
                sfx('whoosh');
              }}
              title="Alles löschen"
              aria-label="Alles löschen"
            >
              🗑️
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ansicht
// ---------------------------------------------------------------------------

function WordLine({ view }: { view: CzView }) {
  if (view.word && view.phase === 'drawing') return <div className="cz-word known">{view.word}</div>;
  if (view.mask)
    return (
      <div className="cz-word" aria-label={`${[...view.mask].filter((c) => c === '_').length} Buchstaben gesucht`}>
        {[...view.mask].map((c, i) => (
          <span key={i} className={c === '_' ? 'blank' : c === ' ' ? 'gap' : 'hint'}>
            {c === '_' ? '' : c}
          </span>
        ))}
        <small>{[...view.mask].filter((c) => /[_\p{L}\p{N}]/u.test(c)).length}</small>
      </div>
    );
  return null;
}

function View({ view, send, input, frames, me, room }: GameViewProps<CzView>) {
  const [text, setText] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const drawer = view.players.find((p) => p.id === view.drawer);
  const isPlayer = view.players.some((p) => p.id === me.id);
  const solved = view.isDrawer || view.guessed.includes(me.id);
  const canDraw = view.isDrawer && view.phase === 'drawing' && room.phase === 'playing';

  // Töne
  const lastFeed = useRef(view.feed.at(-1)?.id ?? 0);
  const lastPhase = useRef(view.phase);
  useEffect(() => {
    for (const f of view.feed) {
      if (f.id <= lastFeed.current) continue;
      if (f.kind === 'correct') sfx(f.playerId === me.id ? 'success' : 'correct', ID);
      if (f.kind === 'close' && f.playerId === me.id) sfx('pop', ID);
    }
    lastFeed.current = view.feed.at(-1)?.id ?? lastFeed.current;
    if (lastPhase.current !== view.phase) {
      if (view.phase === 'drawing') sfx('whoosh', ID);
      if (view.phase === 'reveal') sfx('reveal', ID);
      lastPhase.current = view.phase;
    }
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view.feed, view.phase, me.id]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    send({ type: 'guess', text: value });
    setText('');
  };

  const sorted = [...view.players].sort((a, b) => b.score - a.score);

  return (
    <div className="cz">
      <div className="cz-top">
        <span className="badge">
          Runde {view.round}/{view.totalRounds}
        </span>
        <WordLine view={view} />
        <span className="muted cz-status">
          {view.phase === 'choosing' && (view.isDrawer ? 'Wähl dein Wort' : `${drawer?.name ?? 'Jemand'} wählt ein Wort …`)}
          {view.phase === 'drawing' && (view.isDrawer ? 'Du zeichnest!' : `${drawer?.name ?? 'Jemand'} zeichnet`)}
          {view.phase === 'reveal' && 'Auflösung'}
        </span>
      </div>

      <div className="cz-main">
        <div className="cz-stage">
          <Board view={view} frames={frames} input={input} canDraw={canDraw} />

          {view.phase === 'choosing' && (
            <div className="cz-overlay">
              {view.options ? (
                <>
                  <p className="meta-brand">Du bist dran</p>
                  <h2>Was zeichnest du?</h2>
                  <div className="cz-options">
                    {view.options.map((w, i) => (
                      <button key={w} type="button" className="btn btn-primary btn-lg" onClick={() => send({ type: 'choose', index: i })}>
                        {w}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  {drawer && <Avatar name={drawer.name} color={drawer.color} avatar={drawer.avatar} size="xl" />}
                  <h2>{drawer?.name ?? 'Jemand'} sucht sich ein Wort aus …</h2>
                </>
              )}
            </div>
          )}
          {view.phase === 'reveal' && (
            <div className="cz-overlay reveal">
              <p className="meta-brand">Das Wort war</p>
              <h2 className="cz-reveal-word">{view.word}</h2>
              <ul className="cz-turnpoints">
                {sorted
                  .filter((p) => view.turnPoints[p.id])
                  .map((p) => (
                    <li key={p.id}>
                      <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" /> {p.name}
                      <strong>+{view.turnPoints[p.id]}</strong>
                    </li>
                  ))}
                {Object.keys(view.turnPoints).length === 0 && <li className="muted">Diesmal keine Punkte.</li>}
              </ul>
            </div>
          )}
        </div>

        <aside className="cz-side">
          <ol className="cz-scores">
            {sorted.map((p) => (
              <li key={p.id} className={`${p.id === view.drawer ? 'drawing' : ''}${view.guessed.includes(p.id) ? ' got' : ''}${p.absent ? ' away' : ''}`}>
                <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
                <span className="n">{p.name}</span>
                {p.id === view.drawer && <span title="zeichnet">✏️</span>}
                {view.guessed.includes(p.id) && <span title="erraten">✅</span>}
                <strong className="numeric">{p.score}</strong>
              </li>
            ))}
          </ol>
          <div className="cz-feed" ref={log} aria-live="polite">
            {view.feed.map((f) => {
              const p = view.players.find((x) => x.id === f.playerId);
              return (
                <p key={f.id} className={`cz-msg ${f.kind}`}>
                  {f.kind === 'guess' || f.kind === 'solved' || f.kind === 'close' ? (
                    <>
                      <b style={{ color: p?.color }}>{p?.name}</b> {f.text}
                      {f.kind === 'close' && <em> – knapp daneben!</em>}
                    </>
                  ) : (
                    f.text
                  )}
                </p>
              );
            })}
          </div>
          {isPlayer && view.phase !== 'over' && (
            <form className="cz-guess" onSubmit={submit}>
              <input
                className="input"
                value={text}
                maxLength={60}
                onChange={(e) => setText(e.target.value)}
                placeholder={view.isDrawer ? 'Nur Eingeweihte lesen mit' : solved ? 'Du hast es! Schreib den anderen …' : 'Dein Tipp …'}
                aria-label="Tipp eingeben"
                autoComplete="off"
              />
              <button type="submit" className="btn btn-primary" disabled={!text.trim()}>
                {solved ? 'Senden' : 'Raten'}
              </button>
            </form>
          )}
          {canDraw && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => send({ type: 'skip' })}>
              Aufgeben
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}

function Cover() {
  return (
    <div className="cz-cover" aria-hidden="true">
      <svg viewBox="0 0 300 170" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="czc-bg" cx="70%" cy="20%" r="80%">
            <stop offset="0" stopColor="#4a1236" />
            <stop offset="1" stopColor="#0a0b10" />
          </radialGradient>
        </defs>
        <rect width="300" height="170" fill="url(#czc-bg)" />
        <g transform="rotate(-6 150 100)">
          <rect x="52" y="44" width="200" height="120" rx="8" fill="#fdf6ee" />
          <path className="cz-cover-line" d="M70 140 C90 80, 120 80, 128 118 S 180 160, 196 100" fill="none" stroke="#f472b6" strokeWidth="7" strokeLinecap="round" />
          <path className="cz-cover-star" d="M196 62 l9 19 l21 3 l-15 14 l4 21 l-19 -10 l-18 10 l4 -21 l-15 -14 l21 -3z" fill="#facc15" stroke="#111318" strokeWidth="3" strokeLinejoin="round" />
          <circle cx="92" cy="72" r="13" fill="none" stroke="#4ea8ff" strokeWidth="5" />
        </g>
        <path className="cz-cover-pen" d="M228 150 l40 -40 l11 11 l-40 40 l-16 5z" fill="#c81219" stroke="#111318" strokeWidth="3" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Reihum zeichnet eine Person – sie wählt aus drei Begriffen.',
    'Alle anderen tippen ihre Tipps. Tippfehler um ein Zeichen meldet das Spiel als «knapp».',
    'Je schneller du richtig liegst, desto mehr Punkte. Die Zeichnerin punktet für jeden Treffer.',
    'Mit der Zeit erscheinen einzelne Buchstaben als Tipp.',
  ],
  music: {
    main: { bpm: 108, root: 60, scale: 'major', chords: [0, 5, 3, 4], lead: 'triangle', pad: 'sine', bass: true, drums: 'shuffle', density: 0.4, seed: 21, level: 0.75 },
  },
  sfx: {
    pop: { wave: 'sine', notes: [16, 23], step: 0.05, dur: 0.08, gain: 0.25 },
  },
};

export default module;
