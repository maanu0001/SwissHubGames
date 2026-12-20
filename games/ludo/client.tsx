import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import { GOAL, HOME_START, SAFE, START, absolute } from './server.ts';
import './ludo.css';

const ID = 'ludo';
const COLORS: Record<string, { main: string; dark: string; light: string }> = {
  red: { main: '#e53935', dark: '#a91d1a', light: '#ffcdd2' },
  green: { main: '#43a047', dark: '#2a6b2d', light: '#c8e6c9' },
  yellow: { main: '#fbc02d', dark: '#b58613', light: '#fff3c4' },
  blue: { main: '#1e88e5', dark: '#1259a0', light: '#bbdefb' },
};
const SLOT_COLOR = ['red', 'green', 'yellow', 'blue'];
const NAME_DE: Record<string, string> = { red: 'Rot', green: 'Grün', yellow: 'Gelb', blue: 'Blau' };

interface SeatView {
  color: string;
  slot: number;
  playerId: string | null;
  name: string;
  bot: boolean;
  tokens: number[];
  place: number;
  captures: number;
}
interface LView {
  phase: 'roll' | 'move' | 'over';
  turn: number;
  dice: number | null;
  rollId: number;
  movable: number[];
  deadline: number | null;
  seats: SeatView[];
  me: number;
  last: { seat: number; token: number; from: number; to: number; captured: { seat: number; token: number; from: number }[]; id: number } | null;
  feed: { id: number; text: string }[];
}

// ---------------------------------------------------------------- Geometrie

/** Feldmitten der Runde (Spalte, Zeile), Index 0 = Startfeld Rot. */
const TRACK_XY: [number, number][] = (() => {
  const p: [number, number][] = [];
  for (let c = 1; c <= 5; c++) p.push([c, 6]);
  for (let r = 5; r >= 0; r--) p.push([6, r]);
  p.push([7, 0], [8, 0]);
  for (let r = 1; r <= 5; r++) p.push([8, r]);
  for (let c = 9; c <= 14; c++) p.push([c, 6]);
  p.push([14, 7], [14, 8]);
  for (let c = 13; c >= 9; c--) p.push([c, 8]);
  for (let r = 9; r <= 14; r++) p.push([8, r]);
  p.push([7, 14], [6, 14]);
  for (let r = 13; r >= 9; r--) p.push([6, r]);
  for (let c = 5; c >= 0; c--) p.push([c, 8]);
  p.push([0, 7], [0, 6]);
  return p;
})();
const HOME_XY: [number, number][][] = [
  [1, 2, 3, 4, 5].map((c) => [c, 7]),
  [1, 2, 3, 4, 5].map((r) => [7, r]),
  [13, 12, 11, 10, 9].map((c) => [c, 7]),
  [13, 12, 11, 10, 9].map((r) => [7, r]),
];
const GOAL_XY: [number, number][] = [
  [6.25, 7],
  [7, 6.25],
  [7.75, 7],
  [7, 7.75],
];
const YARD_XY: [number, number][][] = [
  [[1.5, 1.5], [3.5, 1.5], [1.5, 3.5], [3.5, 3.5]],
  [[10.5, 1.5], [12.5, 1.5], [10.5, 3.5], [12.5, 3.5]],
  [[10.5, 10.5], [12.5, 10.5], [10.5, 12.5], [12.5, 12.5]],
  [[1.5, 10.5], [3.5, 10.5], [1.5, 12.5], [3.5, 12.5]],
];

/** Mitte (in Feldern) einer Figur mit diesem Fortschritt. */
function spot(slot: number, token: number, progress: number): [number, number] {
  if (progress < 0) return [YARD_XY[slot][token][0] + 0.5, YARD_XY[slot][token][1] + 0.5];
  if (progress >= GOAL) return [GOAL_XY[slot][0] + 0.5, GOAL_XY[slot][1] + 0.5];
  if (progress >= HOME_START) {
    const [c, r] = HOME_XY[slot][progress - HOME_START];
    return [c + 0.5, r + 0.5];
  }
  const [c, r] = TRACK_XY[absolute(slot, progress)];
  return [c + 0.5, r + 0.5];
}

