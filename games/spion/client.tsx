import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar, CountUp } from '../ui-kit.tsx';
import './spion.css';

interface SpPlayer {
  id: string;
  name: string;
  color: string;
  avatar: string;
  score: number;
  gained: number | null;
  absent: boolean;
  voted: boolean;
  ready: boolean;
}
interface SpView {
  phase: 'reveal' | 'clue' | 'vote' | 'guess' | 'result' | 'over';
  deadline: number | null;
  round: number;
  rounds: number;
  clueRounds: number;
  category: string | null;
  me: { role: 'spy' | 'agent'; word: string | null; ready: boolean; vote: string | null } | null;
  turn: string | null;
  order: string[];
  clues: { playerId: string; text: string; lap: number }[];
  players: SpPlayer[];
  votesIn: number;
  voteCounts: Record<string, number> | null;
  votes: Record<string, string> | null;
  accused: string | null;
  spy: string | null;
  word: string | null;
  caught: boolean | null;
  guess: string | null;
  guessedRight: boolean | null;
  options: string[] | null;
}

const ID = 'spion';

/** Die geheime Karte: zum Aufdecken antippen, damit niemand mitliest. */
function SecretCard({ view, open, onToggle }: { view: SpView; open: boolean; onToggle: () => void }) {
  const spy = view.me?.role === 'spy';
  return (
    <button type="button" className={`sp-card${open ? ' open' : ''}${spy ? ' spy' : ''}`} onClick={onToggle} aria-label={open ? 'Karte verdecken' : 'Karte aufdecken'}>
      <span className="sp-card-inner">
        <span className="sp-card-face sp-card-back">
          <span className="sp-eye" aria-hidden="true">
            <svg viewBox="0 0 64 40" width="64" height="40">
              <path d="M2 20C12 6 22 2 32 2s20 4 30 18C52 34 42 38 32 38S12 34 2 20z" fill="none" stroke="currentColor" strokeWidth="3" />
              <circle cx="32" cy="20" r="9" fill="currentColor" />
            </svg>
          </span>
          <strong>Geheime Karte</strong>
          <span className="muted">Antippen zum Aufdecken</span>
        </span>
        <span className="sp-card-face sp-card-front">
          {spy ? (
            <>
              <span className="meta-brand">Psst …</span>
              <strong className="sp-word">Du bist der Spion</strong>
              <span className="muted">{view.category ? `Kategorie: ${view.category}` : 'Du kennst nicht einmal die Kategorie.'}</span>
              <span className="sp-hint">Hör gut zu und bluffe mit.</span>
            </>
          ) : (
            <>
              <span className="meta">{view.category}</span>
              <strong className="sp-word">{view.me?.word}</strong>
              <span className="sp-hint">Gib Hinweise, ohne das Wort zu verraten.</span>
            </>
          )}
        </span>
      </span>
    </button>
  );
}

function ClueForm({ send, isSpy }: { send: (a: unknown) => void; isSpy: boolean }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    sfx('turn', ID);
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    send({ type: 'clue', text });
    setText('');
  };
  return (
    <form className="sp-clue-form" onSubmit={submit}>
      <label className="label" htmlFor="sp-clue">
        Du bist dran – dein Hinweis
      </label>
      <div className="sp-clue-row">
        <input
          id="sp-clue"
          ref={ref}
          className="input"
          maxLength={28}
          autoComplete="off"
          placeholder={isSpy ? 'Bluffe – etwas, das passen könnte' : 'Ein Wort oder kurzer Begriff'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={!text.trim()}>
          Senden
        </button>
      </div>
    </form>
  );
}

