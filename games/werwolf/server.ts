import {
  type ChatPolicy,
  type GameContext,
  type GameModule,
  type GamePlayer,
  type PlayerId,
  boolSetting,
  isRecord,
  numberSetting,
  shuffle,
} from '../../packages/shared/src/game-sdk.ts';
import { ROLES, type RoleId, type Team, roleList } from './roles.ts';

export type WwPhase = 'reveal' | 'night' | 'dawn' | 'day' | 'dusk' | 'over';
export type NightStep = 'wolves' | 'seer' | 'witch';

export interface WwState {
  players: GamePlayer[];
  roles: Record<PlayerId, RoleId>;
  alive: Record<PlayerId, boolean>;
  phase: WwPhase;
  step: NightStep | null;
  night: number;
  day: number;
  deadline: number | null;
  ready: PlayerId[];
  wolfVotes: Record<PlayerId, PlayerId>;
  victim: PlayerId | null;
  seerPick: PlayerId | null;
  seerResults: { night: number; target: PlayerId; isWolf: boolean }[];
  potions: { heal: boolean; poison: boolean };
  witchHeal: boolean;
  witchPoison: PlayerId | null;
  witchDone: boolean;
  lastDeaths: PlayerId[];
  dayVotes: Record<PlayerId, PlayerId | 'skip'>;
  lynched: PlayerId | null;
  winner: Team | null;
  nightSeconds: number;
  daySeconds: number;
  /** Öffentliches Protokoll für die Rückschau. */
  log: { ts: number; text: string }[];
}

const REVEAL_MS = 20000;
const STEP_IDLE_MS = 6000;
const DAWN_MS = 9000;
const DUSK_MS = 9000;
const SEER_AFTER_PICK_MS = 4000;
const VOTE_SETTLE_MS = 4000;

const nameOf = (s: WwState, id: PlayerId | null) => s.players.find((p) => p.id === id)?.name ?? '–';
const isAlive = (s: WwState, id: PlayerId) => s.alive[id] === true;
const aliveIds = (s: WwState) => s.players.filter((p) => s.alive[p.id]).map((p) => p.id);
const aliveWith = (s: WwState, role: RoleId) => aliveIds(s).filter((id) => s.roles[id] === role);

function log(ctx: GameContext, s: WwState, text: string) {
  s.log.push({ ts: ctx.now(), text });
}

/** Zählt Stimmen. Bei Gleichstand gewinnt der Zufall (Nacht) oder niemand (Tag). */
function tally<T extends string>(votes: T[], random: (() => number) | null): T | null {
  if (votes.length === 0) return null;
  const counts = new Map<T, number>();
  for (const v of votes) counts.set(v, (counts.get(v) ?? 0) + 1);
  const max = Math.max(...counts.values());
  const top = [...counts.entries()].filter(([, c]) => c === max).map(([v]) => v);
  if (top.length === 1) return top[0];
  if (!random) return null;
  return top[Math.floor(random() * top.length)];
}

export function checkWinner(s: WwState): Team | null {
  const alive = aliveIds(s);
  const wolves = alive.filter((id) => ROLES[s.roles[id]].team === 'wolves').length;
  if (wolves === 0) return 'village';
  if (wolves >= alive.length - wolves) return 'wolves';
  return null;
}

function finish(ctx: GameContext, s: WwState, winner: Team) {
  s.phase = 'over';
  s.step = null;
  s.winner = winner;
  s.deadline = null;
  ctx.clearTimer('phase');
  const text = winner === 'wolves' ? 'Die Werwölfe haben das Dorf übernommen.' : 'Das Dorf hat alle Werwölfe gefunden.';
  log(ctx, s, text);
  ctx.announce(text);
}

function startNight(ctx: GameContext, s: WwState) {
  s.phase = 'night';
  s.night += 1;
  s.wolfVotes = {};
  s.victim = null;
  s.seerPick = null;
  s.witchHeal = false;
  s.witchPoison = null;
  s.witchDone = false;
  s.lastDeaths = [];
  s.lynched = null;
  enterStep(ctx, s, 'wolves');
}

/**
 * Jeder Nachtschritt dauert auch dann eine Weile, wenn die Rolle tot ist oder
 * fehlt – sonst verriete die Pause, wer noch lebt.
 */