function Star({ x, y }: { x: number; y: number }) {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? 0.16 : 0.36;
    pts.push(`${(x + 0.5 + Math.cos(a) * rr).toFixed(3)},${(y + 0.5 + Math.sin(a) * rr).toFixed(3)}`);
  }
  return <polygon points={pts.join(' ')} fill="none" stroke="#9e9e9e" strokeWidth="0.06" strokeLinejoin="round" />;
}

function BoardArt() {
  const cells = [];
  for (let i = 0; i < TRACK_XY.length; i++) {
    const [c, r] = TRACK_XY[i];
    const startSlot = START.indexOf(i);
    const fill = startSlot >= 0 ? COLORS[SLOT_COLOR[startSlot]].main : '#fff';
    cells.push(<rect key={`t${i}`} x={c} y={r} width="1" height="1" fill={fill} stroke="#c9c9c9" strokeWidth="0.03" />);
    if (SAFE.includes(i) && startSlot < 0) cells.push(<Star key={`s${i}`} x={c} y={r} />);
    if (startSlot >= 0) cells.push(<path key={`a${i}`} d={`M${c + 0.3} ${r + 0.5} h0.4 m-0.15 -0.15 l0.15 0.15 l-0.15 0.15`} stroke="#fff" strokeWidth="0.08" fill="none" strokeLinecap="round" transform={`rotate(${startSlot * 90} ${c + 0.5} ${r + 0.5})`} />);
  }
  HOME_XY.forEach((col, slot) => col.forEach(([c, r], k) => cells.push(<rect key={`h${slot}${k}`} x={c} y={r} width="1" height="1" fill={COLORS[SLOT_COLOR[slot]].main} stroke="#c9c9c9" strokeWidth="0.03" />)));
  const yards = [
    [0, 0],
    [9, 0],
    [9, 9],
    [0, 9],
  ];
  return (
    <g>
      <rect width="15" height="15" fill="#fff" rx="0.25" />
      {yards.map(([x, y], slot) => {
        const col = COLORS[SLOT_COLOR[slot]];
        return (
          <g key={slot}>
            <rect x={x} y={y} width="6" height="6" fill={col.main} />
            <rect x={x + 0.75} y={y + 0.75} width="4.5" height="4.5" rx="0.5" fill="#fff" />
            {YARD_XY[slot].map(([cx, cy], i) => (
              <circle key={i} cx={cx + 0.5} cy={cy + 0.5} r="0.55" fill={col.light} stroke={col.main} strokeWidth="0.08" />
            ))}
          </g>
        );
      })}
      {cells}
      {/* Ziel in der Mitte: vier Dreiecke */}
      <polygon points="6,6 7.5,7.5 6,9" fill={COLORS.red.main} />
      <polygon points="6,6 9,6 7.5,7.5" fill={COLORS.green.main} />
      <polygon points="9,6 9,9 7.5,7.5" fill={COLORS.yellow.main} />
      <polygon points="6,9 9,9 7.5,7.5" fill={COLORS.blue.main} />
      <rect x="6" y="6" width="3" height="3" fill="none" stroke="#c9c9c9" strokeWidth="0.03" />
    </g>
  );
}

