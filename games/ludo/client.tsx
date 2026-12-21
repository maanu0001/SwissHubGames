import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar, Confetti } from '../ui-kit.tsx';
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

function Pin({ x, y, color, active, scale = 1, onClick, onHover, rotate, lift = 0, sx = 1, sy = 1, spin = 0 }: { x: number; y: number; color: string; active: boolean; scale?: number; onClick?: () => void; onHover?: (on: boolean) => void; rotate: number; lift?: number; sx?: number; sy?: number; spin?: number }) {
  const c = COLORS[color];
  // Schatten bleibt am Boden und wird kleiner, je höher die Figur fliegt
  const shadow = Math.max(0.35, 1 - lift * 0.45);
  return (
    <g
      className={`ld-pin${active ? ' active' : ''}`}
      transform={`translate(${x} ${y}) rotate(${-rotate}) scale(${scale})`}
      onClick={onClick}
      onPointerEnter={onHover && (() => onHover(true))}
      onPointerLeave={onHover && (() => onHover(false))}
      style={{ cursor: onClick ? 'pointer' : 'default' }}
    >
      {active && <circle r="0.62" className="ld-pin-ring" fill="none" stroke="#fff" strokeWidth="0.09" />}
      <ellipse cx="0" cy="0.32" rx={0.34 * shadow} ry={0.12 * shadow} fill={`rgb(0 0 0 / ${0.32 * shadow})`} />
      <g transform={`translate(0 ${(-lift).toFixed(3)}) translate(0 0.3) rotate(${spin.toFixed(1)} 0 -0.13) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(0 -0.3)`}>
        <g className="ld-pin-body">
          <path d="M0 0.3 C-0.32 0.3 -0.34 0.05 -0.2 -0.08 C-0.36 -0.2 -0.36 -0.52 0 -0.56 C0.36 -0.52 0.36 -0.2 0.2 -0.08 C0.34 0.05 0.32 0.3 0 0.3 Z" fill={`url(#ld-g-${color})`} stroke={c.dark} strokeWidth="0.06" />
          <ellipse cx="-0.1" cy="-0.38" rx="0.08" ry="0.06" fill="#fff" opacity="0.75" />
          <circle cx="0" cy="-0.3" r="0.12" fill="#fff" opacity="0.9" />
          <circle cx="0" cy="-0.3" r="0.06" fill={c.main} />
        </g>
      </g>
      {/* Grössere, unsichtbare Klickfläche */}
      {onClick && <circle r="0.62" fill="transparent" />}
    </g>
  );
}

function PinGradients() {
  return (
    <defs>
      {Object.entries(COLORS).map(([k, c]) => (
        <radialGradient key={k} id={`ld-g-${k}`} cx="0.35" cy="0.25" r="0.85">
          <stop offset="0" stopColor={c.light} />
          <stop offset="0.35" stopColor={c.main} />
          <stop offset="1" stopColor={c.dark} />
        </radialGradient>
      ))}
    </defs>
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

function Face({ n }: { n: number }) {
  return (
    <svg viewBox="0 0 100 100" className={`ld-face f${n}`}>
      <defs>
        <radialGradient id={`ld-df-${n}`} cx="0.3" cy="0.25" r="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e4e2ea" />
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="100" height="100" rx="18" fill={`url(#ld-df-${n})`} stroke="#cfcbd8" strokeWidth="2" />
      {PIPS[n].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="9.5" fill="#1d1d24" />
      ))}
    </svg>
  );
}

/** Drehung, damit Seite n nach vorn schaut. */
const FACE_ROT: Record<number, [number, number]> = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };

/** Echter 3D-Würfel: springt hoch, überschlägt sich und landet auf der gewürfelten Zahl. */
function Dice({ value, rollId, rolling, canRoll, onRoll, bad, big }: { value: number | null; rollId: number; rolling: boolean; canRoll: boolean; onRoll: () => void; bad: boolean; big?: boolean }) {
  const rot = useRef<[number, number]>(value ? FACE_ROT[value] : [0, 0]);
  const seen = useRef(rollId);
  if (rollId !== seen.current && value) {
    seen.current = rollId;
    const [fx, fy] = FACE_ROT[value];
    // Immer vorwärts drehen: zwei bis drei volle Umdrehungen auf beiden Achsen
    const turns = (cur: number, to: number, extra: number) => {
      const base = Math.ceil((cur - to) / 360) * 360 + to;
      return base + 360 * extra;
    };
    rot.current = [turns(rot.current[0], fx, 2), turns(rot.current[1], fy, 1 + Math.round(Math.random()))];
  }
  const [rx, ry] = rot.current;
  return (
    <button type="button" className={`ld-dice${big ? ' big' : ''}${rolling ? ' rolling' : ''}${canRoll ? ' can' : ''}${value === 6 && !rolling && !canRoll ? ' six' : ''}${bad && !rolling ? ' bad' : ''}`} disabled={!canRoll} onClick={onRoll} aria-label={canRoll ? 'Würfeln' : `Würfel: ${value ?? '–'}`}>
      <span className="ld-dice-shadow" />
      <span className="ld-dice-hop">
        <span className="ld-cube" style={{ transform: `rotateX(${rx}deg) rotateY(${ry}deg)` }}>
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <Face key={n} n={n} />
          ))}
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- Bewegung

interface Spot {
  x: number;
  y: number;
  scale: number;
}
interface Segment {
  from: Spot;
  to: Spot;
  start: number;
  dur: number;
  /** Sprunghöhe in Feldern. */
  arc: number;
  spin?: number;
  squash?: boolean;
}
interface Burst {
  id: number;
  x: number;
  y: number;
  color: string;
  kind: 'puff' | 'stars' | 'ring';
  at: number;
}
export interface PinPose {
  x: number;
  y: number;
  scale: number;
  lift: number;
  sx: number;
  sy: number;
  spin: number;
}

const ease = (u: number) => 1 - Math.pow(1 - u, 2.2);

