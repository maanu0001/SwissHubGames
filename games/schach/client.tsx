import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import type { PlayerView } from '../../packages/shared/src/protocol.ts';
import { sfx } from '../sound.ts';
import { Avatar, Confetti } from '../ui-kit.tsx';
import { type Color, type Outcome, PIECE_VALUE, START_FEN, inCheck, kingSquare, legalMoves, parseFen, sqName } from './engine.ts';
import { diffMoves } from './motion.ts';
import { pieceUrl } from './pieces.ts';
import './schach.css';

const ID = 'schach';

interface CView {
  fen: string;
  white: string;
  black: string;
  me: Color | null;
  moves: { san: string; from: number; to: number; fen: string; spent: number }[];
  control: string;
  increment: number;
  clock: Record<Color, number>;
  running: Color | null;
  clockRunning: boolean;
  untimed: boolean;
  turnStarted: number;
  firstMoveMs: number;
  drawOffer: Color | null;
  outcome: Outcome | null;
  absent: string[];
}

const RESULT_TEXT: Record<Outcome['result'], string> = {
  checkmate: 'Schachmatt',
  stalemate: 'Patt',
  insufficient: 'Zu wenig Material',
  repetition: 'Dreifache Wiederholung',
  fifty: '50-Züge-Regel',
  agreement: 'Remis vereinbart',
  'timeout-draw': 'Zeit abgelaufen, aber kein Matt mehr möglich',
  resign: 'Aufgegeben',
  timeout: 'Zeit abgelaufen',
  abandon: 'Kein erster Zug',
};
const colorName = (c: Color) => (c === 'w' ? 'Weiss' : 'Schwarz');

function fmtClock(ms: number) {
  const t = Math.max(0, ms);
  if (t < 20_000) return `0:${(t / 1000).toFixed(1).padStart(4, '0')}`;
  const s = Math.ceil(t / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Materialbilanz: geschlagene Figuren pro Seite und Vorsprung. */
function material(board: string[]) {
  const start: Record<string, number> = { P: 8, N: 2, B: 2, R: 2, Q: 1 };
  const count = (c: Color) => {
    const n: Record<string, number> = { P: 0, N: 0, B: 0, R: 0, Q: 0 };
    for (const pc of board) if (pc && pc[0] === c && pc[1] !== 'K') n[pc[1]]++;
    return n;
  };
  const w = count('w');
  const b = count('b');
  // Von Weiss geschlagen = fehlende schwarze Figuren
  const lost = (n: Record<string, number>) => ['Q', 'R', 'B', 'N', 'P'].flatMap((t) => Array(Math.max(0, start[t] - n[t])).fill(t) as string[]);
  const score = (n: Record<string, number>) => Object.entries(n).reduce((a, [t, k]) => a + PIECE_VALUE[t] * k, 0);
  return { byWhite: lost(b), byBlack: lost(w), diff: score(w) - score(b) };
}

function useClock(view: CView, offset: number) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    if (!view.running) return;
    const id = setInterval(() => setNow(Date.now() + offset), 100);
    return () => clearInterval(id);
  }, [view.running, offset]);
  const left = (c: Color) => (view.clockRunning && view.running === c ? view.clock[c] - (now - view.turnStarted) : view.clock[c]);
  const firstLeft = !view.clockRunning && view.running && !view.outcome && view.moves.length < 2 ? view.firstMoveMs - (now - view.turnStarted) : null;
  return { left, firstLeft };
}

type Premove = { from: number; to: number } | null;

