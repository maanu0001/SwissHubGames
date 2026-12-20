import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import type { PlayerView } from '../../packages/shared/src/protocol.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import { type Color, type Outcome, PIECE_VALUE, START_FEN, inCheck, kingSquare, legalMoves, parseFen, sqName } from './engine.ts';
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
}: {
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
    if (drag) setDrag({ ...drag, x: e.clientX, y: e.clientY });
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
    if (sq >= 0 && sq !== drag.sq) {
      if (!tryMove(drag.sq, sq)) sfx('illegal', ID);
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
      checkSq === sq ? 'check' : '',
    ]
      .filter(Boolean)
      .join(' ');
    squares.push(
      <div key={sq} className={cls}>
        {col === 0 && <span className="cs-coord rank">{8 - r}</span>}
        {row === 7 && <span className="cs-coord file">{'abcdefgh'[f]}</span>}
        {pc && !(drag && drag.sq === sq) && <img className={`cs-piece${premove?.from === sq ? ' ghosted' : ''}`} src={pieceUrl(pc)} alt="" draggable={false} />}
        {pc && drag && drag.sq === sq && <img className="cs-piece ghost" src={pieceUrl(pc)} alt="" draggable={false} />}
        {targets.includes(sq) && <span className={pc ? 'cs-capture' : 'cs-dot'} />}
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
  useEffect(() => {
    if (view.me && view.clockRunning && view.running === view.me && myLeft < 10_000 && !warned.current) {
      warned.current = true;
      sfx('lowtime', ID);
    }
  }, [myLeft, view.me, view.running, view.clockRunning]);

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
    move: { wave: 'noise', notes: [0], dur: 0.06, gain: 0.35, filter: 1400 },
    capture: { wave: 'noise', notes: [0], dur: 0.1, gain: 0.5, filter: 2200 },
    check: { wave: 'triangle', notes: [12, 16], step: 0.05, dur: 0.12, gain: 0.25 },
    castle: { wave: 'noise', notes: [0, 0], step: 0.08, dur: 0.06, gain: 0.35, filter: 1400 },
    promote: { wave: 'triangle', notes: [7, 12, 19], step: 0.06, dur: 0.12, gain: 0.25 },
    mate: { wave: 'triangle', notes: [0, 4, 7, 12], step: 0.09, dur: 0.2, gain: 0.25 },
    end: { wave: 'sine', notes: [12, 7, 0], step: 0.12, dur: 0.25, gain: 0.22 },
    premove: { wave: 'sine', notes: [19], dur: 0.05, gain: 0.12 },
    illegal: { wave: 'square', notes: [-5], dur: 0.08, gain: 0.08, filter: 800 },
    lowtime: { wave: 'square', notes: [24, 24], step: 0.12, dur: 0.06, gain: 0.12, filter: 3000 },
  },
};

export default module;
