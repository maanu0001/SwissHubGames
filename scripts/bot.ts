/** Ein Bot, der echte Partien mitspielt (für Tests und Lasttests). */
import { io, type Socket } from 'socket.io-client';
import type { ClientToServer, RoomView, ServerToClient } from '../packages/shared/src/protocol.ts';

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
  private acted = new Set<string>();
  once(key: string, fn: () => void) {
    if (this.acted.has(key)) return;
    this.acted.add(key);
    setTimeout(fn, 50 + Math.random() * 300);
  }

  /** Einfache, aber vollständige Spiellogik je Spiel. */
  play() {
    const s = this.state;
    if (!s || s.phase !== 'playing' || !s.game || s.me.spectator) return;
    const v = s.game.view as any;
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