/** Endlage aller Figuren; mehrere auf einem Feld rücken kleiner zusammen. */
function layout(seats: SeatView[]): Map<string, Spot> {
  const raw: { key: string; x: number; y: number }[] = [];
  seats.forEach((seat, k) => seat.tokens.forEach((p, t) => {
    const [x, y] = spot(seat.slot, t, p);
    raw.push({ key: `${k}-${t}`, x, y });
  }));
  const groups = new Map<string, typeof raw>();
  for (const p of raw) {
    const g = `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
    groups.set(g, [...(groups.get(g) ?? []), p]);
  }
  const out = new Map<string, Spot>();
  for (const g of groups.values()) {
    if (g.length === 1) out.set(g[0].key, { x: g[0].x, y: g[0].y, scale: 1 });
    else
      g.forEach((p, i) => {
        const a = (i / g.length) * Math.PI * 2 - Math.PI / 4;
        out.set(p.key, { x: p.x + Math.cos(a) * 0.22, y: p.y + Math.sin(a) * 0.22, scale: 0.72 });
      });
  }
  return out;
}

/**
 * Lässt die Figuren Feld für Feld hüpfen, Geschlagene im hohen Bogen nach
 * Hause fliegen und Funken sprühen. Läuft mit requestAnimationFrame.
 */
function useMotion(view: LView) {
  const sig = view.seats.map((x) => x.tokens.join(',')).join('|');
  const target = useMemo(() => layout(view.seats), [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const settled = useRef<Map<string, Spot>>(target);
  const segs = useRef<Map<string, Segment[]>>(new Map());
  const bursts = useRef<Burst[]>([]);
  const lastId = useRef(view.last?.id ?? 0);
  const burstId = useRef(0);
  const [now, setNow] = useState(() => performance.now());
  const [shake, setShake] = useState(0);
  const until = useRef(0);

  useEffect(() => {
    const t0 = performance.now();
    const prev = settled.current;
    const L = view.last;
    const fresh = L && L.id !== lastId.current;
    const plan = new Map<string, Segment[]>();
    // Laufende Animationen sauber beenden: von der aktuellen Lage aus weiter
    const startOf = (key: string): Spot => {
      const running = segs.current.get(key);
      if (running?.length) {
        const pose = poseAt(running, t0, prev.get(key) ?? target.get(key)!);
        return { x: pose.x, y: pose.y, scale: pose.scale };
      }
      return prev.get(key) ?? target.get(key)!;
    };
    let landAt = t0;
    if (fresh && L) {
      lastId.current = L.id;
      const key = `${L.seat}-${L.token}`;
      const seat = view.seats[L.seat];
      const list: Segment[] = [];
      let cur = startOf(key);
      let at = t0;
      const steps: number[] = [];
      if (L.from < 0) steps.push(0);
      else for (let p = L.from + 1; p <= L.to; p++) steps.push(p);
      steps.forEach((p, i) => {
        const last = i === steps.length - 1;
        const [x, y] = spot(seat.slot, L.token, p);
        const to = last ? target.get(key)! : { x, y, scale: 1 };
        const dur = L.from < 0 ? 300 : 150;
        list.push({ from: cur, to, start: at, dur, arc: L.from < 0 ? 1.1 : last ? 0.5 : 0.36, squash: true });
        sfx(L.from < 0 ? 'out' : 'hop', ID, { pitch: Math.min(10, i * 1.2), delay: (at - t0 + dur * 0.8) / 1000 });
        cur = to;
        at += dur;
      });
      plan.set(key, list);
      landAt = at;
      const [lx, ly] = spot(seat.slot, L.token, L.to);
      if (L.captured.length) {
        sfx('capture', ID, { delay: (landAt - t0) / 1000 });
        bursts.current.push({ id: ++burstId.current, x: lx, y: ly, color: COLORS[seat.color].main, kind: 'puff', at: landAt });
        for (const c of L.captured) {
          const ck = `${c.seat}-${c.token}`;
          plan.set(ck, [{ from: startOf(ck), to: target.get(ck)!, start: landAt + 40, dur: 620, arc: 3.2, spin: 720 }]);
        }
        window.setTimeout(() => setShake((n) => n + 1), landAt - t0);
      } else if (L.to === GOAL) {
        sfx('goal', ID, { delay: (landAt - t0) / 1000 });
        bursts.current.push({ id: ++burstId.current, x: lx, y: ly, color: COLORS[seat.color].main, kind: 'stars', at: landAt });
      } else if (L.from < 0) {
        bursts.current.push({ id: ++burstId.current, x: lx, y: ly, color: COLORS[seat.color].main, kind: 'ring', at: landAt });
      }
    }
    // Alle anderen, die ihren Platz ändern (zusammenrücken), gleiten weich hin
    for (const [key, to] of target) {
      if (plan.has(key)) continue;
      // Läuft schon eine Animation zum gleichen Ziel? Weiterlaufen lassen.
      const running = segs.current.get(key);
      const lastSeg = running?.[running.length - 1];
      if (lastSeg && lastSeg.start + lastSeg.dur > t0 && Math.hypot(lastSeg.to.x - to.x, lastSeg.to.y - to.y) < 0.01 && lastSeg.to.scale === to.scale) {
        plan.set(key, running!);
        continue;
      }
      const from = startOf(key);
      if (Math.abs(from.x - to.x) + Math.abs(from.y - to.y) + Math.abs(from.scale - to.scale) < 0.001) continue;
      // Wer auf dem Zielfeld wartet, rückt erst beim Landen zur Seite
      const onLanding = fresh && L && (() => {
        const [lx, ly] = spot(view.seats[L.seat].slot, L.token, L.to);
        return Math.hypot(to.x - lx, to.y - ly) < 0.4;
      })();
      plan.set(key, [{ from, to, start: onLanding ? landAt - 60 : t0, dur: 180, arc: 0 }]);
    }
    segs.current = plan;
    settled.current = target;
    const end = Math.max(t0, ...[...plan.values()].map((l) => l[l.length - 1].start + l[l.length - 1].dur), ...bursts.current.map((b) => b.at + 900));
    until.current = end;
    let raf = 0;
    const loop = (t: number) => {
      setNow(t);
      if (t < until.current + 30) raf = requestAnimationFrame(loop);
      else bursts.current = bursts.current.filter((b) => t - b.at < 900);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  const pose = (key: string): PinPose => {
    const end = target.get(key) ?? { x: 0, y: 0, scale: 1 };
    const list = segs.current.get(key);
    if (!list?.length) return { ...end, lift: 0, sx: 1, sy: 1, spin: 0 };
    return poseAt(list, now, end);
  };
  return { pose, bursts: bursts.current, now, busy: now < until.current, shake };
}

function poseAt(list: Segment[], t: number, end: Spot): PinPose {
  if (t < list[0].start) return { ...list[0].from, lift: 0, sx: 1, sy: 1, spin: 0 };
  const seg = list.find((s) => t < s.start + s.dur);
  if (!seg) return { ...end, lift: 0, sx: 1, sy: 1, spin: 0 };
  const u = Math.max(0, (t - seg.start) / seg.dur);
  // 80 % Flug, 20 % Landung mit Stauchen
  const air = seg.squash ? Math.min(1, u / 0.8) : u;
  const k = seg.arc > 1 ? air : ease(air);
  const x = seg.from.x + (seg.to.x - seg.from.x) * k;
  const y = seg.from.y + (seg.to.y - seg.from.y) * k;
  const scale = seg.from.scale + (seg.to.scale - seg.from.scale) * k;
  const lift = seg.arc * 4 * air * (1 - air);
  let sx = 1;
  let sy = 1;
  if (seg.squash && u > 0.8) {
    const q = Math.sin(((u - 0.8) / 0.2) * Math.PI);
    sx = 1 + 0.16 * q;
    sy = 1 - 0.22 * q;
  } else if (seg.arc > 0) {
    // In der Luft leicht gestreckt
    const q = Math.sin(air * Math.PI);
    sx = 1 - 0.06 * q;
    sy = 1 + 0.08 * q;
  }
  return { x, y, scale, lift, sx, sy, spin: (seg.spin ?? 0) * air };
}

/** Funken, Rauch und Sterne – deterministisch aus der Id, ohne Zustand. */
function Bursts({ list, now }: { list: Burst[]; now: number }) {
  return (
    <g className="ld-bursts" pointerEvents="none">
      {list.map((b) => {
        const age = (now - b.at) / 1000;
        if (age < 0 || age > 0.9) return null;
        if (b.kind === 'ring') {
          const r = 0.3 + age * 1.6;
          return <circle key={b.id} cx={b.x} cy={b.y} r={r} fill="none" stroke={b.color} strokeWidth={0.12 * (1 - age / 0.9)} opacity={1 - age / 0.9} />;
        }
        const n = b.kind === 'stars' ? 14 : 12;
        return (
          <g key={b.id}>
            {b.kind === 'puff' && <circle cx={b.x} cy={b.y} r={0.3 + age * 1.4} fill="none" stroke="#fff" strokeWidth={0.1 * (1 - age / 0.9)} opacity={1 - age / 0.9} />}
            {Array.from({ length: n }, (_, i) => {
              const seed = Math.sin(b.id * 91 + i * 17) * 10000;
              const rnd = seed - Math.floor(seed);
              const a = (i / n) * Math.PI * 2 + rnd;
              const v = (b.kind === 'stars' ? 2.6 : 1.9) * (0.6 + rnd * 0.6);
              const d = v * age - 0.9 * age * age;
              const x = b.x + Math.cos(a) * d;
              const y = b.y + Math.sin(a) * d + (b.kind === 'stars' ? 1.4 * age * age : 0);
              const o = Math.max(0, 1 - age / 0.9);
              const r = (b.kind === 'puff' ? 0.16 : 0.12) * (1 - age * 0.6);
              const col = b.kind === 'stars' ? ['#ffe066', '#fff', b.color][i % 3] : i % 2 ? b.color : '#fff';
              return b.kind === 'stars' ? (
                <path key={i} d={`M${x} ${y - r * 1.6} L${x + r * 0.5} ${y} L${x} ${y + r * 1.6} L${x - r * 0.5} ${y} Z`} fill={col} opacity={o} transform={`rotate(${age * 400} ${x} ${y})`} />
              ) : (
                <circle key={i} cx={x} cy={y} r={r} fill={col} opacity={o} />
              );
            })}
          </g>
        );
      })}
    </g>
  );
}

function TurnBar({ deadline, offset }: { deadline: number | null; offset: number }) {
  if (!deadline) return null;
  const left = Math.max(0, deadline - (Date.now() + offset));
  return <i key={deadline} className="ld-timer" style={{ animationDuration: `${left}ms` }} />;
}

function View({ view, send, room }: GameViewProps<LView>) {
  const me = view.me;
  const mySlot = me >= 0 ? view.seats[me].slot : 3;
  // Wie bei Ludo King: deine Farbe unten links
  const rotate = ((3 - mySlot + 4) % 4) * 90;
  const motion = useMotion(view);
  const myTurn = me >= 0 && view.turn === me;
  const [rolling, setRolling] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const lastRoll = useRef(view.rollId);
  const offset = useMemo(() => room.serverNow - Date.now(), [room.serverNow]);
  const seat3 = view.seats[view.turn];
  const threeSixes = view.phase === 'move' && view.dice === 6 && !view.movable.length;

  useEffect(() => {
    if (view.rollId !== lastRoll.current) {
      lastRoll.current = view.rollId;
      setRolling(true);
      sfx('dice', ID);
      const t = setTimeout(() => {
        setRolling(false);
        if (view.dice === 6) sfx('six', ID);
        else if (view.phase === 'move' && !view.movable.length && view.turn === me) sfx('nomove', ID);
      }, 680);
      return () => clearTimeout(t);
    }
  }, [view.rollId, view.dice]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (myTurn && view.phase === 'roll') sfx('turn', ID);
  }, [myTurn, view.phase]);
  useEffect(() => {
    if (view.phase === 'over' && me >= 0) sfx(view.seats[me].place === 1 ? 'win' : 'fail', ID);
  }, [view.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const canRoll = myTurn && view.phase === 'roll' && !motion.busy;
  // Leertaste = würfeln
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (canRoll) {
        e.preventDefault();
        send({ type: 'roll' });
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [canRoll, send]);

  const canPick = myTurn && view.phase === 'move' && !rolling;
  const pins = useMemo(() => {
    const list = view.seats.flatMap((seat, k) =>
      seat.tokens.map((_, t) => ({ seat: k, token: t, color: seat.color, movable: canPick && k === me && view.movable.includes(t), pose: motion.pose(`${k}-${t}`) })),
    );
    // Bewegliche und fliegende zuletzt, damit sie oben liegen
    return list.sort((a, b) => Number(a.movable) - Number(b.movable) || a.pose.lift - b.pose.lift || a.pose.y - b.pose.y);
  }, [view.seats, view.movable, canPick, me, motion]);

  // Vorschau: Weg und Ziel der Figur unter der Maus
  const preview = useMemo(() => {
    if (hover === null || !canPick || view.dice === null) return null;
    const seat = view.seats[me];
    const from = seat.tokens[hover];
    const to = from < 0 ? 0 : from + view.dice;
    const path: [number, number][] = [];
    for (let p = Math.max(0, from + 1); p <= to; p++) path.push(spot(seat.slot, hover, p));
    if (from < 0) path.push(spot(seat.slot, hover, 0));
    return { path, color: COLORS[seat.color].main };
  }, [hover, canPick, view.dice, view.seats, me]);
  useEffect(() => {
    if (!canPick) setHover(null);
  }, [canPick]);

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
    const mine = k === me;
    const tap = mine && active && canRoll;
    return (
      <div
        className={`ld-card ${pos}${active ? ' active' : ''}${seat.place ? ' done' : ''}${mine ? ' me' : ''}${tap ? ' tap' : ''}`}
        style={{ ['--lc' as string]: COLORS[seat.color].main }}
        onClick={tap ? () => send({ type: 'roll' }) : undefined}
      >
        <div className="ld-card-who">
          {p ? <Avatar name={p.name} color={COLORS[seat.color].main} avatar={p.avatar} size="sm" /> : <span className="ld-bot">🤖</span>}
          <div>
            <strong>{seat.name}</strong>
            <small>
              <span className="ld-homes">
                {[0, 1, 2, 3].map((i) => (
                  <i key={i} className={i < home ? 'on' : ''} />
                ))}
              </span>
              {seat.place ? ` Platz ${seat.place}` : ` ${NAME_DE[seat.color]}`}
            </small>
            {tap && (
              <em className="ld-tap">
                <span className="long">Tippe zum Würfeln</span>
                <span className="short">Tippen!</span>
              </em>
            )}
          </div>
        </div>
        {active && (
          <div className="ld-dice-slot">
            <Dice value={view.dice} rollId={view.rollId} rolling={rolling} canRoll={canRoll} bad={threeSixes} big={mine} onRoll={() => send({ type: 'roll' })} />
          </div>
        )}
        {active && <TurnBar deadline={view.deadline} offset={offset} />}
      </div>
    );
  };

  const winner = view.seats.find((x) => x.place === 1);
  const iWon = view.phase === 'over' && me >= 0 && view.seats[me].place === 1;
  return (
    <div className="ld">
      <div className={`ld-status${myTurn && view.phase !== 'over' ? ' mine' : ''}`} key={`${view.turn}-${view.phase}`}>
        {view.phase === 'over' ? (
          <strong>🏆 {winner?.name} gewinnt!</strong>
        ) : myTurn ? (
          <strong>{view.phase === 'roll' ? 'Du bist dran – würfeln! (Leertaste)' : rolling ? 'Würfelt …' : view.movable.length ? 'Wähle eine Figur.' : threeSixes ? 'Drei Sechser – Pech gehabt!' : 'Kein Zug möglich.'}</strong>
        ) : (
          <span>
            <i className="ld-dot" style={{ background: COLORS[seat3.color].main }} /> {seat3.name} ist dran …
          </span>
        )}
      </div>
      <div className="ld-table">
        {cardFor('tl')}
        {cardFor('tr')}
        <div className={`ld-board${motion.shake % 2 ? ' shake-a' : motion.shake ? ' shake-b' : ''}`}>
          <svg viewBox="-0.2 -0.2 15.4 15.4">
            <PinGradients />
            <g transform={`rotate(${rotate} 7.5 7.5)`}>
              <BoardArt />
              {preview && (
                <g className="ld-preview" pointerEvents="none">
                  {preview.path.slice(0, -1).map(([x, y], i) => (
                    <circle key={i} cx={x} cy={y} r="0.11" fill={preview.color} opacity="0.75" />
                  ))}
                  {preview.path.length > 0 && <circle className="ld-target" cx={preview.path[preview.path.length - 1][0]} cy={preview.path[preview.path.length - 1][1]} r="0.42" fill="none" stroke={preview.color} strokeWidth="0.1" strokeDasharray="0.2 0.12" />}
                </g>
              )}
              {pins.map((p) => (
                <Pin
                  key={`${p.seat}-${p.token}`}
                  x={p.pose.x}
                  y={p.pose.y}
                  scale={p.pose.scale}
                  lift={p.pose.lift}
                  sx={p.pose.sx}
                  sy={p.pose.sy}
                  spin={p.pose.spin}
                  color={p.color}
                  active={p.movable}
                  rotate={rotate}
                  onHover={p.movable ? (on) => setHover(on ? p.token : null) : undefined}
                  onClick={p.movable ? () => send({ type: 'move', token: p.token }) : undefined}
                />
              ))}
              <Bursts list={motion.bursts} now={motion.now} />
            </g>
          </svg>
          {iWon && <Confetti />}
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
    // Würfel klappert im Becher, kullert und bleibt mit einem Klack liegen
    dice: (k) => {
      let at = 0;
      for (let i = 0; i < 9; i++) {
        at += k.rnd(0.035, 0.075);
        const g = 0.32 * (1 - i / 12);
        k.noise({ at, dur: 0.035, gain: g, filter: k.rnd(2600, 4200), type: 'bandpass', q: 3 });
        k.tone({ wave: 'triangle', hz: k.rnd(900, 1500), at, dur: 0.03, gain: g * 0.25 });
      }
      k.noise({ at: 0.64, dur: 0.06, gain: 0.45, filter: 1800, type: 'bandpass', q: 1.4 });
      k.tone({ hz: 180, to: 110, at: 0.64, dur: 0.09, gain: 0.35 });
    },
    six: (k) => {
      [0, 4, 7, 12].forEach((n, i) => k.tone({ wave: 'triangle', hz: 784 * Math.pow(2, n / 12), at: i * 0.05, dur: 0.25, gain: 0.16 }));
      k.tone({ hz: 2637, at: 0.2, dur: 0.4, gain: 0.06 });
    },
    nomove: (k) => {
      k.tone({ wave: 'triangle', hz: 330, to: 250, dur: 0.18, gain: 0.14 });
      k.tone({ wave: 'triangle', hz: 262, to: 196, at: 0.15, dur: 0.25, gain: 0.14 });
    },
    // Hüpfer: weicher «Boing», höher bei jedem Feld (pitch kommt von aussen)
    hop: (k) => {
      k.tone({ hz: 520, to: 760, dur: 0.07, gain: 0.16 });
      k.noise({ dur: 0.025, gain: 0.12, filter: 2200, type: 'bandpass', q: 2 });
    },
    out: (k) => {
      k.tone({ hz: 300, to: 900, dur: 0.16, gain: 0.2 });
      k.tone({ wave: 'triangle', hz: 1200, at: 0.12, dur: 0.18, gain: 0.1 });
    },
    // Rauswurf: Klatsch, Pfiff nach unten, Plumps
    capture: (k) => {
      k.noise({ dur: 0.12, gain: 0.55, filter: 3000, sweep: 600, type: 'lowpass' });
      k.tone({ wave: 'square', hz: 1400, to: 300, at: 0.04, dur: 0.45, gain: 0.07, filter: 2500 });
      k.tone({ hz: 140, to: 60, at: 0.05, dur: 0.25, gain: 0.4 });
      k.tone({ hz: 220, to: 120, at: 0.62, dur: 0.12, gain: 0.25 });
    },
    goal: (k) => {
      [0, 4, 7, 12, 16, 19].forEach((n, i) => k.tone({ wave: 'triangle', hz: 523 * Math.pow(2, n / 12), at: i * 0.055, dur: 0.3, gain: 0.15 }));
      for (let i = 0; i < 6; i++) k.tone({ hz: k.rnd(2500, 4200), at: 0.25 + i * 0.05, dur: 0.12, gain: 0.04 });
    },
    turn: (k) => {
      k.tone({ wave: 'triangle', hz: 659, dur: 0.12, gain: 0.13 });
      k.tone({ wave: 'triangle', hz: 988, at: 0.08, dur: 0.18, gain: 0.13 });
    },
    win: (k) => {
      [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach((n, i) => k.tone({ wave: i % 2 ? 'triangle' : 'square', hz: 392 * Math.pow(2, n / 12), at: i * 0.1, dur: 0.22, gain: 0.1, filter: 3000 }));
    },
  },
};

export default module;