function Board({
  fen,
  orientation,
  me,
  lastMove,
  live,
  onMove,
  premove,
  setPremove,
  overlay,
}: {
  overlay?: React.ReactNode;
  fen: string;
  orientation: Color;
  me: Color | null;
  lastMove: { from: number; to: number } | null;
  live: boolean;
  onMove: (from: number, to: number, promo?: string) => void;
  premove: Premove;
  setPremove: (p: Premove) => void;
}) {
  const pos = useMemo(() => parseFen(fen), [fen]);
  const myTurn = live && me !== null && pos.turn === me;
  const canPremove = live && me !== null && pos.turn !== me;
  const [sel, setSel] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ sq: number; x: number; y: number } | null>(null);
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);
  const [marks, setMarks] = useState<number[]>([]);
  const [arrows, setArrows] = useState<[number, number][]>([]);
  const boardRef = useRef<HTMLDivElement>(null);
  const rightFrom = useRef<number | null>(null);
  const downAt = useRef<{ sq: number; wasSel: boolean } | null>(null);
  const [hoverSq, setHoverSq] = useState(-1);
  const pieceEls = useRef(new Map<number, HTMLImageElement>());
  const prevBoard = useRef<string[]>(pos.board);
  const dropped = useRef<{ from: number; to: number } | null>(null);
  const [fading, setFading] = useState<{ sq: number; pc: string; key: number }[]>([]);
  const fadeKey = useRef(0);

  // Figuren gleiten vom alten aufs neue Feld (wie auf chess.com)
  useLayoutEffect(() => {
    const prev = prevBoard.current;
    prevBoard.current = pos.board;
    if (prev === pos.board) return;
    const { moves, gone, jump } = diffMoves(prev, pos.board);
    if (jump) {
      setFading([]);
      return;
    }
    const drop = dropped.current;
    dropped.current = null;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const m of moves) {
      // Selbst hingezogen? Dann steht sie schon dort.
      if (drop && drop.from === m.from && drop.to === m.to) continue;
      const el = pieceEls.current.get(m.to);
      if (!el || reduce) continue;
      const a = center(m.from);
      const b = center(m.to);
      el.classList.add('moving');
      const anim = el.animate([{ transform: `translate(${(a.x - b.x) * 100}%, ${(a.y - b.y) * 100}%)` }, { transform: 'translate(0, 0)' }], {
        duration: Math.min(260, 150 + Math.hypot(a.x - b.x, a.y - b.y) * 18),
        easing: 'cubic-bezier(0.25, 0.8, 0.35, 1)',
      });
      anim.onfinish = anim.oncancel = () => el.classList.remove('moving');
    }
    if (gone.length && !reduce) {
      const items = gone.map((g) => ({ ...g, key: ++fadeKey.current }));
      setFading(items);
      const t = setTimeout(() => setFading((f) => f.filter((x) => !items.includes(x))), 320);
      return () => clearTimeout(t);
    }
  }, [pos.board]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ziele: am Zug = legale Züge, sonst Vorauszug (Stellung, als wärst du dran)
  const targets = useMemo(() => {
    if (sel === null || me === null || !live) return [] as number[];
    if (myTurn) return legalMoves(pos).filter((m) => m.from === sel).map((m) => m.to);
    if (canPremove) {
      const pretend = { ...pos, turn: me, ep: -1 };
      // Vorauszüge dürfen auch auf eigene Figuren zielen (die könnten bis dann weg sein)
      const board = pretend.board.map((pc, i) => (pc && pc[0] === me && pc[1] !== 'K' && i !== sel ? '' : pc));
      return legalMoves({ ...pretend, board }).filter((m) => m.from === sel).map((m) => m.to);
    }
    return [];
  }, [sel, pos, me, myTurn, canPremove, live]);

  useEffect(() => {
    setSel(null);
    setPromo(null);
  }, [fen]);

  const sqAt = (clientX: number, clientY: number) => {
    const r = boardRef.current!.getBoundingClientRect();
    const fx = Math.floor(((clientX - r.left) / r.width) * 8);
    const fy = Math.floor(((clientY - r.top) / r.height) * 8);
    if (fx < 0 || fy < 0 || fx > 7 || fy > 7) return -1;
    return orientation === 'w' ? fy * 8 + fx : (7 - fy) * 8 + (7 - fx);
  };

  const tryMove = (from: number, to: number) => {
    if (from === to) return false;
    if (myTurn) {
      const ms = legalMoves(pos).filter((m) => m.from === from && m.to === to);
      if (!ms.length) return false;
      if (ms[0].promo) {
        setPromo({ from, to });
        return true;
      }
      onMove(from, to);
      setSel(null);
      return true;
    }
    if (canPremove && targets.includes(to)) {
      setPremove({ from, to });
      setSel(null);
      sfx('premove', ID);
      return true;
    }
    return false;
  };

  const down = (e: React.PointerEvent) => {
    const sq = sqAt(e.clientX, e.clientY);
    if (sq < 0) return;
    if (e.button === 2) {
      rightFrom.current = sq;
      return;
    }
    if (e.button !== 0) return;
    setMarks([]);
    setArrows([]);
    if (premove) setPremove(null);
    const pc = pos.board[sq];
    if (sel !== null && sel !== sq && targets.includes(sq)) {
      tryMove(sel, sq);
      return;
    }
    if (pc && me && pc[0] === me && live) {
      downAt.current = { sq, wasSel: sel === sq };
      setSel(sq);
      setDrag({ sq, x: e.clientX, y: e.clientY });
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    } else setSel(null);
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    setDrag({ ...drag, x: e.clientX, y: e.clientY });
    setHoverSq(sqAt(e.clientX, e.clientY));
  };
  const up = (e: React.PointerEvent) => {
    const sq = sqAt(e.clientX, e.clientY);
    if (e.button === 2) {
      const from = rightFrom.current;
      rightFrom.current = null;
      if (from === null || sq < 0) return;
      if (from === sq) setMarks((m) => (m.includes(sq) ? m.filter((x) => x !== sq) : [...m, sq]));
      else setArrows((a) => (a.some(([f, t]) => f === from && t === sq) ? a.filter(([f, t]) => !(f === from && t === sq)) : [...a, [from, sq]]));
      return;
    }
    if (!drag) return;
    setDrag(null);
    setHoverSq(-1);
    if (sq >= 0 && sq !== drag.sq) {
      dropped.current = { from: drag.sq, to: sq };
      if (!tryMove(drag.sq, sq)) {
        dropped.current = null;
        sfx('illegal', ID);
      }
    } else if (sq === drag.sq && downAt.current?.wasSel) setSel(null);
    downAt.current = null;
  };

  const checkSq = inCheck(pos) ? kingSquare(pos.board, pos.turn) : -1;
  const squares = [];
  for (let i = 0; i < 64; i++) {
    const sq = orientation === 'w' ? i : 63 - i;
    const f = sq % 8;
    const r = Math.floor(sq / 8);
    const light = (f + r) % 2 === 0;
    const pc = pos.board[sq];
    const row = Math.floor(i / 8);
    const col = i % 8;
    const cls = [
      'cs-sq',
      light ? 'l' : 'd',
      lastMove && (lastMove.from === sq || lastMove.to === sq) ? 'last' : '',
      sel === sq ? 'sel' : '',
      premove && (premove.from === sq || premove.to === sq) ? 'pre' : '',
      marks.includes(sq) ? 'mark' : '',
      checkSq === sq ? (legalMoves(pos).length ? 'check' : 'check mated') : '',
      drag && hoverSq === sq ? 'hover' : '',
    ]
      .filter(Boolean)
      .join(' ');
    squares.push(
      <div key={sq} className={cls}>
        {col === 0 && <span className="cs-coord rank">{8 - r}</span>}
        {row === 7 && <span className="cs-coord file">{'abcdefgh'[f]}</span>}
        {fading
          .filter((f) => f.sq === sq)
          .map((f) => (
            <img key={f.key} className="cs-piece fading" src={pieceUrl(f.pc)} alt="" draggable={false} />
          ))}
        {pc && !(drag && drag.sq === sq) && (
          <img
            ref={(el) => {
              if (el) pieceEls.current.set(sq, el);
            }}
            className={`cs-piece${premove?.from === sq ? ' ghosted' : ''}${sel === sq ? ' lifted' : ''}`}
            src={pieceUrl(pc)}
            alt=""
            draggable={false}
          />
        )}
        {pc && drag && drag.sq === sq && <img className="cs-piece ghost" src={pieceUrl(pc)} alt="" draggable={false} />}
        {targets.includes(sq) && <span key={`t${sel}`} className={pc ? 'cs-capture' : 'cs-dot'} />}
      </div>,
    );
  }

  const center = (sq: number) => {
    const f = sq % 8;
    const r = Math.floor(sq / 8);
    return orientation === 'w' ? { x: f + 0.5, y: r + 0.5 } : { x: 7 - f + 0.5, y: 7 - r + 0.5 };
  };
  const promoFile = promo ? (orientation === 'w' ? promo.to % 8 : 7 - (promo.to % 8)) : 0;
  const promoTop = promo ? center(promo.to).y < 4 : true;

  return (
    <div className="cs-board-wrap">
      <div
        ref={boardRef}
        className={`cs-board${drag ? ' dragging' : ''}`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onContextMenu={(e) => e.preventDefault()}
      >
        {squares}
        <svg className="cs-arrows" viewBox="0 0 8 8">
          <defs>
            <marker id="cs-head" markerWidth="3" markerHeight="3" refX="1.4" refY="1.5" orient="auto">
              <path d="M0,0 L3,1.5 L0,3 Z" fill="rgb(255 170 0 / 0.85)" />
            </marker>
          </defs>
          {arrows.map(([f, t], i) => {
            const a = center(f);
            const b = center(t);
            const len = Math.hypot(b.x - a.x, b.y - a.y);
            const ex = b.x - ((b.x - a.x) / len) * 0.35;
            const ey = b.y - ((b.y - a.y) / len) * 0.35;
            return <line key={i} x1={a.x} y1={a.y} x2={ex} y2={ey} stroke="rgb(255 170 0 / 0.8)" strokeWidth="0.17" markerEnd="url(#cs-head)" />;
          })}
        </svg>
        {overlay}
        {promo && (
          <div className={`cs-promo${promoTop ? '' : ' bottom'}`} style={{ left: `${promoFile * 12.5}%` }}>
            {(['Q', 'N', 'R', 'B'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
                  onMove(promo.from, promo.to, t);
                  setPromo(null);
                  setSel(null);
                }}
              >
                <img src={pieceUrl(`${me}${t}`)} alt={t} />
              </button>
            ))}
            <button type="button" className="x" onPointerDown={(e) => e.stopPropagation()} onClick={() => setPromo(null)}>
              ✕
            </button>
          </div>
        )}
      </div>
      {drag && (
        <img
          className="cs-drag"
          src={pieceUrl(pos.board[drag.sq])}
          alt=""
          style={{ left: drag.x, top: drag.y, width: (boardRef.current?.getBoundingClientRect().width ?? 400) / 8 }}
        />
      )}
    </div>
  );
}