function enterStep(ctx: GameContext, s: WwState, step: NightStep) {
  s.step = step;
  const active =
    step === 'wolves'
      ? aliveWith(s, 'werwolf').length > 0
      : step === 'seer'
        ? aliveWith(s, 'seherin').length > 0
        : aliveWith(s, 'hexe').length > 0 && (s.potions.heal || s.potions.poison);
  const ms = active ? (step === 'wolves' ? s.nightSeconds : Math.min(30, s.nightSeconds)) * 1000 : STEP_IDLE_MS;
  s.deadline = ctx.setTimer('phase', ms);
}

function endWolfStep(s: WwState, ctx: GameContext) {
  const wolves = aliveWith(s, 'werwolf');
  const votes = wolves.map((w) => s.wolfVotes[w]).filter((v): v is PlayerId => Boolean(v) && isAlive(s, v));
  s.victim = tally(votes, ctx.random);
}

function resolveNight(ctx: GameContext, s: WwState) {
  const deaths = new Set<PlayerId>();
  if (s.victim && !s.witchHeal) deaths.add(s.victim);
  if (s.witchPoison && isAlive(s, s.witchPoison)) deaths.add(s.witchPoison);
  for (const id of deaths) s.alive[id] = false;
  s.lastDeaths = [...deaths];
  s.phase = 'dawn';
  s.step = null;
  s.deadline = ctx.setTimer('phase', DAWN_MS);
  if (deaths.size === 0) log(ctx, s, `Nacht ${s.night}: Niemand ist gestorben.`);
  else log(ctx, s, `Nacht ${s.night}: ${[...deaths].map((id) => `${nameOf(s, id)} (${ROLES[s.roles[id]].name})`).join(', ')} ${deaths.size === 1 ? 'ist' : 'sind'} gestorben.`);
}

function startDay(ctx: GameContext, s: WwState) {
  s.phase = 'day';
  s.day += 1;
  s.dayVotes = {};
  s.deadline = ctx.setTimer('phase', s.daySeconds * 1000);
}

function resolveDay(ctx: GameContext, s: WwState) {
  const votes = aliveIds(s)
    .map((id) => s.dayVotes[id])
    .filter((v): v is PlayerId | 'skip' => Boolean(v));
  const result = tally(votes, null);
  s.lynched = result && result !== 'skip' && isAlive(s, result) ? result : null;
  if (s.lynched) s.alive[s.lynched] = false;
  s.phase = 'dusk';
  s.deadline = ctx.setTimer('phase', DUSK_MS);
  log(ctx, s, s.lynched ? `Tag ${s.day}: Das Dorf verbannt ${nameOf(s, s.lynched)} (${ROLES[s.roles[s.lynched]].name}).` : `Tag ${s.day}: Das Dorf konnte sich nicht einigen.`);
}

function advance(ctx: GameContext, s: WwState) {
  switch (s.phase) {
    case 'reveal':
      startNight(ctx, s);
      return;
    case 'night':
      if (s.step === 'wolves') {
        endWolfStep(s, ctx);
        enterStep(ctx, s, 'seer');
      } else if (s.step === 'seer') {
        enterStep(ctx, s, 'witch');
      } else {
        resolveNight(ctx, s);
      }
      return;
    case 'dawn': {
      const w = checkWinner(s);
      if (w) finish(ctx, s, w);
      else startDay(ctx, s);
      return;
    }
    case 'day':
      resolveDay(ctx, s);
      return;
    case 'dusk': {
      const w = checkWinner(s);
      if (w) finish(ctx, s, w);
      else startNight(ctx, s);
      return;
    }
  }
}

function wolfStepComplete(s: WwState) {
  const wolves = aliveWith(s, 'werwolf');
  if (!wolves.every((w) => s.wolfVotes[w])) return false;
  const targets = new Set(wolves.map((w) => s.wolfVotes[w]));
  return targets.size === 1;
}

