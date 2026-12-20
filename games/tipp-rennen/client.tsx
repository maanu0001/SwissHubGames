import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import './tipp-rennen.css';

interface TrPlayer {
  id: string;
  name: string;
  color: string;
  avatar: string;
  score: number;
  finished: number | null;
  wpm: number | null;
  best: number | null;
  points: number | null;
  absent: boolean;
}
interface TrView {
  phase: 'countdown' | 'race' | 'result' | 'over';
  round: number;
  totalRounds: number;
  deadline: number | null;
  raceStart: number;
  text: string | null;
  length: number;
  progress: Record<string, number>;
  players: TrPlayer[];
}

const ID = 'tipp-rennen';

function useProgress(view: TrView, frames: GameViewProps['frames']) {
  const [p, setP] = useState(view.progress);
  useEffect(() => setP(view.progress), [view.progress]);
  useEffect(
    () =>
      frames.subscribe((f: { round: number; progress: Record<string, number> }) => {
        if (f?.round === view.round) setP(f.progress);
      }),
    [frames, view.round],
  );
  return p;
}

function Countdown({ deadline, offset }: { deadline: number | null; offset: number }) {
  const [n, setN] = useState(3);
  useEffect(() => {
    if (!deadline) return;
    const id = setInterval(() => setN(Math.max(0, Math.ceil((deadline - (Date.now() + offset)) / 1000))), 100);
    return () => clearInterval(id);
  }, [deadline, offset]);
  useEffect(() => {
    if (n > 0 && n <= 3) sfx('tick');
  }, [n]);
  return (
    <div className="tr-count" key={n}>
      {n > 0 ? n : 'Los!'}
    </div>
  );
}

