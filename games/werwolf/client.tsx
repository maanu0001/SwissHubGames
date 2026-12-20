import { useEffect, useRef, useState } from 'react';
import { sfx } from '../sound.ts';
import { avatarUrl } from '../../packages/shared/src/avatars.ts';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import type { RoleId, RoleInfo } from './roles.ts';
import './werwolf.css';

interface WwPlayer {
  id: string;
  name: string;
  color: string;
  avatar?: string;
  alive: boolean;
  role: RoleId | null;
  ready: boolean;
}
interface WwView {
  phase: 'reveal' | 'night' | 'dawn' | 'day' | 'dusk' | 'over';
  step: 'wolves' | 'seer' | 'witch' | null;
  night: number;
  day: number;
  deadline: number | null;
  winner: 'wolves' | 'village' | null;
  omniscient: boolean;
  me: null | {
    id: string;
    role: RoleId;
    roleInfo: RoleInfo;
    alive: boolean;
    ready: boolean;
    seerResults: { night: number; target: string; isWolf: boolean }[];
    potions: { heal: boolean; poison: boolean } | null;
  };
  players: WwPlayer[];
  wolfVotes: Record<string, string> | null;
  seerPick: string | null;
  witch: { victim: string | null; heal: boolean; poison: string | null; done: boolean } | null;
  lastDeaths: string[];
  dayVotes: Record<string, string>;
  lynched: string | null;
  log: { ts: number; text: string }[];
  roleCatalog: Record<RoleId, RoleInfo>;
}

/* ------------------------------------------------------------------ */
/* Rollen-Motive                                                       */
/* ------------------------------------------------------------------ */

export function RoleGlyph({ role, size = 48 }: { role: RoleId; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 48 48', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (role) {
    case 'werwolf':
      return (
        <svg {...common}>
          <path d="M10 8l6 9h16l6-9 1 15c0 9-7 17-15 17S9 32 9 23z" />
          <path d="M18 25l3 2M30 25l-3 2M20 34l4 3 4-3" />
        </svg>
      );
    case 'seherin':
      return (
        <svg {...common}>
          <path d="M4 24s7-11 20-11 20 11 20 11-7 11-20 11S4 24 4 24z" />
          <circle cx="24" cy="24" r="6" />
          <path d="M24 5v4M12 8l2 3.5M36 8l-2 3.5" />
        </svg>
      );
    case 'hexe':
      return (
        <svg {...common}>
          <path d="M19 6h10M21 6v9l-9 15a6 6 0 005 9h14a6 6 0 005-9l-9-15V6" />
          <path d="M15 30h18" />
          <circle cx="22" cy="35" r="1.4" fill="currentColor" />
          <circle cx="27" cy="33" r="1" fill="currentColor" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M7 22L24 9l17 13" />
          <path d="M11 19v20h26V19" />
          <path d="M20 39v-9h8v9" />
        </svg>
      );
  }
}

const TEAM_CLASS = (role: RoleId | null) => (role === 'werwolf' ? 'wolf' : role ? 'village' : '');

/* ------------------------------------------------------------------ */
/* Bausteine                                                           */
/* ------------------------------------------------------------------ */

function RoleCard({ view }: { view: WwView }) {
  const [open, setOpen] = useState(false);
  if (!view.me) return null;
  const { roleInfo, role } = view.me;
  const mates = view.players.filter((p) => p.role === 'werwolf' && p.id !== view.me!.id);
  return (
    <button
      type="button"
      className={`ww-card ${open ? 'open' : ''} ${TEAM_CLASS(role)}`}
      onClick={() => setOpen((o) => !o)}
      aria-pressed={open}
      aria-label={open ? 'Rollenkarte verdecken' : 'Rollenkarte aufdecken'}
    >
      <span className="ww-card-inner">
        <span className="ww-card-face ww-card-back">
          <span className="ww-card-moon" />
          <span className="ww-card-back-text">Tippen, um deine Rolle zu sehen</span>
        </span>
        <span className="ww-card-face ww-card-front">
          <span className="ww-card-glyph">
            <RoleGlyph role={role} size={56} />
          </span>
          <span className="ww-card-name">{roleInfo.name}</span>
          <span className="ww-card-goal">{roleInfo.goal}</span>
          <span className="ww-card-ability">{roleInfo.ability}</span>
          {role === 'werwolf' && mates.length > 0 && (
            <span className="ww-card-mates">Dein Rudel: {mates.map((m) => m.name).join(', ')}</span>
          )}
        </span>
      </span>
    </button>
  );
}

