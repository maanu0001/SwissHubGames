import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar, Confetti } from '../ui-kit.tsx';
import { FLEET, ITEMS, ITEM_IDS, SIZE, type ItemId, type Ship, randomFleet, shipCells, validPartial } from './server.ts';
import './schiffli.css';

const ID = 'schiffli';
const COLS = 'ABCDEFGHIJ';
/** Flugzeit eines Geschosses bis zum Einschlag. */
const FALL_MS = 460;
/** Ein Torpedo braucht so lange pro Feld. */
const TORPEDO_MS = 70;

interface Shot {
  at: number;
  side: 0 | 1;
  cells: number[];
  kind: 'shot' | 'bomb' | 'torpedo';
  /** Zusätzliche Verzögerung je Feld (Torpedo läuft durch die Zeile). */
  delays: Map<number, number>;
}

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
function Hull({ ship, sunk, ghost, bad, onClick, drop, fresh, hidden, delay }: { ship: Ship; sunk?: boolean; ghost?: boolean; bad?: boolean; onClick?: () => void; drop?: boolean; fresh?: boolean; hidden?: boolean; delay?: number }) {
  return (
    <div
      className={`sf-hull${ship.v ? ' v' : ''}${sunk ? ' sunk' : ''}${ghost ? ' ghost' : ''}${bad ? ' bad' : ''}${onClick ? ' grab' : ''}${drop ? ' drop' : ''}${fresh ? ' fresh' : ''}${hidden ? ' hidden' : ''}`}
      style={{ gridColumn: `${ship.x + 1} / span ${ship.v ? 1 : ship.len}`, gridRow: `${ship.y + 1} / span ${ship.v ? ship.len : 1}`, ['--d' as string]: `${delay ?? 0}ms` }}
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
  shot,
  enemy,
}: {
  shot?: Shot | null;
  enemy?: boolean;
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
  // Felder, die seit dem letzten Bild neu aufgedeckt wurden (z. B. Wasser rund um ein versenktes Schiff)
  const prevShots = useRef(board?.shots);
  const changed = useMemo(() => {
    const before = prevShots.current;
    prevShots.current = board?.shots;
    const out = new Set<number>();
    if (before && board) board.shots.forEach((v, c) => v !== before[c] && out.add(c));
    return out;
  }, [board?.shots.join('')]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastImpact = shot ? FALL_MS + Math.max(0, ...shot.delays.values()) : 0;
  const delayOf = (c: number) => (shot ? (shot.delays.has(c) ? FALL_MS + shot.delays.get(c)! : lastImpact + 250 + (c % 4) * 60) : 0);
  const shaking = shot && shot.cells.some((c) => board?.shots[c] === 2 || board?.shots[c] === 3);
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
      <div
        className={`sf-sea${shaking ? ' shake' : ''}`}
        key={shaking ? `s${shot!.at}` : 'sea'}
        style={{ ['--d' as string]: `${shot ? FALL_MS + Math.max(0, ...shot.delays.values()) : 0}ms` }}
        onPointerLeave={() => onHover?.(null)}
      >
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
              style={{ gridColumn: x + 1, gridRow: y + 1, ['--d' as string]: lastSet.has(c) ? `${delayOf(c)}ms` : undefined }}
              disabled={!onCell}
              aria-label={`${COLS[x]}${y + 1}`}
              onPointerEnter={() => onHover?.(c)}
              onClick={() => onCell?.(x, y)}
            />
          );
        })}
        {showShips &&
          ships.map((sh, i) => {
            const cells = shipCells(sh);
            const sunk = cells.every((c) => board?.shots[c] === 2);
            const freshCells = shot ? cells.filter((c) => shot.cells.includes(c)) : [];
            return <Hull key={`s${sh.x}-${sh.y}-${sh.v}`} ship={sh} sunk={sunk} fresh={sunk && freshCells.length > 0} hidden={enemy && sunk && freshCells.length > 0} delay={freshCells.length ? Math.max(...freshCells.map(delayOf)) : 0} />;
          })}
        {board?.mines.map((m) => (
          <span key={`m${m}`} className={`sf-mine${board.shots[m] === 3 ? ' boom' : ''}`} style={{ gridColumn: (m % SIZE) + 1, gridRow: Math.floor(m / SIZE) + 1 }} />
        ))}
        {board?.scans.map((s, i) => (
          <span key={`r${i}`} className="sf-scan" style={{ gridColumn: `${Math.max(1, s.x)} / span ${Math.min(3, s.x + 2, SIZE - s.x + 1)}`, gridRow: `${Math.max(1, s.y)} / span ${Math.min(3, s.y + 2, SIZE - s.y + 1)}` }}>
            <b>{s.n}</b>
          </span>
        ))}
        {/* Schuss-Markierungen über den Schiffen; Treffer brennen, bis das Schiff sinkt */}
        {board?.shots.map((v, c) =>
          v === 2 || v === 1 ? (
            <span
              key={`h${c}`}
              className={`sf-mark ${v === 2 ? 'x' : 'o'}${(lastSet.has(c) || changed.has(c)) && shot ? ' fresh' : ''}${v === 2 && !sunkCells.has(c) ? ' burning' : ''}`}
              style={{ gridColumn: (c % SIZE) + 1, gridRow: Math.floor(c / SIZE) + 1, ['--d' as string]: `${delayOf(c)}ms` }}
            >
              {v === 2 && !sunkCells.has(c) && <i className="sf-fire" />}
            </span>
          ) : null,
        )}
        {/* Geschoss und Einschlag */}
        {shot?.cells.map((c) => {
          const v = board?.shots[c] ?? 0;
          const kind = v === 2 ? (sunkCells.has(c) ? 'boom big' : 'boom') : v === 3 ? 'boom mine' : 'splash';
          const pos = { gridColumn: (c % SIZE) + 1, gridRow: Math.floor(c / SIZE) + 1 };
          const d = shot.delays.get(c) ?? 0;
          return (
            <span key={`fx${shot.at}-${c}`} className="sf-fx" style={{ ...pos, ['--d' as string]: `${d}ms`, ['--fall' as string]: `${FALL_MS}ms` }}>
              {shot.kind !== 'torpedo' && <i className="sf-shell" />}
              <i className={`sf-impact ${kind}`}>
                <b />
                <b />
                <b />
                <b />
                <b />
                <b />
              </i>
            </span>
          );
        })}
        {shot?.kind === 'torpedo' && shot.cells.length > 0 && (
          <span
            key={`tp${shot.at}`}
            className="sf-torpedo"
            style={{
              gridRow: Math.floor(shot.cells[0] / SIZE) + 1,
              gridColumn: `1 / span ${(shot.cells[shot.cells.length - 1] % SIZE) + 1}`,
              ['--t' as string]: `${FALL_MS + (shot.delays.get(shot.cells[shot.cells.length - 1]) ?? 0)}ms`,
            }}
          >
            <i />
          </span>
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
    sfx('place', ID);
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
            <Hull key={`${sh.x}-${sh.y}-${sh.v}-${sh.len}`} ship={sh} drop onClick={mine.ready ? undefined : () => lift(k)} />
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
  const offset = useMemo(() => room.serverNow - Date.now(), [room.serverNow]);

  // Neuer Schuss: Geschoss fliegen lassen, erst dann einschlagen
  const [shot, setShot] = useState<Shot | null>(null);
  const seenShot = useRef(view.last?.at ?? 0);
  useEffect(() => {
    const L = view.last;
    if (!L || L.at === seenShot.current) return;
    seenShot.current = L.at;
    // Alte Schüsse (z. B. nach Neuladen) nicht nochmals abspielen
    if (Date.now() + offset - L.at > 2500) return;
    const fresh = view.log.filter((l) => l.id > lastLog.current);
    const usedTorpedo = fresh.some((l) => l.tone === 'item' && l.text.includes('Torpedo'));
    const usedBomb = fresh.some((l) => l.tone === 'item' && l.text.includes('Bombe'));
    const kind: Shot['kind'] = usedTorpedo ? 'torpedo' : usedBomb ? 'bomb' : 'shot';
    const delays = new Map<number, number>();
    L.cells.forEach((c) => delays.set(c, kind === 'torpedo' ? (c % SIZE) * TORPEDO_MS : 0));
    setShot({ at: L.at, side: L.side, cells: L.cells, kind, delays });
    // Ton: Abschuss, dann Einschlag je Feld
    const board = view.boards[L.side];
    sfx(kind === 'torpedo' ? 'torpedo' : 'launch', ID);
    const sunkNow = fresh.some((l) => l.tone === 'sunk');
    let boomed = false;
    for (const c of L.cells) {
      const v = board.shots[c];
      const delay = (FALL_MS + (delays.get(c) ?? 0)) / 1000;
      if (v === 3) sfx('mine', ID, { delay });
      else if (v === 2 && !boomed) {
        boomed = true;
        sfx(sunkNow ? 'sunk' : 'hit', ID, { delay });
      } else if (v === 1) sfx('splash', ID, { delay, pitch: kind === 'shot' ? 0 : (c % 5) - 2 });
    }
  }, [view.last?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  // Töne für Items ohne Schuss (Radar, Doppelschuss)
  useEffect(() => {
    const fresh = view.log.filter((l) => l.id > lastLog.current);
    if (lastLog.current && fresh.length && fresh.every((l) => l.tone === 'item')) {
      sfx(fresh.some((l) => l.text.includes('scannt')) ? 'radar' : 'charge', ID);
    }
    if (view.log.length) lastLog.current = view.log[view.log.length - 1].id;
  }, [view.log]);
  useEffect(() => {
    if (myTurn) sfx('turn', ID);
  }, [myTurn, view.turn]);
  useEffect(() => {
    if (view.phase === 'over' && me >= 0) sfx(view.winner === view.boards[me as 0 | 1].id ? 'win' : 'lose', ID, { delay: 1.1 });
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
      {view.phase === 'over' && me >= 0 && view.winner === view.boards[me as 0 | 1].id && <Confetti />}
      <div className={`sf-status${myTurn ? ' mine' : ''}`} key={`${view.turn}-${view.phase}`}>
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
            shot={shot?.side === enemyIdx ? shot : null}
            enemy
          />
        </section>
        <section className="sf-side own">
          <header>
            {playerOf(own.id) && <Avatar name={nameOf(own.id)} color={playerOf(own.id)!.color} avatar={playerOf(own.id)!.avatar} size="sm" />}
            <strong>{me >= 0 ? 'Deine Flotte' : nameOf(own.id)}</strong>
            <Fleet afloat={own.afloat} />
          </header>
          <Grid board={own} showShips ships={own.ships} label="Deine Flotte" last={lastOn(ownIdx)} shot={shot?.side === ownIdx ? shot : null} />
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
    // Pfeifen eines fallenden Geschosses
    launch: (k) => {
      k.noise({ dur: 0.08, gain: 0.25, filter: 900, sweep: 300 });
      k.tone({ hz: 2100, to: 700, at: 0.02, dur: 0.44, gain: 0.05, hold: true });
    },
    torpedo: (k) => {
      k.noise({ dur: 0.7, gain: 0.22, filter: 600, sweep: 1400, type: 'bandpass', q: 1.5, attack: 0.05, hold: true });
      k.tone({ wave: 'sawtooth', hz: 70, to: 90, dur: 0.7, gain: 0.05, filter: 300, hold: true });
    },
    splash: (k) => {
      k.noise({ dur: 0.45, gain: 0.4, filter: 2200, sweep: 400 });
      k.noise({ at: 0.02, dur: 0.3, gain: 0.15, filter: 5000, type: 'highpass' });
      for (let i = 0; i < 4; i++) k.tone({ hz: k.rnd(500, 1100), to: k.rnd(1200, 1800), at: 0.12 + i * k.rnd(0.04, 0.08), dur: 0.05, gain: 0.05 });
    },
    // Explosion: Knall, tiefer Wumms, Knistern
    hit: (k) => {
      k.noise({ dur: 0.7, gain: 0.7, filter: 1800, sweep: 120 });
      k.tone({ hz: 110, to: 38, dur: 0.5, gain: 0.6 });
      for (let i = 0; i < 6; i++) k.noise({ at: 0.1 + i * k.rnd(0.04, 0.09), dur: 0.03, gain: 0.12, filter: k.rnd(2500, 5000), type: 'bandpass', q: 3 });
    },
    sunk: (k) => {
      k.noise({ dur: 1.1, gain: 0.8, filter: 2200, sweep: 90 });
      k.tone({ hz: 90, to: 30, dur: 0.9, gain: 0.7 });
      // Ächzender Stahl und Blubbern
      k.tone({ wave: 'sawtooth', hz: 140, to: 55, at: 0.35, dur: 1.2, gain: 0.08, filter: 500, hold: true });
      for (let i = 0; i < 7; i++) k.tone({ hz: k.rnd(200, 500), to: k.rnd(600, 900), at: 0.8 + i * k.rnd(0.06, 0.12), dur: 0.06, gain: 0.07 });
    },
    mine: (k) => {
      k.noise({ dur: 1.2, gain: 0.85, filter: 1200, sweep: 60 });
      k.tone({ hz: 70, to: 25, dur: 1, gain: 0.7 });
      [0, 0.18, 0.36].forEach((at) => k.tone({ wave: 'square', hz: 880, at: 0.5 + at, dur: 0.1, gain: 0.06, filter: 2500 }));
    },
    radar: (k) => {
      [0, 0.32, 0.64].forEach((at, i) => k.tone({ hz: 1480, at, dur: 0.5, gain: 0.14 / (i + 1) }));
    },
    charge: (k) => {
      k.tone({ wave: 'sawtooth', hz: 200, to: 1200, dur: 0.4, gain: 0.07, filter: 2000, hold: true });
      k.tone({ wave: 'triangle', hz: 1318, at: 0.38, dur: 0.2, gain: 0.12 });
    },
    // Sonar-Ping, wenn du dran bist
    turn: (k) => {
      k.tone({ hz: 1175, dur: 0.6, gain: 0.12 });
      k.tone({ hz: 1175, at: 0.28, dur: 0.5, gain: 0.04 });
    },
    place: (k) => {
      k.noise({ dur: 0.25, gain: 0.3, filter: 1400, sweep: 300 });
      k.tone({ hz: 160, to: 90, dur: 0.15, gain: 0.3 });
    },
    win: (k) => {
      [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach((n, i) => k.tone({ wave: i % 2 ? 'triangle' : 'square', hz: 392 * Math.pow(2, n / 12), at: i * 0.1, dur: 0.22, gain: 0.1, filter: 3000 }));
    },
    lose: (k) => {
      [7, 3, 0, -5].forEach((n, i) => k.tone({ wave: 'triangle', hz: 330 * Math.pow(2, n / 12), at: i * 0.18, dur: 0.4, gain: 0.13 }));
    },
  },
};

export default module;