function PlayerBar({ player, color, clock, active, captured, diff, low, away }: { player?: PlayerView; color: Color; clock: string | null; active: boolean; captured: string[]; diff: number; low: boolean; away: boolean }) {
  const enemy = color === 'w' ? 'b' : 'w';
  return (
    <div className={`cs-player${active ? ' active' : ''}`}>
      {player && <Avatar name={player.name} color={player.color} avatar={player.avatar} size="sm" />}
      <div className="cs-player-info">
        <strong>
          {player?.name ?? colorName(color)} {away && <small className="cs-away">weg</small>}
        </strong>
        <span className="cs-captured">
          {captured.map((t, i) => (
            <img key={i} src={pieceUrl(`${enemy}${t}`)} alt="" />
          ))}
          {diff > 0 && <b>+{diff}</b>}
        </span>
      </div>
      {clock !== null && <div className={`cs-clock${active ? ' on' : ''}${low ? ' low' : ''}${color === 'b' ? ' dark' : ''}`}>{clock}</div>}
    </div>
  );
}

function View({ view, send, room }: GameViewProps<CView>) {
  const offset = useMemo(() => room.serverNow - Date.now(), [room.serverNow]);
  const { left, firstLeft } = useClock(view, offset);
  const [flipped, setFlipped] = useState(false);
  const [ply, setPly] = useState<number | null>(null); // null = live
  const [premove, setPremove] = useState<Premove>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const orientation: Color = ((view.me ?? 'w') === 'w') !== flipped ? 'w' : 'b';
  const player = (id: string) => room.players.find((p) => p.id === id);
  const live = ply === null || ply === view.moves.length;
  const shownFen = live ? view.fen : ply === 0 ? START_FEN : view.moves[ply - 1].fen;
  const shownLast = live ? view.moves.at(-1) ?? null : ply && ply > 0 ? view.moves[ply - 1] : null;
  const pos = useMemo(() => parseFen(shownFen), [shownFen]);
  const mat = useMemo(() => material(pos.board), [pos]);
  const moveCount = useRef(view.moves.length);

  // Töne bei neuen Zügen und Premove ausführen
  useEffect(() => {
    if (view.moves.length > moveCount.current) {
      const m = view.moves.at(-1)!;
      const s = m.san;
      sfx(s.includes('#') ? 'mate' : s.includes('+') ? 'check' : s.startsWith('O-O') ? 'castle' : s.includes('=') ? 'promote' : s.includes('x') ? 'capture' : 'move', ID);
      setPly(null);
    }
    moveCount.current = view.moves.length;
    const now = parseFen(view.fen);
    if (premove && view.me && now.turn === view.me && !view.outcome) {
      const ok = legalMoves(now).find((m) => m.from === premove.from && m.to === premove.to);
      if (ok) send({ type: 'move', from: premove.from, to: premove.to, promo: 'Q' });
      setPremove(null);
    }
  }, [view.fen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (view.outcome) sfx('end', ID);
  }, [view.outcome]);

  // Pfeiltasten: durch die Partie blättern
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const cur = ply ?? view.moves.length;
      if (e.key === 'ArrowLeft') setPly(Math.max(0, cur - 1));
      else if (e.key === 'ArrowRight') setPly(cur + 1 >= view.moves.length ? null : cur + 1);
      else if (e.key === 'ArrowUp') setPly(0);
      else if (e.key === 'ArrowDown') setPly(null);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [ply, view.moves.length]);

  // Wenig Zeit: Warnton (einmal bei 10 s)
  const myLeft = view.me ? left(view.me) : Infinity;
  const warned = useRef(false);
  const lastTick = useRef(99);
  useEffect(() => {
    if (!view.me || !view.clockRunning || view.running !== view.me || view.outcome) return;
    if (myLeft < 10_000 && !warned.current) {
      warned.current = true;
      sfx('lowtime', ID);
    }
    // Unter 10 s tickt die Uhr hörbar
    const sec = Math.ceil(myLeft / 1000);
    if (sec < 10 && sec > 0 && sec !== lastTick.current) sfx('tick', ID, { pitch: sec <= 3 ? 5 : 0 });
    lastTick.current = sec;
  }, [myLeft, view.me, view.running, view.clockRunning, view.outcome]);
  useEffect(() => {
    if (view.moves.length === 0 && !view.outcome) sfx('start', ID);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [hideResult, setHideResult] = useState(false);

  const bottom: Color = orientation;
  const top: Color = orientation === 'w' ? 'b' : 'w';
  const idOf = (c: Color) => (c === 'w' ? view.white : view.black);
  const bar = (c: Color) => (
    <PlayerBar
      player={player(idOf(c))}
      color={c}
      clock={view.untimed ? null : fmtClock(left(c))}
      active={view.running === c}
      captured={c === 'w' ? mat.byWhite : mat.byBlack}
      diff={c === 'w' ? mat.diff : -mat.diff}
      low={view.clockRunning && view.running === c && left(c) < 20_000}
      away={view.absent.includes(idOf(c))}
    />
  );

  const rows: { n: number; w?: string; b?: string }[] = [];
  view.moves.forEach((m, i) => {
    if (i % 2 === 0) rows.push({ n: i / 2 + 1, w: m.san });
    else rows[rows.length - 1].b = m.san;
  });
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (live) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [view.moves.length, live]);

  const o = view.outcome;
  const offerFromThem = view.drawOffer && view.me && view.drawOffer !== view.me;

  return (
    <div className="cs">
      <div className="cs-main">
        <div className="cs-column">
          {bar(top)}
          <Board
            fen={shownFen}
            orientation={orientation}
            me={view.me}
            lastMove={shownLast}
            live={live && !o}
            premove={premove}
            setPremove={setPremove}
            onMove={(from, to, promo) => send({ type: 'move', from, to, promo })}
            overlay={
              o && !hideResult ? (
                <div className="cs-over" onClick={() => setHideResult(true)}>
                  <div className={`cs-over-card${o.winner && o.winner === view.me ? ' won' : o.winner && view.me ? ' lost' : ''}`}>
                    <span className="cs-over-icon">{o.winner ? (o.winner === view.me ? '🏆' : view.me ? '🏳️' : '♚') : '🤝'}</span>
                    <strong>{o.winner ? (view.me ? (o.winner === view.me ? 'Du gewinnst!' : 'Verloren') : `${colorName(o.winner)} gewinnt`) : 'Remis'}</strong>
                    <span>{RESULT_TEXT[o.result]}</span>
                    <small>Klick, um das Brett anzuschauen</small>
                  </div>
                  {o.winner && o.winner === view.me && <Confetti />}
                </div>
              ) : null
            }
          />
          {bar(bottom)}
        </div>

        <aside className="cs-side">
          {o ? (
            <div className="cs-result">
              <strong>{o.winner ? `${colorName(o.winner)} gewinnt` : 'Remis'}</strong>
              <span>{RESULT_TEXT[o.result]}</span>
            </div>
          ) : firstLeft !== null && view.me === view.running ? (
            <div className="cs-first">Dein erster Zug – noch {Math.max(0, Math.ceil(firstLeft / 1000))} s</div>
          ) : null}
          {offerFromThem && !o && (
            <div className="cs-offer">
              <span>{player(idOf(view.drawOffer!))?.name} bietet Remis an.</span>
              <div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => send({ type: 'draw-accept' })}>
                  Annehmen
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => send({ type: 'draw-decline' })}>
                  Ablehnen
                </button>
              </div>
            </div>
          )}
          <div className="cs-moves" ref={listRef}>
            {rows.length === 0 && <p className="meta">Weiss beginnt. {view.untimed ? '' : `Bedenkzeit ${view.control.replace('+', ' | ')}.`}</p>}
            {rows.map((r, i) => (
              <div key={r.n} className="cs-move-row">
                <span className="n">{r.n}.</span>
                <button type="button" className={(ply ?? view.moves.length) === i * 2 + 1 ? 'on' : ''} onClick={() => setPly(i * 2 + 1 === view.moves.length ? null : i * 2 + 1)}>
                  {r.w}
                </button>
                {r.b && (
                  <button type="button" className={(ply ?? view.moves.length) === i * 2 + 2 ? 'on' : ''} onClick={() => setPly(i * 2 + 2 === view.moves.length ? null : i * 2 + 2)}>
                    {r.b}
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="cs-nav">
            <button type="button" aria-label="Anfang" onClick={() => setPly(0)}>
              ⏮
            </button>
            <button type="button" aria-label="Zurück" onClick={() => setPly(Math.max(0, (ply ?? view.moves.length) - 1))}>
              ◀
            </button>
            <button type="button" aria-label="Vor" onClick={() => setPly((ply ?? view.moves.length) + 1 >= view.moves.length ? null : (ply ?? 0) + 1)}>
              ▶
            </button>
            <button type="button" aria-label="Ende" onClick={() => setPly(null)}>
              ⏭
            </button>
            <button type="button" aria-label="Brett drehen" title="Brett drehen" onClick={() => setFlipped((f) => !f)}>
              ⇅
            </button>
          </div>
          {view.me && !o && (
            <div className="cs-actions">
              <button type="button" className="btn btn-secondary btn-sm" disabled={view.drawOffer === view.me} onClick={() => send({ type: 'draw-offer' })}>
                {view.drawOffer === view.me ? 'Remis angeboten …' : '½ Remis anbieten'}
              </button>
              {confirmResign ? (
                <span className="cs-confirm">
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => send({ type: 'resign' })}>
                    Ja, aufgeben
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmResign(false)}>
                    Nein
                  </button>
                </span>
              ) : (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmResign(true)}>
                  ⚑ Aufgeben
                </button>
              )}
            </div>
          )}
          {premove && <p className="meta">Vorauszug: {sqName(premove.from)} → {sqName(premove.to)} (Klick aufs Brett = löschen)</p>}
          {!live && <p className="meta">Du schaust eine frühere Stellung an. ⏭ = zurück zur Partie.</p>}
        </aside>
      </div>
    </div>
  );
}

