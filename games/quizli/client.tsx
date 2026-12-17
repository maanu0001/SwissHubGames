import { useEffect, useRef } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar } from '../ui-kit.tsx';
import './quizli.css';

interface QzPlayer {
  id: string;
  name: string;
  color: string;
  avatar: string;
  score: number;
  gained: number | null;
  streak: number;
  answered: boolean;
  absent: boolean;
}
interface QzView {
  phase: 'intro' | 'question' | 'reveal' | 'over';
  deadline: number | null;
  index: number;
  total: number;
  seconds: number;
  question: { q: string; cat: string; answers: string[] } | null;
  correct: number | null;
  counts: number[] | null;
  answered: number;
  myChoice: number | null;
  players: QzPlayer[];
}

const ID = 'quizli';
const CATS: Record<string, string> = { schweiz: 'Schweiz', gaming: 'Gaming', allgemein: 'Allgemeinwissen', essen: 'Essen & Trinken' };

/** Vier Formen, damit man die Antworten auch ohne Farben unterscheidet. */
function Shape({ i }: { i: number }) {
  const paths = ['M12 3l9.5 17h-19z', 'M12 2.5l9.5 9.5-9.5 9.5L2.5 12z', 'M12 21a9 9 0 100-18 9 9 0 000 18z', 'M4 4h16v16H4z'];
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <path d={paths[i]} fill="currentColor" />
    </svg>
  );
}

function View({ view, send, me }: GameViewProps<QzView>) {
  const isPlayer = view.players.some((p) => p.id === me.id);
  const mine = view.players.find((p) => p.id === me.id);
  const ranked = [...view.players].sort((a, b) => b.score - a.score);
  const present = view.players.filter((p) => !p.absent).length;

  const lastPhase = useRef(view.phase + view.index);
  useEffect(() => {
    const key = view.phase + view.index;
    if (key === lastPhase.current) return;
    lastPhase.current = key;
    if (view.phase === 'question') sfx('reveal', ID);
    if (view.phase === 'reveal' && isPlayer) {
      if (view.myChoice !== null && view.myChoice === view.correct) sfx('correct', ID);
      else sfx('wrong', ID);
    }
  }, [view.phase, view.index, view.myChoice, view.correct, isPlayer]);

  if (view.phase === 'intro') {
    return (
      <div className="qz-intro">
        <p className="meta-brand">Gleich geht's los</p>
        <h2>{view.total} Fragen</h2>
        <p className="muted">
          {view.seconds} Sekunden pro Frage · schnell sein lohnt sich
        </p>
        <div className="qz-shapes">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`qz-chip c${i}`}>
              <Shape i={i} />
            </span>
          ))}
        </div>
      </div>
    );
  }

  const q = view.question;
  const revealed = view.correct !== null;
  const maxCount = Math.max(1, ...(view.counts ?? [0]));

  return (
    <div className="qz">
      <div className="qz-head">
        <span className="badge">
          Frage {view.index + 1}/{view.total}
        </span>
        {q && <span className="meta">{CATS[q.cat] ?? q.cat}</span>}
        <span className="muted qz-answered">
          {view.phase === 'question' ? `${view.answered}/${present} haben geantwortet` : ''}
        </span>
      </div>

      {q && (
        <h2 className="qz-question" key={view.index}>
          {q.q}
        </h2>
      )}

      {q && (
        <div className={`qz-answers${revealed ? ' revealed' : ''}`}>
          {q.answers.map((a, i) => {
            const chosen = view.myChoice === i;
            const right = revealed && view.correct === i;
            return (
              <button
                key={i}
                type="button"
                className={`qz-answer c${i}${chosen ? ' chosen' : ''}${right ? ' right' : ''}${revealed && !right ? ' wrong' : ''}${view.myChoice !== null && !chosen && !revealed ? ' dim' : ''}`}
                disabled={!isPlayer || view.phase !== 'question' || view.myChoice !== null}
                onClick={() => {
                  send({ type: 'answer', choice: i });
                  sfx('click');
                }}
              >
                <span className="qz-shape">
                  <Shape i={i} />
                </span>
                <span className="qz-text">{a}</span>
                {revealed && view.counts && (
                  <span className="qz-count" aria-label={`${view.counts[i]} Stimmen`}>
                    <i style={{ width: `${(view.counts[i] / maxCount) * 100}%` }} />
                    <b>{view.counts[i]}</b>
                  </span>
                )}
                {right && <span className="qz-tick">✓</span>}
              </button>
            );
          })}
        </div>
      )}

      {view.phase === 'question' && view.myChoice !== null && <p className="qz-wait">Antwort gespeichert – warten auf die anderen …</p>}

      {revealed && mine && (
        <div className={`qz-result ${mine.gained ? 'good' : 'bad'}`}>
          {mine.gained ? (
            <>
              <strong>+{mine.gained}</strong> Richtig!{mine.streak > 1 && <span className="qz-streak">🔥 {mine.streak}er-Serie</span>}
            </>
          ) : view.myChoice === null ? (
            <strong>Zu langsam – keine Antwort.</strong>
          ) : (
            <strong>Leider falsch.</strong>
          )}
        </div>
      )}

      {revealed && (
        <ol className="qz-board">
          {ranked.slice(0, 8).map((p, i) => (
            <li key={p.id} className={p.id === me.id ? 'me' : ''} style={{ animationDelay: `${i * 60}ms` }}>
              <span className="rank">{i + 1}</span>
              <Avatar name={p.name} color={p.color} avatar={p.avatar} size="sm" />
              <span className="n">{p.name}</span>
              {p.gained ? <span className="gain">+{p.gained}</span> : null}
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
    <div className="qz-cover" aria-hidden="true">
      <div className="qz-cover-grid">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`c${i}`}>
            <Shape i={i} />
          </span>
        ))}
      </div>
      <span className="qz-cover-q">?</span>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Eine Frage erscheint, alle antworten gleichzeitig auf dem eigenen Gerät.',
    'Richtig und schnell gibt bis zu 1000 Punkte, langsam immerhin 500.',
    'Mehrere richtige Antworten hintereinander bringen bis zu 500 Punkte Zuschlag.',
    'Nach jeder Frage siehst du, wer was gewählt hat, und die Rangliste.',
  ],
  music: {
    main: { bpm: 118, root: 55, scale: 'lydian', chords: [0, 1, 4, 3], lead: 'square', pad: 'triangle', bass: true, drums: 'groove', density: 0.28, seed: 5, level: 0.6 },
  },
};

export default module;
