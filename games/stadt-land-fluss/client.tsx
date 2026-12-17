import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { Avatar as PlayerAvatar } from '../ui-kit.tsx';
import { sfx } from '../sound.ts';
import './slf.css';

interface SlfPlayer {
  id: string;
  name: string;
  color: string;
  avatar?: string;
  score: number;
  ready: boolean;
  absent: boolean;
  filled: number;
}
interface BoardCell {
  playerId: string;
  answer: string;
  formal: boolean;
  rejectVotes: number;
  rejectedByMe: boolean;
  rejected: boolean;
  points: number | null;
}
interface SlfView {
  phase: 'countdown' | 'writing' | 'stopping' | 'review' | 'roundEnd' | 'over';
  round: number;
  totalRounds: number;
  letter: string | null;
  deadline: number | null;
  categories: string[];
  stoppedBy: string | null;
  isPlayer: boolean;
  players: SlfPlayer[];
  myAnswers: string[] | null;
  board: BoardCell[][] | null;
  rounds: { letter: string; points: Record<string, number> }[];
}

const LETTERS = 'ABDEFGHIKLMNOPRSTUVWZ';

function startsRight(answer: string, letter: string | null) {
  if (!letter) return false;
  const first = answer.trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').charAt(0);
  return answer.trim().length >= 2 && first === letter;
}

function Avatar({ p }: { p: { name: string; color: string; avatar?: string } }) {
  return <PlayerAvatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />;
}

/** Buchstaben-Roulette während des Countdowns. */
function LetterSpinner() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((x) => x + 1), 70);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="slf-tile slf-tile-xl spinning" aria-label="Buchstabe wird gezogen">
      {LETTERS[i % LETTERS.length]}
    </div>
  );
}