function Pin({ x, y, color, active, scale = 1, onClick, rotate }: { x: number; y: number; color: string; active: boolean; scale?: number; onClick?: () => void; rotate: number }) {
  const c = COLORS[color];
  return (
    <g className={`ld-pin${active ? ' active' : ''}`} transform={`translate(${x} ${y}) rotate(${-rotate}) scale(${scale})`} onClick={onClick} style={{ cursor: onClick ? 'pointer' : 'default' }}>
      {active && <circle r="0.62" className="ld-pin-ring" fill="none" stroke="#fff" strokeWidth="0.09" />}
      <ellipse cx="0" cy="0.32" rx="0.34" ry="0.12" fill="rgb(0 0 0 / 0.3)" />
      <path d="M0 0.3 C-0.32 0.3 -0.34 0.05 -0.2 -0.08 C-0.36 -0.2 -0.36 -0.52 0 -0.56 C0.36 -0.52 0.36 -0.2 0.2 -0.08 C0.34 0.05 0.32 0.3 0 0.3 Z" fill={c.main} stroke={c.dark} strokeWidth="0.06" />
      <circle cx="0" cy="-0.3" r="0.13" fill="#fff" opacity="0.85" />
      {/* Grössere, unsichtbare Klickfläche */}
      {onClick && <circle r="0.6" fill="transparent" />}
    </g>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 26], [72, 26], [28, 50], [72, 50], [28, 74], [72, 74]],
};

function Dice({ value, rolling, canRoll, onRoll }: { value: number | null; rolling: boolean; canRoll: boolean; onRoll: () => void }) {
  const [face, setFace] = useState(value ?? 6);
  useEffect(() => {
    if (!rolling) {
      if (value) setFace(value);
      return;
    }
    const id = setInterval(() => setFace(1 + Math.floor(Math.random() * 6)), 70);
    const stop = setTimeout(() => {
      clearInterval(id);
      if (value) setFace(value);
    }, 560);
    return () => {
      clearInterval(id);
      clearTimeout(stop);
    };
  }, [rolling, value]);
  return (
    <button type="button" className={`ld-dice${rolling ? ' rolling' : ''}${canRoll ? ' can' : ''}`} disabled={!canRoll} onClick={onRoll} aria-label={canRoll ? 'Würfeln' : `Würfel: ${value ?? '–'}`}>
      <svg viewBox="0 0 100 100">
        <rect x="4" y="4" width="92" height="92" rx="20" fill="#fff" stroke="#d6d6d6" strokeWidth="3" />
        {PIPS[face].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="9" fill={face === 1 ? '#e53935' : '#222'} />
        ))}
      </svg>
    </button>
  );
}

/** Angezeigte Fortschritte, die beim Ziehen Feld für Feld nachhüpfen. */
function useAnimatedTokens(view: LView) {
  const [shown, setShown] = useState<number[][]>(() => view.seats.map((x) => [...x.tokens]));
  const lastId = useRef(view.last?.id ?? 0);
  const timers = useRef<number[]>([]);
  useEffect(() => {
    const L = view.last;
    const target = view.seats.map((x) => [...x.tokens]);
    if (!L || L.id === lastId.current) {
      setShown(target);
      return;
    }
    lastId.current = L.id;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const steps: number[] = [];
    if (L.from < 0) steps.push(0);
    else for (let p = L.from + 1; p <= L.to; p++) steps.push(p);
    // Start: alles wie vorher (Geschlagene noch auf dem Feld)
    setShown((prev) => {
      const base = target.map((row) => [...row]);
      base[L.seat][L.token] = L.from;
      for (const c of L.captured) base[c.seat][c.token] = c.from;
      return prev.length === base.length ? base : base;
    });
    steps.forEach((p, i) => {
      timers.current.push(
        window.setTimeout(() => {
          setShown((prev) => {
            const next = prev.map((row) => [...row]);
            next[L.seat][L.token] = p;
            return next;
          });
          sfx('hop', ID);
        }, 140 * (i + 1)),
      );
    });
    timers.current.push(
      window.setTimeout(() => {
        setShown(target);
        if (L.captured.length) sfx('capture', ID);
        else if (L.to === GOAL) sfx('goal', ID);
      }, 140 * (steps.length + 1) + 60),
    );
    return () => {
      timers.current.forEach(clearTimeout);
    };
  }, [view.last?.id, view.seats]); // eslint-disable-line react-hooks/exhaustive-deps
  return shown;
}