function Cover() {
  const pieces: [string, number, number][] = [
    ['bK', 4, 0],
    ['bQ', 3, 1],
    ['bN', 5, 2],
    ['wB', 2, 3],
    ['wN', 5, 3],
    ['wQ', 3, 4],
    ['wK', 6, 5],
  ];
  return (
    <div className="cs-cover" aria-hidden="true">
      <div className="cs-cover-board">
        {Array.from({ length: 48 }, (_, i) => (
          <i key={i} className={((i % 8) + Math.floor(i / 8)) % 2 ? 'd' : 'l'} />
        ))}
        {pieces.map(([p, x, y], i) => (
          <img key={i} className={`cs-cover-piece p${i}`} src={pieceUrl(p)} alt="" style={{ left: `${x * 12.5}%`, top: `${y * (100 / 6)}%` }} />
        ))}
      </div>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Ziehen per Klick oder Drag-and-drop. Punkte zeigen die möglichen Züge.',
    'Nicht am Zug? Zieh trotzdem – das wird ein Vorauszug (Premove) und läuft automatisch.',
    'Rechtsklick markiert Felder, Rechtsziehen malt Pfeile. Pfeiltasten blättern durch die Partie.',
    'Die Uhr startet nach dem ersten Zugpaar. Wer zuerst keine Zeit mehr hat, verliert.',
  ],
  music: {
    main: { bpm: 70, root: 48, scale: 'dorian', chords: [0, 3, 5, 4], lead: 'sine', pad: 'sine', bass: false, drums: 'none', density: 0.12, seed: 64, level: 0.25 },
  },
  sfx: {
    // Holzfigur aufs Brett: kurzer Klack mit etwas Körper
    move: (k) => {
      k.noise({ dur: 0.045, gain: 0.55, filter: k.rnd(1700, 2100), type: 'bandpass', q: 1.6 });
      k.tone({ hz: 210, to: 140, dur: 0.07, gain: 0.32 });
      k.tone({ wave: 'triangle', hz: 1150, dur: 0.025, gain: 0.06 });
    },
    // Schlagen: härter, heller, mit kleinem Nachklack
    capture: (k) => {
      k.noise({ dur: 0.05, gain: 0.75, filter: 2600, type: 'bandpass', q: 1.2 });
      k.tone({ hz: 260, to: 150, dur: 0.08, gain: 0.4 });
      k.noise({ at: 0.035, dur: 0.04, gain: 0.35, filter: 3400, type: 'bandpass', q: 2 });
      k.tone({ wave: 'triangle', hz: 1500, at: 0.035, dur: 0.03, gain: 0.08 });
    },
    castle: (k) => {
      for (const at of [0, 0.11]) {
        k.noise({ at, dur: 0.045, gain: 0.5, filter: 1900, type: 'bandpass', q: 1.6 });
        k.tone({ hz: 200, to: 135, at, dur: 0.07, gain: 0.3 });
      }
    },
    check: (k) => {
      k.noise({ dur: 0.045, gain: 0.5, filter: 1900, type: 'bandpass', q: 1.6 });
      k.tone({ hz: 210, to: 140, dur: 0.07, gain: 0.3 });
      k.tone({ wave: 'triangle', hz: 1046, at: 0.03, dur: 0.22, gain: 0.14 });
      k.tone({ hz: 1568, at: 0.06, dur: 0.3, gain: 0.08 });
    },
    promote: (k) => {
      k.noise({ dur: 0.045, gain: 0.5, filter: 1900, type: 'bandpass', q: 1.6 });
      [0, 4, 7, 12].forEach((n, i) => k.tone({ wave: 'triangle', hz: 659 * Math.pow(2, n / 12), at: 0.03 + i * 0.05, dur: 0.2, gain: 0.12 }));
    },
    mate: (k) => {
      k.noise({ dur: 0.06, gain: 0.7, filter: 2400, type: 'bandpass', q: 1.2 });
      k.tone({ hz: 260, to: 120, dur: 0.12, gain: 0.4 });
      [0, 4, 7, 12].forEach((n, i) => k.tone({ wave: 'triangle', hz: 392 * Math.pow(2, n / 12), at: 0.15 + i * 0.09, dur: 0.5, gain: 0.13 }));
    },
    end: (k) => {
      [12, 7, 3, 0].forEach((n, i) => k.tone({ wave: 'sine', hz: 440 * Math.pow(2, n / 12), at: i * 0.12, dur: 0.35, gain: 0.14 }));
    },
    start: (k) => {
      k.tone({ wave: 'triangle', hz: 523, dur: 0.18, gain: 0.12 });
      k.tone({ wave: 'triangle', hz: 784, at: 0.1, dur: 0.3, gain: 0.12 });
    },
    premove: (k) => k.tone({ hz: 1760, dur: 0.05, gain: 0.08 }),
    illegal: (k) => {
      k.tone({ wave: 'square', hz: 196, dur: 0.09, gain: 0.07, filter: 900 });
      k.tone({ wave: 'square', hz: 185, at: 0.09, dur: 0.12, gain: 0.07, filter: 900 });
    },
    lowtime: (k) => {
      k.tone({ wave: 'square', hz: 1760, dur: 0.07, gain: 0.08, filter: 3000 });
      k.tone({ wave: 'square', hz: 1760, at: 0.12, dur: 0.07, gain: 0.08, filter: 3000 });
    },
    tick: (k) => k.noise({ dur: 0.02, gain: 0.18, filter: 5000, type: 'bandpass', q: 4 }),
  },
};

export default module;
