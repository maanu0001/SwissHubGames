/** Ein Bot, der echte Partien mitspielt (für Tests und Lasttests). */
import { io, type Socket } from 'socket.io-client';
import type { ClientToServer, RoomView, ServerToClient } from '../packages/shared/src/protocol.ts';
import { ALL_WORDS } from '../games/chribble/words.ts';

/** Passende Begriffe zur Maske «_ _ _ e _». */
function candidates(mask: string) {
  return ALL_WORDS.filter((w) => w.length === mask.length && [...mask].every((c, i) => c === '_' ? /[\p{L}\p{N}]/u.test(w[i]) : c === w[i]));
}

type S = Socket<ServerToClient, ClientToServer>;

export class Bot {
  socket: S;
  state: RoomView | null = null;
  waiters: (() => void)[] = [];
  constructor(public name: string, url: string, public passive = false) {
    this.socket = io(url, { transports: ['websocket'], forceNew: true });
    this.socket.on('room:state', (s) => {
      this.state = s;
      this.waiters.splice(0).forEach((w) => w());
      this.play();
    });
  }
  get id() {
    return this.state?.me.id ?? '';
  }
  until(pred: (s: RoomView) => boolean, timeoutMs = 240_000): Promise<RoomView> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name}: Zeitüberschreitung`)), timeoutMs);
      const check = () => {
        if (this.state && pred(this.state)) {
          clearTimeout(timer);
          resolve(this.state);
        } else this.waiters.push(check);
      };
      check();
    });
  }
  send(action: unknown) {
    this.socket.emit('game:action', { action });
  }
  input(input: unknown) {
    this.socket.emit('game:input', { input });
  }
  private loop: ReturnType<typeof setInterval> | null = null;
  private loopKey = '';
  /** Wiederholt `fn` alle `ms`, solange `key` gleich bleibt. */
  every(key: string, ms: number, fn: () => void) {
    if (this.loopKey === key) return;
    if (this.loop) clearInterval(this.loop);
    this.loopKey = key;
    this.loop = setInterval(() => {
      if (this.loopKey !== key) return;
      fn();
    }, ms);
  }
  stopLoop() {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    this.loopKey = '';
  }
  private acted = new Set<string>();
  once(key: string, fn: () => void) {
    if (this.acted.has(key)) return;
    this.acted.add(key);
    setTimeout(fn, 50 + Math.random() * 300);
  }

  /** Einfache, aber vollständige Spiellogik je Spiel. */
  play() {
    const s = this.state;
    if (!s || s.phase !== 'playing' || !s.game || s.me.spectator) {
      this.stopLoop();
      return;
    }
    const v = s.game.view as any;
    if (s.game.id === 'chribble') {
      if (v.phase === 'choosing' && v.options) this.once(`cz:${v.turn}:choose`, () => this.send({ type: 'choose', index: Math.floor(Math.random() * 3) }));
      if (v.phase === 'drawing' && v.isDrawer) {
        // Kringel zeichnen
        let a = Math.random() * 6;
        const id = Math.floor(Math.random() * 1e9);
        this.every(`cz:${v.turn}:draw`, 120, () => {
          const pts: number[] = [];
          for (let i = 0; i < 6; i++, a += 0.25) pts.push(Math.round(400 + Math.cos(a) * (120 + a * 6)), Math.round(300 + Math.sin(a * 1.3) * (90 + a * 4)));
          this.input({ t: 's', id: id + Math.floor(a), c: Math.floor(a) % 16, w: 1, p: pts });
        });
      } else if (v.phase === 'drawing' && v.mask && !v.guessed.includes(this.id)) {
        this.every(`cz:${v.turn}:guess`, 1500 + Math.random() * 1500, () => {
          const view = this.state?.game?.view as any;
          if (!view?.mask) return;
          const list = candidates(view.mask);
          const pick = list.length && Math.random() < 0.5 ? list[Math.floor(Math.random() * list.length)] : ['Haus', 'Katze', 'Käse', 'Berg', 'Velo'][Math.floor(Math.random() * 5)];
          this.send({ type: 'guess', text: pick });
        });
      } else this.stopLoop();
      return;
    }
    if (s.game.id === 'fondue') {
      if (v.phase === 'playing') {
        this.every('fd', 400, () => {
          this.input({ t: 'aim', x: Math.random() * 2 - 1, y: Math.random() * 2 - 1 });
          if (Math.random() < 0.1) this.send({ type: 'split' });
        });
      }
      return;
    }
    if (s.game.id === 'zack') {
      const key = `zk:${v.round}`;
      if (v.phase === 'go' && !v.myTap && !v.fake) {
        const ms = 180 + Math.random() * 250;
        this.once(key, () => setTimeout(() => this.send({ type: 'tap', ms: Math.round(ms) }), ms));
      }
      if (v.phase === 'wait' && Math.random() < 0.02) this.once(key, () => this.send({ type: 'tap' }));
      return;
    }
    if (s.game.id === 'tipp-rennen') {
      if (v.phase === 'race' && v.text) {
        const cps = 4 + Math.random() * 4;
        let n = 0;
        this.every(`tr:${v.round}`, 250, () => {
          n = Math.min(v.length, n + Math.round(cps / 4));
          this.input({ t: 'p', n });
          if (n >= v.length) this.stopLoop();
        });
      } else this.stopLoop();
      return;
    }
    if (s.game.id === 'gumpi' || s.game.id === 'turmli') {
      if (v.phase === 'play') {
        // Ein Versuch dauert ein paar Sekunden, dann gibt es eine plausible Punktzahl.
        let started = 0;
        this.every(`${s.game.id}:play`, 500, () => {
          if (!started) {
            started = Date.now();
            this.send({ type: 'start' });
          } else if (Date.now() - started > 2000 + Math.random() * 6000) {
            const secs = (Date.now() - started) / 1000;
            this.send({ type: 'dead', score: Math.floor(secs * (s.game!.id === 'gumpi' ? 0.6 : 1.5) * Math.random()) });
            started = 0;
          } else if (s.game!.id === 'turmli') this.input({ t: 'h', n: Math.floor((Date.now() - started) / 900) });
          else this.input({ t: 'pos', d: (Date.now() - started) * 0.175, y: 300, a: 1 });
        });
      } else this.stopLoop();
      return;
    }
    if (s.game.id === 'schlaengle') {
      if (v.phase === 'play') this.every('sl', 450, () => this.input({ t: 'aim', a: Math.random() * Math.PI * 2 }));
      return;
    }
    if (s.game.id === 'quizle') {
      if (v.phase === 'question' && v.myChoice === null) this.once(`qz:${v.index}`, () => setTimeout(() => this.send({ type: 'answer', choice: Math.floor(Math.random() * 4) }), Math.random() * 2500));
      return;
    }
    if (s.game.id === 'stadt-land-fluss') {
      const key = `${v.round}:${v.phase}`;
      if (v.phase === 'writing' && v.letter) {
        this.once(key, () => {
          v.categories.forEach((_: string, i: number) => this.send({ type: 'answer', index: i, value: fakeAnswer(v.letter, i, this.name) }));
          if (!this.passive) setTimeout(() => this.send({ type: 'stop' }), 200);
        });
      }
      if (v.phase === 'review') {
        this.once(key, () => {
          const other = v.players.find((p: any) => p.id !== this.id);
          if (other && Math.random() < 0.3) this.send({ type: 'reject', index: 0, target: other.id });
          if (!this.passive) setTimeout(() => this.send({ type: 'ready' }), 300);
        });
      }
      if (v.phase === 'roundEnd' && !this.passive) this.once(key, () => this.send({ type: 'ready' }));
    }
    if (s.game.id === 'spion') {
      const key = `${v.round}:${v.phase}:${v.clues?.length ?? 0}`;
      if (v.phase === 'reveal' && v.me && !v.me.ready) this.once(key, () => this.send({ type: 'ready' }));
      if (v.phase === 'clue' && v.turn === this.id) {
        const pool = v.me?.word ? ['passt', 'kenn ich', 'typisch', 'gross', 'Schweiz', 'lecker', 'laut', 'alt'] : ['hmm', 'bekannt', 'eher gross', 'sicher', 'vielleicht'];
        this.once(key, () => setTimeout(() => this.send({ type: 'clue', text: pool[Math.floor(Math.random() * pool.length)] }), 600 + Math.random() * 1500));
      }
      if (v.phase === 'vote' && !v.me?.vote && !this.passive) {
        this.once(key, () => {
          const others = v.players.filter((p: any) => p.id !== this.id);
          const pick = others[Math.floor(Math.random() * others.length)];
          if (pick) setTimeout(() => this.send({ type: 'vote', target: pick.id }), 800 + Math.random() * 2000);
        });
      }
      if (v.phase === 'guess' && v.options) this.once(key, () => this.send({ type: 'guess', word: v.options[Math.floor(Math.random() * v.options.length)] }));
      return;
    }
    if (s.game.id === 'werwolf') {
      const me = v.me;
      if (!me) return;
      const key = `${v.phase}:${v.step}:${v.night}:${v.day}`;
      const alive = v.players.filter((p: any) => p.alive && p.id !== this.id);
      const pick = (list: any[]) => list[Math.floor(Math.random() * list.length)];
      if (v.phase === 'reveal') this.once(key, () => this.send({ type: 'ready' }));
      if (!me.alive) return;
      if (v.phase === 'night' && v.step === 'wolves' && me.role === 'werwolf') {
        this.once(key, () => {
          const prey = alive.filter((p: any) => p.role !== 'werwolf').sort((a: any, b: any) => a.id.localeCompare(b.id))[0];
          if (prey) this.send({ type: 'wolfVote', target: prey.id });
        });
      }
      if (v.phase === 'night' && v.step === 'seer' && me.role === 'seherin') this.once(key, () => this.send({ type: 'see', target: pick(alive)?.id }));
      if (v.phase === 'night' && v.step === 'witch' && me.role === 'hexe' && v.witch) this.once(key, () => this.send({ type: 'witchDone' }));
      if (v.phase === 'day') {
        this.once(key, () => {
          const target = [...alive].sort((a: any, b: any) => a.id.localeCompare(b.id))[0];
          this.send({ type: 'dayVote', target: target?.id ?? 'skip' });
        });
      }
    }
  }
}


const ENDINGS = [['ern', 'asel', 'erg'], ['olen', 'ana', 'elgien'], ['ach', 'ein', 'ach'], ['enno', 'arbara', 'runo'], ['iber', 'är', 'ison'], ['äcker', 'auer', 'ote']];
/** Plausibel aussehende Antworten für Screenshots und Tests. */
function fakeAnswer(letter: string, index: number, seed: string) {
  const list = ENDINGS[index % ENDINGS.length];
  return letter + list[seed.length % list.length];
}
