import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import './zack.css';

interface ZPlayer {
  id: string;
  name: string;
  color: string;
  avatar: string;
  score: number;
  best: number | null;
  tap: { ms: number | null; early: boolean } | null;
  points: number | null;
  absent: boolean;
}
interface ZView {
  phase: 'intro' | 'wait' | 'go' | 'result' | 'over';
  round: number;
  totalRounds: number;
  deadline: number | null;
  kind: 'green' | 'murmeli' | 'number' | null;
  target: number | null;
  sequence: number[] | null;
  waitStart: number;
  fake: boolean;
  myTap: { ms: number | null; early: boolean } | null;
  tapped: number;
  players: ZPlayer[];
}

const ID = 'zack';
const STEP_MS = 650;

function instruction(v: ZView) {
  if (v.kind === 'murmeli') return 'Tippe, sobald das Murmeli auftaucht – nicht beim Igel!';
  if (v.kind === 'number') return `Tippe, sobald die ${v.target} erscheint!`;
  return 'Tippe, sobald es GRÜN wird – nicht bei Gelb!';
}

/** Zahlenfolge im Takt, synchron zum Rundenstart. */
function useSequence(v: ZView, offset: number) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (v.phase !== 'wait' || !v.sequence) return;
    const tick = () => setI(Math.floor((Date.now() + offset - v.waitStart) / STEP_MS));
    tick();
    const id = setInterval(tick, 50);
    return () => clearInterval(id);
  }, [v.phase, v.sequence, v.waitStart, offset]);
  if (!v.sequence) return null;
  if (v.phase === 'go' || v.phase === 'result') return v.sequence[v.sequence.length - 1];
  return v.sequence[Math.min(Math.max(0, i), v.sequence.length - 2)] ?? null;
}