function narration(view: WwView, name: (id: string | null) => string): { kicker: string; title: string; text?: string } {
  switch (view.phase) {
    case 'reveal':
      return { kicker: 'Vor der ersten Nacht', title: 'Schau dir deine Rolle an', text: 'Deck deine Karte auf, merk sie dir und verrate sie niemandem.' };
    case 'night':
      if (view.step === 'wolves') return { kicker: `Nacht ${view.night}`, title: 'Die Werwölfe erwachen', text: 'Das Dorf schläft. Die Wölfe wählen gemeinsam ein Opfer.' };
      if (view.step === 'seer') return { kicker: `Nacht ${view.night}`, title: 'Die Seherin erwacht', text: 'Sie darf in eine Seele blicken.' };
      return { kicker: `Nacht ${view.night}`, title: 'Die Hexe erwacht', text: 'Heiltrank, Gifttrank – oder lieber nichts?' };
    case 'dawn': {
      const dead = view.lastDeaths.map((id) => name(id));
      return {
        kicker: `Morgen ${view.night}`,
        title: dead.length === 0 ? 'Niemand ist gestorben' : dead.length === 1 ? `${dead[0]} wurde gefunden` : `${dead.join(' und ')} wurden gefunden`,
        text: dead.length === 0 ? 'Das Dorf atmet auf – fürs Erste.' : 'Das Dorf trauert. Wer steckt dahinter?',
      };
    }
    case 'day':
      return { kicker: `Tag ${view.day}`, title: 'Das Dorf berät sich', text: 'Diskutiert im Voice-Chat und stimmt ab, wer das Dorf verlassen muss.' };
    case 'dusk':
      return view.lynched
        ? { kicker: `Abend ${view.day}`, title: `${name(view.lynched)} muss gehen`, text: 'Die Rolle wird aufgedeckt …' }
        : { kicker: `Abend ${view.day}`, title: 'Keine Mehrheit', text: 'Heute wird niemand verbannt.' };
    case 'over':
      return view.winner === 'wolves'
        ? { kicker: 'Spielende', title: 'Die Werwölfe gewinnen', text: 'Das Dorf ist gefallen.' }
        : { kicker: 'Spielende', title: 'Das Dorf gewinnt', text: 'Alle Werwölfe sind entlarvt.' };
  }
}

function PlayerToken({
  p,
  me,
  selectable,
  selected,
  votes,
  onPick,
  highlight,
}: {
  p: WwPlayer;
  me: boolean;
  selectable: boolean;
  selected: boolean;
  votes?: WwPlayer[];
  onPick?: () => void;
  highlight?: 'victim' | 'poison' | 'wolf' | 'clean';
}) {
  const Tag = selectable ? 'button' : 'div';
  return (
    <Tag
      type={selectable ? 'button' : undefined}
      className={`ww-token${p.alive ? '' : ' dead'}${selectable ? ' selectable' : ''}${selected ? ' selected' : ''}${highlight ? ` hl-${highlight}` : ''}`}
      onClick={selectable ? onPick : undefined}
      aria-pressed={selectable ? selected : undefined}
    >
      <span className={`ww-token-avatar${p.alive && avatarUrl(p.avatar) ? ' glyph' : ''}`} style={{ ['--pc' as string]: p.alive ? p.color : undefined }}>
        {p.alive ? avatarUrl(p.avatar) ? <img src={avatarUrl(p.avatar)!} alt="" /> : p.name.slice(0, 1).toUpperCase() : '✝'}
      </span>
      <span className="ww-token-name">
        {p.name}
        {me && <small> (du)</small>}
      </span>
      {p.role && (
        <span className={`ww-role-chip ${TEAM_CLASS(p.role)}`}>
          <RoleGlyph role={p.role} size={14} /> {roleName(p.role)}
        </span>
      )}
      {votes && votes.length > 0 && (
        <span className="ww-votes" aria-label={`${votes.length} Stimmen`}>
          {votes.map((v) => (
            <i key={v.id} style={{ background: v.color }} title={v.name} />
          ))}
        </span>
      )}
    </Tag>
  );
}