function View({ view, send, me }: GameViewProps<SpView>) {
  const [open, setOpen] = useState(false);
  const isPlayer = Boolean(view.me);
  const byId = new Map(view.players.map((p) => [p.id, p]));
  const turnPlayer = view.turn ? byId.get(view.turn) : null;
  const myTurn = view.turn === me.id;
  const ranked = [...view.players].sort((a, b) => b.score - a.score);

  // Neue Runde: Karte zu, Ton
  const lastRound = useRef(view.round);
  useEffect(() => {
    if (view.round !== lastRound.current) {
      lastRound.current = view.round;
      setOpen(false);
    }
  }, [view.round]);
  const lastPhase = useRef(view.phase);
  useEffect(() => {
    if (view.phase === lastPhase.current) return;
    lastPhase.current = view.phase;
    if (view.phase === 'vote') sfx('reveal', ID);
    if (view.phase === 'result') {
      const spyWon = !view.caught || view.guessedRight;
      const iAmSpy = view.me?.role === 'spy';
      sfx(spyWon === iAmSpy ? 'success' : 'fail', ID);
    }
  }, [view.phase, view.caught, view.guessedRight, view.me]);

  const cluesByPlayer = (id: string) => view.clues.filter((c) => c.playerId === id);

  const header = (
    <div className="sp-head">
      <span className="badge">
        Runde {view.round} von {view.rounds}
      </span>
      {view.phase !== 'result' && view.phase !== 'over' && view.category && <span className="badge badge-tech">{view.category}</span>}
    </div>
  );

  // --------------------------------------------------------------- Aufdecken
  if (view.phase === 'reveal') {
    const ready = view.players.filter((p) => p.ready).length;
    return (
      <div className="sp">
        {header}
        <div className="sp-reveal">
          <div>
            <h2 className="sp-title">Schau dir deine Karte an</h2>
            <p className="muted">Alle sehen das gleiche Wort – nur eine Person nicht. Halte dein Handy so, dass niemand mitliest.</p>
          </div>
          {isPlayer ? <SecretCard view={view} open={open} onToggle={() => setOpen((v) => !v)} /> : <p className="muted">Du schaust zu – das Wort bleibt geheim.</p>}
          {isPlayer && (
            <button type="button" className="btn btn-secondary btn-block" disabled={view.me!.ready} onClick={() => send({ type: 'ready' })}>
              {view.me!.ready ? `Bereit · ${ready}/${view.players.length}` : 'Gesehen, bereit'}
            </button>
          )}
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------- Rateversuch des Spions
  if (view.phase === 'guess') {
    const spy = view.spy ? byId.get(view.spy) : null;
    return (
      <div className="sp">
        {header}
        <div className="sp-caught">
          {spy && <Avatar name={spy.name} color={spy.color} avatar={spy.avatar} size="xl" />}
          <h2 className="sp-title">{view.spy === me.id ? 'Erwischt! Letzte Chance.' : `${spy?.name ?? 'Der Spion'} ist erwischt!`}</h2>
          <p className="muted">{view.spy === me.id ? 'Welches Wort kannten alle anderen? Triffst du es, bekommst du trotzdem Punkte.' : 'Jetzt darf der Spion noch das Wort erraten …'}</p>
          {view.options && (
            <div className="sp-options">
              {view.options.map((w) => (
                <button key={w} type="button" className="btn btn-secondary" onClick={() => send({ type: 'guess', word: w })}>
                  {w}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------- Auflösung
  if (view.phase === 'result' || view.phase === 'over') {
    const spy = view.spy ? byId.get(view.spy) : null;
    const spyWon = !view.caught || view.guessedRight;
    return (
      <div className="sp">
        {header}
        <div className={`sp-result${spyWon ? ' spy-won' : ' agents-won'}`}>
          <p className="meta-brand">{spyWon ? 'Der Spion gewinnt die Runde' : 'Die Agenten gewinnen die Runde'}</p>
          <div className="sp-result-row">
            {spy && <Avatar name={spy.name} color={spy.color} avatar={spy.avatar} size="xl" />}
            <div>
              <h2 className="sp-title">{spy?.name} war der Spion</h2>
              <p className="muted">
                Das Wort war <strong className="sp-reveal-word">{view.word}</strong>
                {view.caught && view.guess && (view.guessedRight ? ' – und der Spion hat es erraten!' : ` – der Spion tippte auf «${view.guess}».`)}
                {!view.caught && (view.accused ? ` – ihr habt ${byId.get(view.accused)?.name} verdächtigt.` : ' – ihr wart euch nicht einig.')}
              </p>
            </div>
          </div>
        </div>
        <div className="sp-scores">
          {ranked.map((p, i) => (
            <div key={p.id} className={`sp-score${p.id === me.id ? ' me' : ''}`} style={{ animationDelay: `${i * 60}ms` }}>
              <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
              <span className="n">{p.name}</span>
              {view.voteCounts?.[p.id] ? <span className="badge">{view.voteCounts[p.id]} {view.voteCounts[p.id] === 1 ? "Stimme" : "Stimmen"}</span> : null}
              {p.gained ? <span className="sp-gain">+{p.gained}</span> : null}
              <CountUp className="numeric sp-total" value={p.score} />
            </div>
          ))}
        </div>
        {view.phase === 'result' && <p className="muted">{view.round < view.rounds ? 'Gleich kommt die nächste Runde mit neuem Wort und neuem Spion.' : 'Das war die letzte Runde.'}</p>}
      </div>
    );
  }

  // --------------------------------------------------------------- Hinweise und Abstimmung
  const voting = view.phase === 'vote';
  const others = view.order.map((id) => byId.get(id)!).filter(Boolean);
  return (
    <div className="sp">
      {header}
      <div className="sp-layout">
        <aside className="sp-side">
          {isPlayer && <SecretCard view={view} open={open} onToggle={() => setOpen((v) => !v)} />}
          <div className="sp-rules muted">
            {voting ? 'Diskutiert und stimmt ab: Wer kennt das Wort nicht? Ihr könnt die Stimme bis zum Schluss ändern.' : 'Reihum ein Hinweis pro Person. Nicht zu genau – sonst errät der Spion das Wort.'}
          </div>
        </aside>
        <div className="sp-main">
          {view.phase === 'clue' && (
            <div className="sp-turn">
              {myTurn ? (
                <ClueForm key={view.clues.length} send={send} isSpy={view.me?.role === 'spy'} />
              ) : (
                <p>
                  {turnPlayer && <Avatar name={turnPlayer.name} color={turnPlayer.color} avatar={turnPlayer.avatar} size="sm" />} <strong>{turnPlayer?.name}</strong> überlegt sich einen Hinweis …
                </p>
              )}
            </div>
          )}
          {voting && (
            <p className="sp-turn">
              <strong>Wer ist der Spion?</strong> <span className="muted">{view.votesIn} von {view.players.filter((p) => !p.absent).length} haben abgestimmt</span>
            </p>
          )}
          <ul className="sp-players">
            {others.map((p) => {
              const clues = cluesByPlayer(p.id);
              const active = view.turn === p.id;
              const mine = p.id === me.id;
              const chosen = view.me?.vote === p.id;
              return (
                <li key={p.id} className={`sp-player${active ? ' active' : ''}${chosen ? ' chosen' : ''}${p.absent ? ' away' : ''}`}>
                  <Avatar name={p.name} color={p.color} avatar={p.avatar} />
                  <div className="sp-player-body">
                    <span className="n">
                      {p.name}
                      {mine && <span className="muted"> (du)</span>}
                      {voting && p.voted && <span className="sp-voted" title="hat abgestimmt">✓</span>}
                    </span>
                    <span className="sp-clues">
                      {clues.length ? clues.map((c, i) => <span key={i} className={`sp-clue${c.text === '…' ? ' empty' : ''}`}>{c.text}</span>) : <span className="muted">{active ? 'ist dran' : '–'}</span>}
                    </span>
                  </div>
                  {voting && isPlayer && !mine && (
                    <button type="button" className={`btn btn-sm ${chosen ? 'btn-primary' : 'btn-secondary'}`} onClick={() => send({ type: 'vote', target: p.id })}>
                      {chosen ? 'Verdächtigt' : 'Verdächtigen'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

function Cover() {
  return (
    <div className="sp-cover" aria-hidden="true">
      <svg viewBox="0 0 300 170" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="spc-bg" cx="50%" cy="40%" r="80%">
            <stop offset="0" stopColor="#2a1650" />
            <stop offset="1" stopColor="#0b0714" />
          </radialGradient>
        </defs>
        <rect width="300" height="170" fill="url(#spc-bg)" />
        {[40, 95, 205, 260].map((x, i) => (
          <g key={x} transform={`translate(${x} 112)`} opacity="0.85">
            <circle r="15" cy="-24" fill="#3b2a66" />
            <path d="M-22 18 Q-22 -6 0 -6 Q22 -6 22 18 Z" fill="#3b2a66" />
            <rect x="-14" y="-52" width="28" height="12" rx="3" fill="#f5f6f8" opacity={i === 2 ? 0 : 0.9} />
          </g>
        ))}
        <g className="sp-cover-spy" transform="translate(150 104)">
          <ellipse cx="0" cy="-44" rx="34" ry="7" fill="#151020" />
          <path d="M-20 -46 Q-18 -70 0 -70 Q18 -70 20 -46 Z" fill="#151020" />
          <circle r="18" cy="-28" fill="#8b5cf6" />
          <rect x="-16" y="-34" width="32" height="8" rx="4" fill="#0b0714" />
          <path d="M-28 24 Q-28 -6 0 -6 Q28 -6 28 24 Z" fill="#8b5cf6" />
          <text x="0" y="-60" textAnchor="middle" fontSize="20" fontWeight="900" fill="#f5f6f8">?</text>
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
    'Alle sehen das gleiche geheime Wort – nur der Spion nicht.',
    'Reihum gibt jede Person einen kurzen Hinweis. Nicht zu genau, sonst errät der Spion das Wort!',
    'Danach diskutiert ihr und stimmt ab, wer der Spion ist.',
    'Spion unentdeckt: 4 Punkte. Spion erwischt: 2 Punkte für alle, die ihn verdächtigt haben.',
    'Erwischt, aber das Wort erraten? Dann gibt es für den Spion trotzdem 3 Punkte.',
  ],
  music: {
    main: { bpm: 92, root: 45, scale: 'phrygian', chords: [0, 1, 0, 6], lead: 'triangle', pad: 'sine', bass: true, drums: 'heartbeat', density: 0.25, seed: 7, level: 0.45 },
  },
  sfx: {
    turn: { wave: 'triangle', notes: [7, 12], step: 0.07, dur: 0.12, gain: 0.14 },
  },
};

export default module;