function View({ view, send, me, room }: GameViewProps<ZView>) {
  const isPlayer = view.players.some((p) => p.id === me.id);
  const goShown = useRef<number | null>(null);
  const [localMs, setLocalMs] = useState<number | null>(null);
  // Einmal pro Raumupdate messen, nicht bei jedem Rendern (sonst läuft die Uhr mit).
  const offset = useMemo(() => room.serverNow - Date.now(), [room.serverNow]);
  const num = useSequence(view, offset);

  // Zeitpunkt, an dem das Signal wirklich auf dem Bildschirm ist
  useLayoutEffect(() => {
    if (view.phase === 'go') {
      requestAnimationFrame(() => {
        goShown.current = performance.now();
      });
    } else goShown.current = null;
    if (view.phase === 'wait') setLocalMs(null);
  }, [view.phase, view.round]);

  const tap = () => {
    if (!isPlayer || view.myTap || (view.phase !== 'wait' && view.phase !== 'go')) return;
    if (view.phase === 'go' && goShown.current !== null) {
      const ms = Math.round(performance.now() - goShown.current);
      setLocalMs(ms);
      send({ type: 'tap', ms });
    } else send({ type: 'tap', ms: 0 });
    sfx('click');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        tap();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Töne
  const last = useRef(view.phase);
  useEffect(() => {
    if (last.current === view.phase) return;
    last.current = view.phase;
    if (view.phase === 'result' && isPlayer) {
      const mine = view.players.find((p) => p.id === me.id);
      if ((mine?.points ?? 0) >= 5) sfx('success', ID);
      else if ((mine?.points ?? 0) < 0) sfx('fail', ID);
      else if (mine?.points) sfx('coin', ID);
    }
    if (view.phase === 'over') sfx('fanfare');
  }, [view.phase, view.players, isPlayer, me.id]);

  const ranked = [...view.players].sort((a, b) => b.score - a.score);
  const results = [...view.players]
    .filter((p) => p.tap)
    .sort((a, b) => (a.tap!.early ? 1 : 0) - (b.tap!.early ? 1 : 0) || (a.tap!.ms ?? 9e9) - (b.tap!.ms ?? 9e9));
  const mine = view.players.find((p) => p.id === me.id);

  let padClass = 'idle';
  let label = '';
  let sub = '';
  if (view.phase === 'intro') {
    padClass = 'intro';
    label = 'Bereit?';
    sub = 'Tippen, Klicken oder Leertaste';
  } else if (view.phase === 'wait') {
    padClass = `wait kind-${view.kind}`;
    label = view.kind === 'number' ? String(num ?? '') : 'Warten …';
    sub = instruction(view);
    if (view.myTap?.early) {
      padClass = 'early';
      label = 'Zu früh!';
      sub = '−2 Punkte';
    }
  } else if (view.phase === 'go') {
    padClass = `go kind-${view.kind}${view.fake ? ' fake' : ''}`;
    label = view.kind === 'number' ? String(view.target) : view.fake ? (view.kind === 'green' ? 'ZACK?' : '') : view.kind === 'green' ? 'ZACK!' : '';
    sub = view.kind === 'murmeli' ? '' : view.fake ? '' : 'JETZT!';
    if (view.myTap) {
      padClass = view.myTap.early ? 'early' : 'done';
      label = localMs !== null ? `${localMs} ms` : 'Getippt';
      sub = view.fake ? 'Das war eine Finte …' : 'Warte auf die anderen';
    }
  } else if (view.phase === 'result') {
    const t = mine?.tap;
    padClass = `result ${mine && (mine.points ?? 0) < 0 ? 'bad' : (mine?.points ?? 0) >= 5 ? 'win' : ''}`;
    label = view.fake ? 'Finte!' : t?.ms ? `${t.ms} ms` : t?.early ? 'Zu früh' : isPlayer ? 'Verpasst' : 'Runde vorbei';
    sub = mine?.points ? `${mine.points > 0 ? '+' : ''}${mine.points} Punkte` : view.fake ? 'Wer getippt hat, verliert 2 Punkte.' : '';
  } else if (view.phase === 'over') {
    padClass = 'intro';
    label = 'Fertig!';
    sub = mine?.best ? `Deine Bestzeit: ${mine.best} ms` : '';
  }

  return (
    <div className="zk">
      <div className="zk-head">
        <span className="badge">
          Runde {Math.max(1, Math.min(view.round, view.totalRounds))}/{view.totalRounds}
        </span>
        <span className="muted">{view.phase === 'wait' || view.phase === 'go' ? instruction(view) : 'Grün · Murmeli · Zahl – und Finten'}</span>
      </div>

      <button type="button" className={`zk-pad ${padClass}`} onPointerDown={(e) => (e.preventDefault(), tap())} disabled={!isPlayer} aria-live="assertive">
        <span className="zk-rings" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        {(view.kind === 'murmeli' && (view.phase === 'wait' || view.phase === 'go') && !view.myTap) && (
          <span className={`zk-hole${view.phase === 'go' ? ' up' : ''}`} aria-hidden="true">
            <span className="zk-critter">{view.phase === 'go' ? (view.fake ? '🦔' : '🐿️') : ''}</span>
          </span>
        )}
        <span className="zk-label" key={label}>
          {label}
        </span>
        {sub && <span className="zk-sub">{sub}</span>}
      </button>

      {(view.phase === 'result' || view.phase === 'over') && results.length > 0 && (
        <ol className="zk-times">
          {results.map((p, i) => (
            <li key={p.id} style={{ animationDelay: `${i * 70}ms` }} className={p.id === me.id ? 'me' : ''}>
              <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
              <span className="n">{p.name}</span>
              <span className={`t${p.tap?.early || view.fake ? ' bad' : ''}`}>{p.tap?.early ? 'zu früh' : view.fake ? 'Finte' : `${p.tap?.ms} ms`}</span>
              {p.points ? <strong className={p.points < 0 ? 'neg' : ''}>{p.points > 0 ? `+${p.points}` : p.points}</strong> : <strong>0</strong>}
            </li>
          ))}
        </ol>
      )}

      <div className="zk-board">
        {ranked.map((p, i) => (
          <div key={p.id} className={`zk-chip${p.id === me.id ? ' me' : ''}${view.phase === 'go' || view.phase === 'wait' ? (p.tap ? ' tapped' : '') : ''}`}>
            <span className="rank">{i + 1}</span>
            <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
            <span className="n">{p.name}</span>
            <strong className="numeric">{p.score}</strong>
            {p.best && <small>{p.best} ms</small>}
          </div>
        ))}
      </div>
    </div>
  );
}

function Cover() {
  return (
    <div className="zk-cover" aria-hidden="true">
      <span className="zk-cover-ring" />
      <span className="zk-cover-ring r2" />
      <span className="zk-cover-word">ZACK!</span>
      <span className="zk-cover-ms">187 ms</span>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Warten, bis das Signal kommt: Grün, das Murmeli oder die angesagte Zahl.',
    'Dann so schnell wie möglich tippen (oder Leertaste). Der Schnellste holt 5 Punkte.',
    'Zu früh getippt oder auf eine Finte (Gelb, Igel) hereingefallen: −2 Punkte.',
    'Deine Bestzeit in Millisekunden wird mitgeschrieben – schaffst du unter 200?',
  ],
  music: {
    main: { bpm: 132, root: 57, scale: 'minorPentatonic', chords: [0, 0, 3, 4], lead: 'square', pad: 'sine', bass: true, drums: 'heartbeat', density: 0.08, seed: 41, level: 0.45 },
  },
  sfx: {
    coin: { wave: 'square', notes: [19, 24], step: 0.06, dur: 0.1, gain: 0.14, filter: 4000 },
  },
};

export default module;