function View({ view, input, frames, me, room }: GameViewProps<TrView>) {
  const progress = useProgress(view, frames);
  const isPlayer = view.players.some((p) => p.id === me.id);
  const text = view.text ?? '';
  const [typed, setTyped] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const sent = useRef(0);
  // Einmal pro Raumupdate messen, nicht bei jedem Rendern (sonst läuft die Uhr mit).
  const offset = useMemo(() => room.serverNow - Date.now(), [room.serverNow]);
  const mine = view.players.find((p) => p.id === me.id);
  const done = mine?.finished !== null && mine?.finished !== undefined;

  useEffect(() => {
    setTyped('');
    sent.current = 0;
  }, [view.round]);
  useEffect(() => {
    if (view.phase === 'race' && !done) field.current?.focus();
    if (view.phase === 'race') sfx('start');
  }, [view.phase, done]);

  let correct = 0;
  while (correct < typed.length && typed[correct] === text[correct]) correct++;
  const error = typed.length > correct;

  // Fortschritt höchstens zehnmal pro Sekunde senden
  useEffect(() => {
    if (view.phase !== 'race' || correct <= sent.current) return;
    const t = setTimeout(
      () => {
        sent.current = correct;
        input({ t: 'p', n: correct });
      },
      correct === text.length ? 0 : 90,
    );
    return () => clearTimeout(t);
  }, [correct, view.phase, input, text.length]);

  useEffect(() => {
    if (error) sfx('buzz', ID);
  }, [error]);
  useEffect(() => {
    if (done) sfx('success');
  }, [done]);

  const elapsed = view.phase === 'race' ? Math.max(1, Date.now() + offset - view.raceStart) : 1;
  const liveWpm = view.phase === 'race' && correct > 0 && !done ? Math.round(correct / 5 / (elapsed / 60000)) : null;
  const order = [...view.players].sort((a, b) => b.score - a.score);
  const finishers = [...view.players].filter((p) => p.finished !== null).sort((a, b) => a.finished! - b.finished!);

  return (
    <div className="tr">
      <div className="tr-head">
        <span className="badge">
          Rennen {view.round}/{view.totalRounds}
        </span>
        {liveWpm !== null && (
          <span className="tr-wpm">
            <strong className="numeric">{liveWpm}</strong> WPM
          </span>
        )}
        {done && mine?.wpm && (
          <span className="tr-wpm done">
            Im Ziel · <strong className="numeric">{mine.wpm}</strong> WPM
          </span>
        )}
      </div>

      <div className={`tr-road${view.phase === 'race' ? ' moving' : ''}`}>
        {view.players.map((p) => {
          const pct = view.length ? Math.min(1, (progress[p.id] ?? 0) / view.length) : 0;
          const place = finishers.findIndex((f) => f.id === p.id);
          return (
            <div key={p.id} className={`tr-lane${p.id === me.id ? ' me' : ''}${p.absent ? ' away' : ''}`}>
              <span className="tr-lane-name">{p.name}</span>
              <span className="tr-car" style={{ left: `calc(${pct * 100}% * 0.9)`, ['--pc' as string]: p.color }}>
                <span className="tr-trail" />
                <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
                {place >= 0 && <span className="tr-place">{place + 1}.</span>}
              </span>
            </div>
          );
        })}
        <span className="tr-finish" aria-hidden="true" />
      </div>

      {view.phase === 'countdown' && <Countdown deadline={view.deadline} offset={offset} />}

      {(view.phase === 'race' || view.phase === 'result') && text && (
        <div className={`tr-text${error ? ' err' : ''}`} onClick={() => field.current?.focus()}>
          <span className="ok">{text.slice(0, correct)}</span>
          {error && <span className="bad">{text.slice(correct, typed.length) || ' '}</span>}
          <span className="caret" />
          <span className="rest">{text.slice(error ? typed.length : correct)}</span>
        </div>
      )}

      {view.phase === 'race' && isPlayer && !done && (
        <input
          ref={field}
          className={`input tr-input${error ? ' err' : ''}`}
          value={typed}
          onChange={(e) => setTyped(e.target.value.slice(0, text.length + 3))}
          onPaste={(e) => e.preventDefault()}
          onDrop={(e) => e.preventDefault()}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="Hier tippen …"
          aria-label="Text abtippen"
        />
      )}

      {(view.phase === 'result' || view.phase === 'over') && (
        <ol className="tr-results">
          {order.map((p, i) => (
            <li key={p.id} style={{ animationDelay: `${i * 70}ms` }} className={p.id === me.id ? 'me' : ''}>
              <span className="rank">{i + 1}</span>
              <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
              <span className="n">{p.name}</span>
              <span className="w">{p.wpm ? `${p.wpm} WPM` : '–'}</span>
              {p.points !== null && <span className="gain">+{p.points}</span>}
              <strong className="numeric">{p.score}</strong>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Cover() {
  return (
    <div className="tr-cover" aria-hidden="true">
      <div className="tr-cover-road">
        <i />
        <i />
        <i />
      </div>
      {/* Emoji-Autos schauen nach links – gespiegelt fahren sie mit der Strasse nach rechts. */}
      <span className="tr-cover-car c1">
        <span className="flip">🏎️</span>
      </span>
      <span className="tr-cover-car c2">
        <span className="flip">🚗</span>
      </span>
      <span className="tr-cover-keys">
        {['Q', 'W', 'E', 'R', 'T', 'Z'].map((k) => (
          <b key={k}>{k}</b>
        ))}
      </span>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Nach dem Countdown erscheint ein Satz – alle tippen ihn gleichzeitig ab.',
    'Jeder richtige Buchstabe bringt dein Auto nach vorn. Ein Fehler wird rot und blockiert, bis du ihn löschst.',
    'Platz 1 holt 100 Punkte, wer nicht ins Ziel kommt, bekommt Punkte nach Strecke.',
    'Gemessen werden Wörter pro Minute (WPM) – deine Bestleistung bleibt stehen.',
  ],
  music: {
    main: { bpm: 140, root: 52, scale: 'dorian', chords: [0, 3, 4, 3], lead: 'square', pad: 'sawtooth', bass: true, drums: 'drive', density: 0.3, seed: 77, level: 0.5 },
  },
  sfx: {
    buzz: { wave: 'square', notes: [-14], dur: 0.08, gain: 0.08, filter: 800 },
  },
};

export default module;