export const werwolf: GameModule<WwState> = {
  meta: {
    id: 'werwolf',
    name: 'Werwölfeln',
    tagline: 'Nachts jagen die Wölfe, tagsüber sucht das Dorf die Schuldigen.',
    description:
      'Jede Person erhält eine geheime Rolle. Die App ersetzt den Spielleiter: Sie führt durch Nacht und Tag, sammelt Stimmen und verkündet Opfer. Diskutiert wird im Voice-Chat.',
    minPlayers: 6,
    maxPlayers: 18,
    durationMin: 25,
    version: '1.0.0',
    enabled: true,
    accent: '#83060a',
    tags: ['Rollen', 'Bluffen', 'Voice'],
  },
  settingsFields: [
    { key: 'seherin', label: 'Seherin (ab 5)', type: 'toggle' },
    { key: 'hexe', label: 'Hexe (ab 6)', type: 'toggle' },
    { key: 'nightSeconds', label: 'Zeit für die Wölfe', type: 'number', min: 20, max: 120, step: 5, unit: 's' },
    { key: 'daySeconds', label: 'Zeit für den Tag', type: 'number', min: 60, max: 600, step: 30, unit: 's' },
  ],
  defaultSettings: { seherin: true, hexe: true, nightSeconds: 45, daySeconds: 180 },

  setup(ctx, players, settings) {
    const roles = shuffle(
      roleList(players.length, { seherin: boolSetting(settings, 'seherin', true), hexe: boolSetting(settings, 'hexe', true) }),
      ctx.random,
    );
    const s: WwState = {
      players,
      roles: Object.fromEntries(players.map((p, i) => [p.id, roles[i]])),
      alive: Object.fromEntries(players.map((p) => [p.id, true])),
      phase: 'reveal',
      step: null,
      night: 0,
      day: 0,
      deadline: null,
      ready: [],
      wolfVotes: {},
      victim: null,
      seerPick: null,
      seerResults: [],
      potions: { heal: true, poison: true },
      witchHeal: false,
      witchPoison: null,
      witchDone: false,
      lastDeaths: [],
      dayVotes: {},
      lynched: null,
      winner: null,
      nightSeconds: numberSetting(settings, 'nightSeconds', 45, 20, 120),
      daySeconds: numberSetting(settings, 'daySeconds', 180, 60, 600),
      log: [],
    };
    s.deadline = ctx.setTimer('phase', REVEAL_MS);
    return s;
  },

  onAction(ctx, s, playerId, raw) {
    if (!isRecord(raw) || typeof raw.type !== 'string') return;
    if (!(playerId in s.roles)) return;
    const role = s.roles[playerId];
    const target = typeof raw.target === 'string' ? raw.target : null;

    if (raw.type === 'ready' && s.phase === 'reveal') {
      if (!s.ready.includes(playerId)) s.ready.push(playerId);
      if (s.ready.length >= s.players.length) advance(ctx, s);
      return;
    }

    if (!isAlive(s, playerId)) return;

    if (s.phase === 'night' && s.step === 'wolves' && raw.type === 'wolfVote' && role === 'werwolf') {
      if (!target || !isAlive(s, target) || s.roles[target] === 'werwolf') return;
      s.wolfVotes[playerId] = target;
      if (wolfStepComplete(s)) s.deadline = ctx.setTimer('phase', 2500);
      return;
    }

    if (s.phase === 'night' && s.step === 'seer' && raw.type === 'see' && role === 'seherin') {
      if (s.seerPick || !target || target === playerId || !isAlive(s, target)) return;
      s.seerPick = target;
      s.seerResults.push({ night: s.night, target, isWolf: s.roles[target] === 'werwolf' });
      s.deadline = ctx.setTimer('phase', SEER_AFTER_PICK_MS);
      return;
    }

    if (s.phase === 'night' && s.step === 'witch' && role === 'hexe' && !s.witchDone) {
      if (raw.type === 'heal' && s.potions.heal && s.victim) {
        s.witchHeal = !s.witchHeal;
      } else if (raw.type === 'poison' && s.potions.poison) {
        s.witchPoison = target && target !== playerId && isAlive(s, target) && s.witchPoison !== target ? target : null;
      } else if (raw.type === 'witchDone') {
        s.witchDone = true;
        if (s.witchHeal) s.potions.heal = false;
        if (s.witchPoison) s.potions.poison = false;
        s.deadline = ctx.setTimer('phase', 1500);
      }
      return;
    }

    if (s.phase === 'day' && raw.type === 'dayVote') {
      const vote = raw.target === 'skip' ? 'skip' : target;
      if (!vote) return;
      if (vote !== 'skip' && (!isAlive(s, vote) || vote === playerId)) return;
      if (s.dayVotes[playerId] === vote) delete s.dayVotes[playerId];
      else s.dayVotes[playerId] = vote;
      const everyone = aliveIds(s).every((id) => s.dayVotes[id]);
      if (everyone && s.deadline !== null && s.deadline - ctx.now() > VOTE_SETTLE_MS) {
        s.deadline = ctx.setTimer('phase', VOTE_SETTLE_MS);
      }
    }
  },

  onTimer(ctx, s, timerId) {
    if (timerId !== 'phase') return;
    // Hexe hat sich nicht entschieden: gewählte Tränke gelten trotzdem.
    if (s.phase === 'night' && s.step === 'witch' && !s.witchDone) {
      if (s.witchHeal) s.potions.heal = false;
      if (s.witchPoison) s.potions.poison = false;
    }
    advance(ctx, s);
  },

  view(s, playerId) {
    const me = playerId && playerId in s.roles ? playerId : null;
    const myRole = me ? s.roles[me] : null;
    const iAmAlive = me ? isAlive(s, me) : false;
    // Ausgeschiedene und Zuschauer sehen alles.
    const omniscient = !me || !iAmAlive || s.phase === 'over';
    const iAmWolf = myRole === 'werwolf';
    const night = s.phase === 'night';

    return {
      phase: s.phase,
      step: s.step,
      night: s.night,
      day: s.day,
      deadline: s.deadline,
      winner: s.winner,
      omniscient,
      me: me
        ? {
            id: me,
            role: myRole,
            roleInfo: ROLES[myRole!],
            alive: iAmAlive,
            ready: s.ready.includes(me),
            seerResults: myRole === 'seherin' || omniscient ? s.seerResults : [],
            potions: myRole === 'hexe' || omniscient ? s.potions : null,
          }
        : null,
      players: s.players.map((p) => {
        const dead = !s.alive[p.id];
        const showRole = omniscient || dead || p.id === me || (iAmWolf && s.roles[p.id] === 'werwolf');
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          avatar: p.avatar,
          alive: !dead,
          role: showRole ? s.roles[p.id] : null,
          ready: s.ready.includes(p.id),
        };
      }),
      wolfVotes: night && s.step === 'wolves' && (iAmWolf || omniscient) ? s.wolfVotes : null,
      seerPick: night && s.step === 'seer' && (myRole === 'seherin' || omniscient) ? s.seerPick : null,
      witch:
        night && s.step === 'witch' && (myRole === 'hexe' || omniscient)
          ? { victim: s.victim, heal: s.witchHeal, poison: s.witchPoison, done: s.witchDone }
          : null,
      lastDeaths: s.phase === 'dawn' || s.phase === 'day' ? s.lastDeaths : [],
      dayVotes: s.phase === 'day' || s.phase === 'dusk' ? s.dayVotes : {},
      lynched: s.phase === 'dusk' ? s.lynched : null,
      log: s.log,
      roleCatalog: ROLES,
    };
  },

  chat(s, playerId): ChatPolicy {
    const me = playerId && playerId in s.roles ? playerId : null;
    if (s.phase === 'over') return { write: 'all', read: ['all', 'wolves', 'dead'] };
    if (!me || !isAlive(s, me)) {
      return { write: 'dead', read: ['all', 'wolves', 'dead'], hint: 'Nur andere Ausgeschiedene lesen mit.' };
    }
    const wolf = s.roles[me] === 'werwolf';
    if (s.phase === 'night') {
      return wolf
        ? { write: 'wolves', read: ['all', 'wolves'], hint: 'Rudel-Chat: nur Werwölfe lesen mit.' }
        : { write: null, read: ['all'], hint: 'Nachts schläft das Dorf.' };
    }
    return { write: 'all', read: wolf ? ['all', 'wolves'] : ['all'] };
  },

  isOver(s) {
    return s.phase === 'over';
  },

  results(s) {
    return s.players.map((p) => {
      const won = s.winner !== null && ROLES[s.roles[p.id]].team === s.winner;
      return { playerId: p.id, points: (won ? 2 : 0) + (s.alive[p.id] ? 1 : 0) };
    });
  },
};

export default werwolf;