function View({ view, send, room }: GameViewProps<LView>) {
  const me = view.me;
  const mySlot = me >= 0 ? view.seats[me].slot : 3;
  // Wie bei Ludo King: deine Farbe unten links
  const rotate = ((3 - mySlot + 4) % 4) * 90;
  const shown = useAnimatedTokens(view);
  const myTurn = me >= 0 && view.turn === me;
  const [rolling, setRolling] = useState(false);
  const lastRoll = useRef(view.rollId);

  useEffect(() => {
    if (view.rollId !== lastRoll.current) {
      lastRoll.current = view.rollId;
      setRolling(true);
      sfx('dice', ID);
      const t = setTimeout(() => {
        setRolling(false);
        if (view.dice === 6) sfx('six', ID);
      }, 560);
      return () => clearTimeout(t);
    }
  }, [view.rollId, view.dice]);
  useEffect(() => {
    if (myTurn && view.phase === 'roll') sfx('turn', ID);
  }, [myTurn, view.phase]);
  useEffect(() => {
    if (view.phase === 'over' && me >= 0) sfx(view.seats[me].place === 1 ? 'fanfare' : 'fail', ID);
  }, [view.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leertaste = würfeln
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (myTurn && view.phase === 'roll') {
        e.preventDefault();
        send({ type: 'roll' });
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [myTurn, view.phase, send]);

  const canPick = myTurn && view.phase === 'move' && !rolling;
  // Figuren auf dem gleichen Feld leicht versetzt zeigen
  const pins = useMemo(() => {
    const list: { seat: number; token: number; x: number; y: number; slot: number; color: string; movable: boolean }[] = [];
    view.seats.forEach((seat, k) =>
      (shown[k] ?? seat.tokens).forEach((p, t) => {
        const [x, y] = spot(seat.slot, t, p);
        list.push({ seat: k, token: t, x, y, slot: seat.slot, color: seat.color, movable: canPick && k === me && view.movable.includes(t) });
      }),
    );
    const groups = new Map<string, typeof list>();
    for (const p of list) {
      const key = `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    const out: (typeof list[number] & { scale: number })[] = [];
    for (const g of groups.values()) {
      if (g.length === 1) out.push({ ...g[0], scale: 1 });
      else
        g.forEach((p, i) => {
          const a = (i / g.length) * Math.PI * 2;
          out.push({ ...p, x: p.x + Math.cos(a) * 0.22, y: p.y + Math.sin(a) * 0.22, scale: 0.7 });
        });
    }
    // Bewegliche zuletzt, damit sie oben liegen
    return out.sort((a, b) => Number(a.movable) - Number(b.movable) || a.y - b.y);
  }, [shown, view.seats, view.movable, canPick, me]);

  const cardFor = (pos: 'tl' | 'tr' | 'br' | 'bl') => {
    // Position nach Drehung → Slot
    const order = ['tl', 'tr', 'br', 'bl'];
    const slot = (order.indexOf(pos) - rotate / 90 + 8) % 4;
    const k = view.seats.findIndex((x) => x.slot === slot);
    if (k < 0) return <div className={`ld-card empty ${pos}`} />;
    const seat = view.seats[k];
    const p = seat.playerId ? room.players.find((x) => x.id === seat.playerId) : undefined;
    const active = view.turn === k && view.phase !== 'over';
    const home = seat.tokens.filter((t) => t === GOAL).length;
    return (
      <div className={`ld-card ${pos}${active ? ' active' : ''}`} style={{ ['--lc' as string]: COLORS[seat.color].main }}>
        <div className="ld-card-who">
          {p ? <Avatar name={p.name} color={COLORS[seat.color].main} avatar={p.avatar} size="sm" /> : <span className="ld-bot">🤖</span>}
          <div>
            <strong>{seat.name}</strong>
            <small>
              {NAME_DE[seat.color]} · {home}/4 im Ziel{seat.place ? ` · Platz ${seat.place}` : ''}
            </small>
          </div>
        </div>
        {active && <Dice value={view.dice} rolling={rolling} canRoll={myTurn && view.phase === 'roll'} onRoll={() => send({ type: 'roll' })} />}
      </div>
    );
  };

  const current = view.seats[view.turn];
  return (
    <div className="ld">
      <div className="ld-status">
        {view.phase === 'over' ? (
          <strong>🏆 {view.seats.find((x) => x.place === 1)?.name} gewinnt!</strong>
        ) : myTurn ? (
          <strong>{view.phase === 'roll' ? 'Du bist dran – würfeln! (Leertaste)' : view.movable.length ? 'Wähle eine Figur.' : 'Kein Zug möglich.'}</strong>
        ) : (
          <span>
            <i className="ld-dot" style={{ background: COLORS[current.color].main }} /> {current.name} ist dran …
          </span>
        )}
      </div>
      <div className="ld-table">
        {cardFor('tl')}
        {cardFor('tr')}
        <div className="ld-board">
          <svg viewBox="-0.2 -0.2 15.4 15.4">
            <g transform={`rotate(${rotate} 7.5 7.5)`}>
              <BoardArt />
              {pins.map((p) => (
                <Pin
                  key={`${p.seat}-${p.token}`}
                  x={p.x}
                  y={p.y}
                  color={p.color}
                  active={p.movable}
                  scale={p.scale}
                  rotate={rotate}
                  onClick={p.movable ? () => send({ type: 'move', token: p.token }) : undefined}
                />
              ))}
            </g>
          </svg>
        </div>
        {cardFor('bl')}
        {cardFor('br')}
      </div>
      <div className="ld-feed">
        {view.feed.slice(-3).map((f) => (
          <p key={f.id}>{f.text}</p>
        ))}
      </div>
    </div>
  );
}

function Cover() {
  return (
    <div className="ld-cover" aria-hidden="true">
      <svg viewBox="0 0 300 170" preserveAspectRatio="xMidYMid slice">
        <rect width="300" height="170" fill="#3b1d5e" />
        <g transform="translate(95 10) scale(10)">
          <BoardArt />
          <Pin x={2.5} y={6.5} color="red" active={false} rotate={0} />
          <Pin x={8.5} y={2.5} color="green" active={false} rotate={0} />
          <Pin x={12.5} y={8.5} color="yellow" active={false} rotate={0} />
          <Pin x={6.5} y={11.5} color="blue" active={false} rotate={0} />
        </g>
        <g className="ld-cover-dice" transform="translate(40 60)">
          <rect width="44" height="44" rx="10" fill="#fff" />
          {PIPS[6].map(([x, y], i) => (
            <circle key={i} cx={x * 0.44} cy={y * 0.44} r="4" fill="#222" />
          ))}
        </g>
      </svg>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Würfeln (Klick oder Leertaste). Mit einer 6 kommt eine Figur raus, und du würfelst nochmals.',
    'Landest du auf einer fremden Figur, fliegt sie nach Hause – und du darfst nochmals.',
    'Sterne und farbige Startfelder sind sicher. Drei Sechser hintereinander: Zug verfällt.',
    'Wer zuerst alle vier Figuren genau ins Ziel bringt, gewinnt.',
  ],
  music: {
    main: { bpm: 112, root: 52, scale: 'major', chords: [0, 3, 4, 0], lead: 'square', pad: 'triangle', bass: true, drums: 'groove', density: 0.3, seed: 33, level: 0.35 },
  },
  sfx: {
    dice: { wave: 'noise', notes: [0, 0, 0], step: 0.08, dur: 0.06, gain: 0.25, filter: 2500 },
    six: { wave: 'triangle', notes: [12, 19, 24], step: 0.06, dur: 0.12, gain: 0.2 },
    hop: { wave: 'sine', notes: [14], dur: 0.05, gain: 0.12 },
    capture: { wave: 'sawtooth', notes: [7, 0, -5], step: 0.07, dur: 0.14, gain: 0.18, filter: 1400 },
    goal: { wave: 'triangle', notes: [0, 7, 12, 16], step: 0.07, dur: 0.15, gain: 0.2 },
    turn: { wave: 'triangle', notes: [7, 12], step: 0.07, dur: 0.12, gain: 0.14 },
  },
};

export default module;