const ROLE_NAMES: Record<RoleId, string> = { werwolf: 'Werwolf', dorf: 'Dorf', seherin: 'Seherin', hexe: 'Hexe' };
const roleName = (r: RoleId) => ROLE_NAMES[r];

/* ------------------------------------------------------------------ */
/* Ansicht                                                             */
/* ------------------------------------------------------------------ */

/** Heulen bei Einbruch der Nacht, Glocke bei Opfern am Morgen. */
function usePhaseSounds(view: WwView) {
  const last = useRef(view.phase);
  useEffect(() => {
    if (last.current === view.phase) return;
    last.current = view.phase;
    if (view.phase === 'night') sfx('howl', 'werwolf');
    if ((view.phase === 'dawn' && view.lastDeaths.length > 0) || view.phase === 'dusk') sfx('death', 'werwolf');
    if (view.phase === 'over') sfx('fanfare');
  }, [view.phase, view.lastDeaths]);
}

function View({ view, send }: GameViewProps<WwView>) {
  usePhaseSounds(view);
  const byId = (id: string | null) => view.players.find((p) => p.id === id);
  const name = (id: string | null) => byId(id)?.name ?? '–';
  const me = view.me;
  const alive = me?.alive ?? false;
  const role = me?.role;
  const n = narration(view, name);
  const isNight = view.phase === 'night' || view.phase === 'reveal';

  // Wer darf gerade wen wählen?
  let mode: 'wolf' | 'seer' | 'poison' | 'day' | null = null;
  if (alive && view.phase === 'night' && view.step === 'wolves' && role === 'werwolf') mode = 'wolf';
  if (alive && view.phase === 'night' && view.step === 'seer' && role === 'seherin' && !view.seerPick) mode = 'seer';
  if (alive && view.phase === 'night' && view.step === 'witch' && role === 'hexe' && view.witch && !view.witch.done && me?.potions?.poison) mode = 'poison';
  if (alive && view.phase === 'day') mode = 'day';

  const canPick = (p: WwPlayer) => {
    if (!p.alive || !mode) return false;
    if (mode === 'wolf') return p.role !== 'werwolf';
    return p.id !== me?.id;
  };
  const pick = (p: WwPlayer) => {
    if (mode === 'wolf') send({ type: 'wolfVote', target: p.id });
    if (mode === 'seer') send({ type: 'see', target: p.id });
    if (mode === 'poison') send({ type: 'poison', target: p.id });
    if (mode === 'day') send({ type: 'dayVote', target: p.id });
  };

  const votesFor = (id: string) => {
    const source = view.phase === 'night' ? (view.wolfVotes ?? {}) : view.dayVotes;
    return Object.entries(source)
      .filter(([, target]) => target === id)
      .map(([voter]) => byId(voter)!)
      .filter(Boolean);
  };
  const mySelection =
    mode === 'wolf' ? view.wolfVotes?.[me!.id] : mode === 'day' ? view.dayVotes[me!.id] : mode === 'poison' ? view.witch?.poison : view.seerPick;

  const seen = me?.seerResults.find((r) => r.night === view.night && view.step === 'seer');
  const skipVotes = Object.values(view.dayVotes).filter((v) => v === 'skip').length;

  const highlightFor = (p: WwPlayer): 'victim' | 'poison' | 'wolf' | 'clean' | undefined => {
    if (view.witch?.victim === p.id) return 'victim';
    if (view.witch?.poison === p.id) return 'poison';
    if (view.phase === 'dawn' && view.lastDeaths.includes(p.id)) return 'victim';
    if (view.phase === 'dusk' && view.lynched === p.id) return 'victim';
    const r = me?.seerResults.find((x) => x.target === p.id);
    if (r && role === 'seherin') return r.isWolf ? 'wolf' : 'clean';
    return undefined;
  };

  return (
    <div className={`ww ${isNight ? 'is-night' : 'is-day'} phase-${view.phase}`}>
      <div className="ww-sky" aria-hidden="true">
        <span className="ww-moon" />
        <span className="ww-stars" />
      </div>

      <header className="ww-narration" aria-live="polite">
        <p className="g-kicker">{n.kicker}</p>
        <h2 className="ww-title">{n.title}</h2>
        {n.text && <p className="ww-text">{n.text}</p>}
        {view.omniscient && view.phase !== 'over' && (
          <p className="ww-ghost">{me ? 'Du bist ausgeschieden und siehst jetzt alles. Psst – nichts verraten.' : 'Du schaust zu und siehst alle Rollen.'}</p>
        )}
      </header>

      <div className="ww-layout">
        <div className="ww-side">
          {me && <RoleCard key={view.phase} view={view} />}
          {view.phase === 'reveal' && me && (
            <button type="button" className="btn btn-secondary btn-block" disabled={me.ready} onClick={() => send({ type: 'ready' })}>
              {me.ready ? `Bereit (${view.players.filter((p) => p.ready).length}/${view.players.length})` : 'Ich kenne meine Rolle'}
            </button>
          )}

          {/* Rollen-Hinweise */}
          {mode === 'wolf' && <p className="ww-hint wolf">Wählt ein Opfer. Ihr müsst euch einig sein – sonst entscheidet der Zufall unter den Meistgewählten.</p>}
          {mode === 'seer' && <p className="ww-hint">Tippe auf eine Person, um ihre Gesinnung zu sehen.</p>}
          {seen && (
            <p className={`ww-hint ${seen.isWolf ? 'wolf' : 'good'}`}>
              {name(seen.target)} ist {seen.isWolf ? 'ein Werwolf!' : 'kein Werwolf.'}
            </p>
          )}
          {role === 'hexe' && alive && view.witch && !view.witch.done && (
            <div className="ww-witch">
              <p className="ww-hint">
                {view.witch.victim ? (
                  <>
                    Die Wölfe haben <strong>{name(view.witch.victim)}</strong> gewählt.
                  </>
                ) : (
                  'Heute Nacht haben die Wölfe niemanden erwischt.'
                )}
              </p>
              <div className="ww-witch-actions">
                <button type="button" className={`btn ${view.witch.heal ? 'btn-primary' : 'btn-secondary'}`} disabled={!me?.potions?.heal || !view.witch.victim} onClick={() => send({ type: 'heal' })}>
                  {me?.potions?.heal ? (view.witch.heal ? 'Wird geheilt' : 'Heiltrank geben') : 'Heiltrank leer'}
                </button>
                <p className="muted">{me?.potions?.poison ? 'Für den Gifttrank tippe auf eine Person.' : 'Der Gifttrank ist aufgebraucht.'}</p>
                <button type="button" className="btn btn-secondary" onClick={() => send({ type: 'witchDone' })}>
                  Fertig
                </button>
              </div>
            </div>
          )}
          {role === 'seherin' && me && me.seerResults.length > 0 && (
            <div className="ww-notes">
              <p className="g-kicker">Deine Visionen</p>
              <ul>
                {me.seerResults.map((r) => (
                  <li key={r.night}>
                    <span>Nacht {r.night}</span> {name(r.target)} – {r.isWolf ? <b className="wolf">Werwolf</b> : <b className="good">harmlos</b>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {mode === 'day' && (
            <button type="button" className={`btn btn-block ${view.dayVotes[me!.id] === 'skip' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => send({ type: 'dayVote', target: 'skip' })}>
              Niemanden verbannen{skipVotes > 0 ? ` (${skipVotes})` : ''}
            </button>
          )}
        </div>

        <div className="ww-village">
          {view.players.map((p) => (
            <PlayerToken
              key={p.id}
              p={p}
              me={p.id === me?.id}
              selectable={canPick(p)}
              selected={mySelection === p.id}
              votes={view.phase === 'day' || (view.phase === 'night' && view.step === 'wolves') || view.phase === 'dusk' ? votesFor(p.id) : undefined}
              highlight={highlightFor(p)}
              onPick={() => pick(p)}
            />
          ))}
        </div>
      </div>

      {view.phase === 'over' && view.log.length > 0 && (
        <section className="ww-log">
          <h3 className="heading-md">So lief die Partie</h3>
          <ol>
            {view.log.map((l, i) => (
              <li key={i}>{l.text}</li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function Cover() {
  return (
    <div className="ww-cover" aria-hidden="true">
      <span className="ww-cover-moon" />
      <svg className="ww-cover-hills" viewBox="0 0 300 120" preserveAspectRatio="none">
        <path d="M0 80 Q40 50 80 70 T160 60 T240 72 T300 58 V120 H0z" fill="#07080c" />
        <path d="M0 96 Q60 74 120 92 T240 86 T300 90 V120 H0z" fill="#050609" />
        <path d="M200 74 l8 -22 l8 22 M212 74 l7 -16 l7 16 M60 84 l7 -18 l7 18" fill="#050609" />
      </svg>
      <span className="ww-cover-eyes">
        <i />
        <i />
      </span>
    </div>
  );
}

const module: GameClientModule = {
  id: 'werwolf',
  View,
  Cover,
  music: {
    // Nachts: dunkler Herzschlag. Tags: ruhige, misstrauische Moll-Fläche.
    night: { bpm: 64, root: 45, scale: 'phrygian', chords: [0, 1, 0, 6], lead: 'sine', pad: 'sawtooth', bass: true, drums: 'heartbeat', density: 0.12, seed: 13, level: 0.7 },
    day: { bpm: 84, root: 50, scale: 'minor', chords: [0, 5, 3, 4], lead: 'triangle', pad: 'sine', bass: true, drums: 'soft', density: 0.22, seed: 8, level: 0.6 },
    main: { bpm: 72, root: 48, scale: 'minor', chords: [0, 3, 5, 4], lead: 'sine', pad: 'triangle', bass: false, drums: 'none', density: 0.18, seed: 2, level: 0.6 },
  },
  sfx: {
    death: { wave: 'sine', notes: [0, 12], step: 0, dur: 1.8, gain: 0.25 },
    howl: { wave: 'sawtooth', notes: [-5], dur: 1.2, gain: 0.08, slide: 1.5, filter: 900 },
  },
  musicTrack: (view: { phase?: string }) => (view?.phase === 'night' || view?.phase === 'dusk' ? 'night' : view?.phase === 'day' || view?.phase === 'dawn' ? 'day' : 'main'),
  howTo: [
    'Alle erhalten eine geheime Rolle: Werwolf, Dorf, Seherin oder Hexe.',
    'Nachts wählen die Wölfe ein Opfer, Seherin und Hexe handeln heimlich.',
    'Tagsüber diskutiert ihr im Voice-Chat und stimmt ab, wer gehen muss.',
    'Das Dorf gewinnt, wenn alle Wölfe weg sind – die Wölfe, wenn sie in der Überzahl sind.',
  ],
};

export default module;
