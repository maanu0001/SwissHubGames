import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import { FLEET, ITEMS, ITEM_IDS, SIZE, type ItemId, type Ship, randomFleet, shipCells, validPartial } from './server.ts';
import './schiffli.css';

const ID = 'schiffli';
const COLS = 'ABCDEFGHIJ';

interface Board {
  id: string;
  ready: boolean;
  energy: number;
  hits: number;
  shots: number[];
  scans: { x: number; y: number; n: number }[];
  ships: Ship[];
  sunk: number;
  mines: number[];
  afloat: number[];
}
interface SView {
  phase: 'place' | 'battle' | 'over';
  mode: 'classic' | 'special';
  deadline: number | null;
  me: -1 | 0 | 1;
  turn: 0 | 1;
  shotsLeft: number;
  winner: string | null;
  boards: [Board, Board];
  log: { id: number; by: string; text: string; tone: string }[];
  last: { side: 0 | 1; cells: number[]; at: number } | null;
  absent: string[];
  fleet: number[];
}

/** Ein Schiff als Rumpf über den Zellen. */
function Hull({ ship, sunk, ghost, bad, onClick }: { ship: Ship; sunk?: boolean; ghost?: boolean; bad?: boolean; onClick?: () => void }) {
  return (
    <div
      className={`sf-hull${ship.v ? ' v' : ''}${sunk ? ' sunk' : ''}${ghost ? ' ghost' : ''}${bad ? ' bad' : ''}${onClick ? ' grab' : ''}`}
      style={{ gridColumn: `${ship.x + 1} / span ${ship.v ? 1 : ship.len}`, gridRow: `${ship.y + 1} / span ${ship.v ? ship.len : 1}` }}
      onClick={onClick}
    >
      {Array.from({ length: ship.len }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

function Grid({
  board,
  showShips,
  ships,
  onCell,
  onHover,
  aim,
  last,
  active,
  label,
  children,
}: {
  board: Board | null;
  showShips: boolean;
  ships: Ship[];
  onCell?: (x: number, y: number) => void;
  onHover?: (c: number | null) => void;
  aim?: number[];
  last?: number[];
  active?: boolean;
  label: string;
  children?: React.ReactNode;
}) {
  const sunkCells = useMemo(() => new Set(board ? board.ships.filter((sh) => shipCells(sh).every((c) => board.shots[c] === 2)).flatMap(shipCells) : []), [board]);
  const aimSet = new Set(aim ?? []);
  const lastSet = new Set(last ?? []);
  return (
    <div className={`sf-board${active ? ' active' : ''}`} aria-label={label}>
      <div className="sf-cols">
        {COLS.split('').map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className="sf-rows">
        {Array.from({ length: SIZE }, (_, i) => (
          <span key={i}>{i + 1}</span>
        ))}
      </div>
      <div className="sf-sea" onPointerLeave={() => onHover?.(null)}>
        {Array.from({ length: SIZE * SIZE }, (_, c) => {
          const v = board?.shots[c] ?? 0;
          const x = c % SIZE;
          const y = Math.floor(c / SIZE);
          const cls = ['sf-cell', v === 1 ? 'miss' : v === 2 ? (sunkCells.has(c) ? 'hit sunk' : 'hit') : v === 3 ? 'mine' : '', aimSet.has(c) ? 'aim' : '', lastSet.has(c) ? 'last' : '', onCell && v === 0 ? 'open' : '']
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={c}
              type="button"
              className={cls}
              style={{ gridColumn: x + 1, gridRow: y + 1 }}
              disabled={!onCell}
              aria-label={`${COLS[x]}${y + 1}`}
              onPointerEnter={() => onHover?.(c)}
              onClick={() => onCell?.(x, y)}
            />
          );
        })}
        {showShips && ships.map((sh, i) => <Hull key={`s${i}`} ship={sh} sunk={shipCells(sh).every((c) => board?.shots[c] === 2)} />)}
        {board?.mines.map((m) => (
          <span key={`m${m}`} className={`sf-mine${board.shots[m] === 3 ? ' boom' : ''}`} style={{ gridColumn: (m % SIZE) + 1, gridRow: Math.floor(m / SIZE) + 1 }} />
        ))}
        {board?.scans.map((s, i) => (
          <span key={`r${i}`} className="sf-scan" style={{ gridColumn: `${Math.max(1, s.x)} / span ${Math.min(3, s.x + 2, SIZE - s.x + 1)}`, gridRow: `${Math.max(1, s.y)} / span ${Math.min(3, s.y + 2, SIZE - s.y + 1)}` }}>
            <b>{s.n}</b>
          </span>
        ))}
        {/* Schuss-Markierungen über den Schiffen */}
        {board?.shots.map((v, c) =>
          v === 2 || v === 1 ? <span key={`h${c}`} className={`sf-mark ${v === 2 ? 'x' : 'o'}${lastSet.has(c) ? ' fresh' : ''}`} style={{ gridColumn: (c % SIZE) + 1, gridRow: Math.floor(c / SIZE) + 1 }} /> : null,
        )}
        {children}
      </div>
    </div>
  );
}

/** Aufstellen: Schiffe wählen, drehen, setzen, wieder aufnehmen. */
function Placement({ view, send }: { view: SView; send: (a: unknown) => void }) {
  const mine = view.boards[view.me as 0 | 1];
  const [ships, setShips] = useState<Ship[]>([]);
  const [pick, setPick] = useState<number | null>(0);
  const [vertical, setVertical] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  // Welche Längen fehlen noch (als Index in FLEET)?
  const placedIdx = useRef<number[]>([]);
  const remaining = FLEET.map((len, i) => ({ len, i })).filter(({ i }) => !placedIdx.current.includes(i));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'r' || e.key === 'R') setVertical((v) => !v);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const preview: Ship | null = pick !== null && hover !== null ? { x: hover % SIZE, y: Math.floor(hover / SIZE), len: FLEET[pick], v: vertical } : null;
  const previewOk = preview ? validPartial([...ships, preview]) : false;

  const place = (x: number, y: number) => {
    if (pick === null) return;
    const s: Ship = { x, y, len: FLEET[pick], v: vertical };
    if (!validPartial([...ships, s])) {
      sfx('wrong', ID);
      return;
    }
    sfx('thud', ID);
    placedIdx.current = [...placedIdx.current, pick];
    setShips([...ships, s]);
    const next = FLEET.map((_, i) => i).find((i) => !placedIdx.current.includes(i));
    setPick(next ?? null);
  };
  const lift = (k: number) => {
    if (mine.ready) return;
    const sh = ships[k];
    placedIdx.current = placedIdx.current.filter((_, i) => i !== k);
    setShips(ships.filter((_, i) => i !== k));
    setVertical(sh.v);
    setPick(FLEET.findIndex((len, i) => len === sh.len && !placedIdx.current.includes(i)));
  };
  const shuffle = () => {
    const f = randomFleet(Math.random);
    // Reihenfolge an FLEET angleichen
    placedIdx.current = FLEET.map((_, i) => i);
    setShips(f);
    setPick(null);
    sfx('whoosh', ID);
  };
  const reset = () => {
    placedIdx.current = [];
    setShips([]);
    setPick(0);
  };
  const done = ships.length === FLEET.length;

  return (
    <div className="sf-place">
      <div className="sf-place-board">
        <Grid board={null} showShips={false} ships={[]} label="Deine Flotte aufstellen" onCell={mine.ready ? undefined : place} onHover={setHover}>
          {ships.map((sh, k) => (
            <Hull key={k} ship={sh} onClick={mine.ready ? undefined : () => lift(k)} />
          ))}
          {preview && !mine.ready && <Hull ship={preview} ghost bad={!previewOk} />}
        </Grid>
      </div>
      <div className="sf-place-side">
        <h2 className="heading-md">{mine.ready ? 'Bereit – warte auf den Gegner …' : 'Stell deine Flotte auf'}</h2>
        <p className="muted">
          {mine.ready ? 'Du kannst noch ändern, bis beide bereit sind.' : 'Schiff wählen, aufs Feld klicken. R oder Knopf dreht. Schiffe dürfen sich nicht berühren – auch nicht schräg.'}
        </p>
        {!mine.ready && (
          <>
            <div className="sf-dock">
              {remaining.map(({ len, i }) => (
                <button key={i} type="button" className={`sf-dock-ship${pick === i ? ' on' : ''}`} onClick={() => setPick(i)} aria-label={`${len}er Schiff`}>
                  {Array.from({ length: len }, (_, k) => (
                    <i key={k} />
                  ))}
                </button>
              ))}
              {remaining.length === 0 && <p className="meta">Alle Schiffe stehen.</p>}
            </div>
            <div className="sf-place-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVertical((v) => !v)}>
                ⟳ Drehen ({vertical ? 'senkrecht' : 'waagrecht'})
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={shuffle}>
                🎲 Zufällig
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
                Neu
              </button>
            </div>
          </>
        )}
        {mine.ready ? (
          <button type="button" className="btn btn-secondary" onClick={() => send({ type: 'unready' })}>
            Doch noch ändern
          </button>
        ) : (
          <button type="button" className="btn btn-primary btn-lg" disabled={!done} onClick={() => send({ type: 'place', ships })}>
            Bereit!
          </button>
        )}
        {view.mode === 'special' && <p className="meta">Spezial-Modus: Im Wasser werden bei beiden zwei Minen versteckt.</p>}
      </div>
    </div>
  );
}

function Fleet({ afloat }: { afloat: number[] }) {
  const left = [...afloat];
  return (
    <div className="sf-fleet">
      {FLEET.map((len, i) => {
        const k = left.indexOf(len);
        const alive = k >= 0;
        if (alive) left.splice(k, 1);
        return (
          <span key={i} className={`sf-mini${alive ? '' : ' dead'}`}>
            {Array.from({ length: len }, (_, j) => (
              <i key={j} />
            ))}
          </span>
        );
      })}
    </div>
  );
}

function itemCells(item: ItemId | null, c: number | null, board: Board): number[] {
  if (c === null) return [];
  const x = c % SIZE;
  const y = Math.floor(c / SIZE);
  if (!item) return [c];
  if (item === 'radar') {
    const out: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && y + dy >= 0 && x + dx < SIZE && y + dy < SIZE) out.push((y + dy) * SIZE + x + dx);
    return out;
  }
  if (item === 'bomb') return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < SIZE && y + dy < SIZE).map(([dx, dy]) => (y + dy) * SIZE + x + dx);
  if (item === 'torpedo') {
    const out: number[] = [];
    for (let tx = 0; tx < SIZE; tx++) if (board.shots[y * SIZE + tx] === 0) out.push(y * SIZE + tx);
    return out;
  }
  return [c];
}

function View({ view, send, room }: GameViewProps<SView>) {
  const me = view.me;
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.name ?? '?';
  const playerOf = (id: string) => room.players.find((p) => p.id === id);
  const [item, setItem] = useState<ItemId | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const myTurn = view.phase === 'battle' && me >= 0 && view.turn === me;
  const lastLog = useRef(0);

  // Töne für neue Ereignisse
  useEffect(() => {
    const fresh = view.log.filter((l) => l.id > lastLog.current);
    if (lastLog.current && fresh.length) {
      const tone = fresh.some((l) => l.tone === 'sunk') ? 'sunk' : fresh.some((l) => l.tone === 'mine') ? 'mine' : fresh.some((l) => l.tone === 'hit') ? 'hit' : fresh.some((l) => l.tone === 'item') ? 'radar' : 'splash';
      sfx(tone, ID);
    }
    if (view.log.length) lastLog.current = view.log[view.log.length - 1].id;
  }, [view.log]);
  useEffect(() => {
    if (myTurn) sfx('turn', ID);
  }, [myTurn, view.turn]);
  useEffect(() => {
    if (view.phase === 'over' && me >= 0) sfx(view.winner === view.boards[me as 0 | 1].id ? 'fanfare' : 'fail', ID);
  }, [view.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (view.phase === 'place') {
    if (me < 0)
      return (
        <div className="sf">
          <p className="muted">Die beiden stellen gerade ihre Flotten auf …</p>
        </div>
      );
    return (
      <div className="sf">
        <Placement view={view} send={send} />
      </div>
    );
  }

  const enemyIdx = (me >= 0 ? 1 - me : 1) as 0 | 1;
  const ownIdx = (me >= 0 ? me : 0) as 0 | 1;
  const enemy = view.boards[enemyIdx];
  const own = view.boards[ownIdx];
  const lastOn = (k: 0 | 1) => (view.last && view.last.side === k ? view.last.cells : []);
  const energy = me >= 0 ? view.boards[me as 0 | 1].energy : 0;

  const fire = (x: number, y: number) => {
    if (!myTurn) return;
    if (item) {
      send({ type: 'item', item, x, y });
      if (item !== 'double') setItem(null);
    } else {
      if (enemy.shots[y * SIZE + x] !== 0) return;
      send({ type: 'shoot', x, y });
    }
  };
  const winnerName = view.winner ? nameOf(view.winner) : null;

  return (
    <div className="sf">
      <div className={`sf-status${myTurn ? ' mine' : ''}`}>
        {view.phase === 'over' ? (
          <strong>{view.winner && me >= 0 && view.winner === view.boards[me as 0 | 1].id ? '🏆 Gewonnen! Die ganze Flotte liegt am Grund.' : `${winnerName} gewinnt!`}</strong>
        ) : myTurn ? (
          <strong>Du bist dran{view.shotsLeft > 1 ? ` – noch ${view.shotsLeft} Schüsse` : ''}! Wähle ein Feld beim Gegner.</strong>
        ) : (
          <span>{nameOf(view.boards[view.turn].id)} zielt …</span>
        )}
      </div>

      <div className="sf-arena">
        <section className="sf-side enemy">
          <header>
            {playerOf(enemy.id) && <Avatar name={nameOf(enemy.id)} color={playerOf(enemy.id)!.color} avatar={playerOf(enemy.id)!.avatar} size="sm" />}
            <strong>{me >= 0 ? `Gegner: ${nameOf(enemy.id)}` : nameOf(enemy.id)}</strong>
            <Fleet afloat={enemy.afloat} />
          </header>
          <Grid
            board={enemy}
            showShips
            ships={enemy.ships}
            label="Gegnerisches Feld"
            active={myTurn}
            onCell={myTurn ? fire : undefined}
            onHover={setHover}
            aim={myTurn ? itemCells(item, hover, enemy) : []}
            last={lastOn(enemyIdx)}
          />
        </section>
        <section className="sf-side own">
          <header>
            {playerOf(own.id) && <Avatar name={nameOf(own.id)} color={playerOf(own.id)!.color} avatar={playerOf(own.id)!.avatar} size="sm" />}
            <strong>{me >= 0 ? 'Deine Flotte' : nameOf(own.id)}</strong>
            <Fleet afloat={own.afloat} />
          </header>
          <Grid board={own} showShips ships={own.ships} label="Deine Flotte" last={lastOn(ownIdx)} />
        </section>
      </div>

      {view.mode === 'special' && me >= 0 && view.phase === 'battle' && (
        <div className="sf-items">
          <div className="sf-energy" title="Energie: +1 pro Zug, +1 pro Treffer, +2 fürs Versenken">
            <span className="meta">Energie</span>
            <div className="sf-energy-bar">
              {Array.from({ length: 10 }, (_, i) => (
                <i key={i} className={i < energy ? 'on' : ''} />
              ))}
            </div>
            <strong className="numeric">{energy}</strong>
          </div>
          {ITEM_IDS.map((id) => {
            const it = ITEMS[id];
            const can = myTurn && energy >= it.cost && !(id === 'double' && view.shotsLeft > 1);
            return (
              <button
                key={id}
                type="button"
                className={`sf-item${item === id ? ' on' : ''}`}
                disabled={!can}
                title={it.text}
                onClick={() => {
                  if (id === 'double') {
                    send({ type: 'item', item: 'double', x: 0, y: 0 });
                    return;
                  }
                  setItem(item === id ? null : id);
                }}
              >
                <span className="sf-item-icon">{id === 'radar' ? '📡' : id === 'double' ? '✌️' : id === 'torpedo' ? '🚀' : '💣'}</span>
                <span>
                  <b>{it.name}</b>
                  <small>{it.cost} ⚡</small>
                </span>
              </button>
            );
          })}
          {item && <p className="meta sf-item-hint">{ITEMS[item].text} Klick aufs gegnerische Feld. (Nochmals auf das Item = abbrechen)</p>}
        </div>
      )}

      <ol className="sf-log">
        {[...view.log].reverse().map((l) => (
          <li key={l.id} className={l.tone}>
            {l.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Cover() {
  return (
    <div className="sf-cover" aria-hidden="true">
      <svg viewBox="0 0 300 170" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="sfc-sea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0c4a6e" />
            <stop offset="1" stopColor="#051c2c" />
          </linearGradient>
        </defs>
        <rect width="300" height="170" fill="url(#sfc-sea)" />
        {Array.from({ length: 11 }, (_, i) => (
          <path key={`v${i}`} d={`M${20 + i * 26} 0 V170`} stroke="#38bdf8" strokeOpacity="0.12" />
        ))}
        {Array.from({ length: 7 }, (_, i) => (
          <path key={`h${i}`} d={`M0 ${10 + i * 26} H300`} stroke="#38bdf8" strokeOpacity="0.12" />
        ))}
        <g className="sf-cover-ship">
          <path d="M70 112 H200 L186 132 H86 Z" fill="#94a3b8" stroke="#0f172a" strokeWidth="3" />
          <rect x="104" y="96" width="44" height="16" rx="3" fill="#cbd5e1" stroke="#0f172a" strokeWidth="3" />
          <rect x="152" y="100" width="22" height="12" rx="2" fill="#cbd5e1" stroke="#0f172a" strokeWidth="3" />
          <path d="M124 96 V80" stroke="#0f172a" strokeWidth="4" />
        </g>
        <g transform="translate(176 104)">
          <g className="sf-cover-boom">
            <circle r="22" fill="#f97316" opacity="0.85" />
            <circle r="12" fill="#fde047" />
          </g>
        </g>
        <g fill="#e0f2fe" opacity="0.9">
          <circle cx="46" cy="50" r="5" />
          <circle cx="254" cy="62" r="5" />
          <circle cx="232" cy="138" r="5" />
        </g>
        <path className="sf-cover-shot" d="M240 20 Q210 50 182 98" stroke="#fde047" strokeWidth="3" fill="none" strokeDasharray="6 6" />
      </svg>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Stell deine fünf Schiffe auf (5, 4, 3, 3, 2). Sie dürfen sich nicht berühren.',
    'Abwechselnd aufs gegnerische Feld schiessen. Treffer = nochmals schiessen.',
    'Ein versenktes Schiff wird aufgedeckt, das Wasser rundherum auch.',
    'Spezial-Modus: Energie sammeln (+1 pro Zug und Treffer) für Radar, Doppelschuss, Torpedo und Bombe. Vorsicht vor Minen – sie schiessen zurück!',
  ],
  music: {
    main: { bpm: 100, root: 45, scale: 'dorian', chords: [0, 5, 3, 4], lead: 'triangle', pad: 'sine', bass: true, drums: 'soft', density: 0.25, seed: 21, level: 0.4 },
  },
  sfx: {
    splash: { wave: 'noise', notes: [0], dur: 0.3, gain: 0.18, filter: 900, slide: 0.4 },
    hit: { wave: 'sawtooth', notes: [-12, -17], step: 0.05, dur: 0.3, gain: 0.22, filter: 700 },
    sunk: { wave: 'sawtooth', notes: [-12, -15, -19, -24], step: 0.1, dur: 0.35, gain: 0.22, filter: 800 },
    mine: { wave: 'noise', notes: [0], dur: 0.6, gain: 0.3, filter: 500, slide: 0.2 },
    radar: { wave: 'sine', notes: [24, 24, 24], step: 0.15, dur: 0.08, gain: 0.15 },
    turn: { wave: 'triangle', notes: [12, 19], step: 0.07, dur: 0.12, gain: 0.14 },
  },
};

export default module;