function Writing({ view, send }: GameViewProps<SlfView>) {
  const [answers, setAnswers] = useState<string[]>(() => view.myAnswers ?? view.categories.map(() => ''));
  const timers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const roundRef = useRef(view.round);

  // Neue Runde → Felder leeren.
  useEffect(() => {
    if (roundRef.current !== view.round) {
      roundRef.current = view.round;
      setAnswers(view.myAnswers ?? view.categories.map(() => ''));
    }
  }, [view.round, view.myAnswers, view.categories]);

  const update = (index: number, value: string) => {
    setAnswers((prev) => prev.map((a, i) => (i === index ? value : a)));
    clearTimeout(timers.current[index]);
    timers.current[index] = setTimeout(() => send({ type: 'answer', index, value }), 280);
  };
  const flush = () => {
    for (const [index, t] of Object.entries(timers.current)) {
      clearTimeout(t);
      send({ type: 'answer', index: Number(index), value: answers[Number(index)] });
    }
    timers.current = {};
  };

  const complete = answers.every((a) => a.trim().length > 0);
  const stopping = view.phase === 'stopping';
  const stopper = view.players.find((p) => p.id === view.stoppedBy);

  return (
    <div className="slf-writing">
      {stopping && (
        <div className="slf-stop-banner" role="alert">
          <strong>Stopp!</strong> {stopper?.name ?? 'Jemand'} ist fertig – schreib noch schnell zu Ende.
        </div>
      )}
      <form
        className="slf-fields"
        onSubmit={(e) => {
          e.preventDefault();
          flush();
          if (complete && !stopping) send({ type: 'stop' });
        }}
      >
        {view.categories.map((category, index) => {
          const value = answers[index] ?? '';
          const ok = startsRight(value, view.letter);
          const wrong = value.trim().length > 0 && !ok;
          return (
            <label key={category + index} className={`slf-field${ok ? ' ok' : ''}${wrong ? ' wrong' : ''}`}>
              <span className="slf-field-label">{category}</span>
              <input
                className="slf-input"
                value={value}
                maxLength={40}
                autoComplete="off"
                autoCapitalize="words"
                spellCheck={false}
                placeholder={`${view.letter ?? ''}…`}
                onChange={(e) => update(index, e.target.value)}
                onBlur={flush}
                autoFocus={index === 0}
                enterKeyHint={index === view.categories.length - 1 ? 'done' : 'next'}
              />
              <span className="slf-field-state" aria-hidden="true">
                {ok ? '✓' : wrong ? `${view.letter}?` : ''}
              </span>
            </label>
          );
        })}
        {view.isPlayer && (
          <div className="slf-stop-row">
            <p className="muted">{complete ? 'Alles ausgefüllt. Ruf Stopp, bevor es jemand anderes tut!' : 'Fülle alle Kategorien aus, dann kannst du «Stopp» rufen.'}</p>
            <button type="submit" className="btn btn-primary btn-lg slf-stop-btn" disabled={!complete || stopping}>
              Stopp!
            </button>
          </div>
        )}
      </form>
      <div className="slf-progress" aria-label="Fortschritt der anderen">
        {view.players.map((p) => (
          <div key={p.id} className="slf-progress-item" title={`${p.name}: ${p.filled} von ${view.categories.length}`}>
            <Avatar p={p} />
            <div className="slf-progress-bar">
              <i style={{ width: `${(p.filled / view.categories.length) * 100}%`, background: p.color }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Review({ view, send, me }: GameViewProps<SlfView>) {
  const players = view.players;
  const scoring = view.phase !== 'review';
  const readyCount = players.filter((p) => p.ready).length;
  const iAmReady = players.find((p) => p.id === me.id)?.ready;

  return (
    <div className="slf-review">
      <p className="muted slf-review-hint">
        {scoring
          ? 'So wurde gezählt: 20 Punkte für die einzige gültige Antwort, 10 für eine eigene, 5 für eine geteilte.'
          : 'Tippe auf 👎 bei Antworten, die du nicht gelten lassen willst. Lehnt mehr als die Hälfte ab, gibt es keine Punkte.'}
      </p>
      <div className="slf-columns">
        {view.categories.map((category, index) => (
          <section key={category + index} className="slf-col">
            <h3 className="slf-col-title">{category}</h3>
            <ul>
              {view.board![index].map((cell) => {
                const p = players.find((x) => x.id === cell.playerId)!;
                const mine = cell.playerId === me.id;
                const empty = cell.answer.trim().length === 0;
                const invalid = !cell.formal || cell.rejected;
                return (
                  <li key={cell.playerId} className={`slf-answer${invalid ? ' invalid' : ''}${empty ? ' empty' : ''}`}>
                    <Avatar p={p} />
                    <span className="slf-answer-text">{empty ? '—' : cell.answer}</span>
                    {scoring ? (
                      <span className={`slf-points${cell.points ? '' : ' zero'}`}>{cell.points ?? 0}</span>
                    ) : (
                      !mine &&
                      !empty &&
                      view.isPlayer && (
                        <button
                          type="button"
                          className={`slf-veto${cell.rejectedByMe ? ' on' : ''}`}
                          aria-pressed={cell.rejectedByMe}
                          aria-label={`${cell.answer} ablehnen`}
                          onClick={() => send({ type: 'reject', index, target: cell.playerId })}
                        >
                          👎{cell.rejectVotes > 0 && <span>{cell.rejectVotes}</span>}
                        </button>
                      )
                    )}
                    {!scoring && (mine || !view.isPlayer) && cell.rejectVotes > 0 && <span className="slf-votes">👎 {cell.rejectVotes}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {view.phase === 'roundEnd' && <RoundSummary view={view} />}

      {view.phase !== 'over' && view.isPlayer && (
        <div className="slf-ready">
          <span className="muted">
            {readyCount} von {players.filter((p) => !p.absent).length} bereit
          </span>
          <button type="button" className="btn btn-secondary" disabled={iAmReady} onClick={() => send({ type: 'ready' })}>
            {iAmReady ? 'Warte auf die anderen' : view.phase === 'review' ? 'Fertig geprüft' : 'Nächste Runde'}
          </button>
        </div>
      )}
    </div>
  );
}

function RoundSummary({ view }: { view: SlfView }) {
  const last = view.rounds[view.rounds.length - 1];
  const ranked = useMemo(() => [...view.players].sort((a, b) => b.score - a.score), [view.players]);
  const max = Math.max(1, ...ranked.map((p) => p.score));
  if (!last) return null;
  return (
    <div className="slf-summary fade-in">
      <h3 className="heading-md">Zwischenstand nach Runde {view.round}</h3>
      <ol>
        {ranked.map((p) => (
          <li key={p.id}>
            <Avatar p={p} />
            <span className="slf-sum-name">{p.name}</span>
            <span className="slf-sum-delta">+{last.points[p.id] ?? 0}</span>
            <span className="slf-sum-total">{p.score}</span>
            <span className="slf-sum-bar">
              <i style={{ width: `${(p.score / max) * 100}%`, background: p.color }} />
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function FinalTable({ view }: { view: SlfView }) {
  const ranked = [...view.players].sort((a, b) => b.score - a.score);
  return (
    <div className="slf-final">
      <table className="result-table">
        <thead>
          <tr>
            <th>Spieler</th>
            {view.rounds.map((r, i) => (
              <th key={i} className="num">
                {r.letter}
              </th>
            ))}
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {ranked.map((p) => (
            <tr key={p.id}>
              <td>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Avatar p={p} /> {p.name}
                </span>
              </td>
              {view.rounds.map((r, i) => (
                <td key={i} className="num subtle">
                  {r.points[p.id] ?? 0}
                </td>
              ))}
              <td className="num">
                <strong>{p.score}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function View(props: GameViewProps<SlfView>) {
  const { view } = props;
  const lastPhase = useRef(view.phase);
  useEffect(() => {
    if (lastPhase.current === view.phase) return;
    lastPhase.current = view.phase;
    if (view.phase === 'writing') sfx('reveal');
    if (view.phase === 'stopping') sfx('buzz');
    if (view.phase === 'review') sfx('whoosh');
  }, [view.phase]);
  const phaseLabel: Record<SlfView['phase'], string> = {
    countdown: 'Der Buchstabe wird gezogen',
    writing: 'Schreiben',
    stopping: 'Stopp gerufen',
    review: 'Antworten prüfen',
    roundEnd: 'Rundenende',
    over: 'Schlussstand',
  };

  return (
    <div className="slf">
      <header className="slf-head">
        {view.phase === 'countdown' ? <LetterSpinner /> : <div className="slf-tile slf-tile-xl land">{view.letter}</div>}
        <div>
          <p className="g-kicker">
            Runde {view.round} von {view.totalRounds}
          </p>
          <h2 className="slf-phase">{phaseLabel[view.phase]}</h2>
        </div>
      </header>
      {view.phase === 'countdown' && <p className="muted slf-countdown-hint">Gleich geht es los. Finger bereit?</p>}
      {(view.phase === 'writing' || view.phase === 'stopping') && <Writing {...props} />}
      {(view.phase === 'review' || view.phase === 'roundEnd') && <Review {...props} />}
      {view.phase === 'over' && <FinalTable view={view} />}
    </div>
  );
}

function Cover() {
  const tiles = ['B', 'E', 'R', 'N', 'S', 'L', 'F', 'Z', 'G'];
  return (
    <div className="slf-cover" aria-hidden="true">
      <div className="slf-cover-grid">
        {tiles.map((t, i) => (
          <span key={i} className={i === 4 ? 'hot' : ''}>
            {t}
          </span>
        ))}
      </div>
      <div className="slf-cover-cats">
        <span>Stadt</span>
        <span>Land</span>
        <span>Fluss</span>
      </div>
    </div>
  );
}

const module: GameClientModule = {
  music: {
    main: { bpm: 100, root: 57, scale: 'major', chords: [0, 4, 5, 3], lead: 'triangle', pad: 'sine', bass: true, drums: 'groove', density: 0.25, seed: 11, level: 0.55 },
  },
  id: 'stadt-land-fluss',
  View,
  Cover,
  howTo: [
    'Ein zufälliger Buchstabe wird gezogen.',
    'Alle füllen gleichzeitig jede Kategorie mit diesem Buchstaben aus.',
    'Wer fertig ist, ruft «Stopp». Danach bleiben noch 3 Sekunden.',
    'Gemeinsam prüft ihr die Antworten: 20, 10 oder 5 Punkte.',
  ],
};

export default module;
