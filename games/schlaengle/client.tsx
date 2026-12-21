import { useEffect, useRef, useState } from 'react';
import type { GameClientModule, GameViewProps } from '../client-sdk.ts';
import { sfx } from '../sound.ts';
import { Avatar, drawAvatar } from '../ui-kit.tsx';
import { BASE_SPEED, BOOST_MIN, BOOST_SPEED, turnRate, viewWidth } from './server.ts';
import './schlaengle.css';
import { attachTouchStick } from '../touch-stick.ts';

interface SnakeInfo {
  id: string;
  name: string;
  color: string;
  avatar: string;
  bot: boolean;
  best: number;
  kills: number;
  alive: boolean;
  len: number;
}
interface SView {
  phase: 'countdown' | 'play' | 'over';
  deadline: number | null;
  radius: number;
  meIndex: number;
  snakes: SnakeInfo[];
  feed: { id: number; text: string }[];
}
interface Frame {
  t: number;
  f: number;
  /** Pro Schlange: Index, Radius·10, Schub, dann Punkte x, y … */
  s: number[][];
  food?: number[];
  me: { alive: boolean; mass: number; respawnAt: number; canBoost: boolean } | null;
  map: number[];
  l?: number[];
}

const ID = 'schlaengle';
const FOOD_COLORS = ['#ff6b70', '#facc15', '#a3e635', '#2dd4bf', '#60a5fa', '#e879f9', '#fb923c', '#f472b6'];

function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + (amount < 0 ? c * amount : (255 - c) * amount))));
  return `rgb(${f((n >> 16) & 255)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

interface ShownSnake {
  pts: number[];
  r: number;
  boost: boolean;
}

function Arena({ view, frames, input, playing }: { view: SView; frames: GameViewProps['frames']; input: (i: unknown) => void; playing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const send = useRef(input);
  send.current = input;
  /** Lokale Steuerung, damit die eigene Schlange sofort reagiert (Vorhersage). */
  const ctl = useRef<{ angle: number | null; boost: boolean }>({ angle: null, boost: false });
  const playingRef = useRef(playing);
  playingRef.current = playing;

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext('2d')!;
    let frame: Frame | null = frames.get();
    let food: number[] = frame?.food ?? [];
    const shown = new Map<number, ShownSnake>();
    const cam = { x: 0, y: 0, w: 1400 };
    let raf = 0;
    let last = performance.now();
    let myMass = 0;
    let lastEat = 0;
    let frameAt = performance.now();
    /** Letzter echter Kopf der eigenen Schlange vom Server: x, y, Winkel. */
    let myHead: { x: number; y: number; a: number } | null = null;

    const unsub = frames.subscribe((f: Frame) => {
      if (!f?.s) return;
      if (f.food) food = f.food;
      if (f.me) {
        if (f.me.alive && myMass && f.me.mass > myMass && performance.now() - lastEat > 140) {
          lastEat = performance.now();
          sfx('eat', ID);
        }
        if (!f.me.alive && frame?.me?.alive) sfx('fail', ID);
        myMass = f.me.alive ? f.me.mass : 0;
      }
      frameAt = performance.now();
      const meIdx = viewRef.current.meIndex;
      const row = meIdx >= 0 ? f.s.find((x) => x[0] === meIdx) : undefined;
      myHead = row && row.length >= 7 ? { x: row[3], y: row[4], a: Math.atan2(row[4] - row[6], row[3] - row[5]) } : null;
      frame = f;
    });
    const resize = () => {
      const r = wrap.current!.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current!);

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const t = now / 1000;
      const v = viewRef.current;
      const W = cv.width;
      const H = cv.height;
      const k = 1 - Math.exp(-dt * 28);

      // Schlangen weich nachführen: Punkte zum neuen Stand gleiten lassen
      const live = new Set<number>();
      if (frame) {
        for (const row of frame.s) {
          const idx = row[0];
          live.add(idx);
          const target = row.slice(3);
          const s = shown.get(idx);
          if (!s || Math.abs(s.pts[0] - target[0]) + Math.abs(s.pts[1] - target[1]) > 400) {
            shown.set(idx, { pts: target.slice(), r: row[1] / 10, boost: row[2] === 1 });
            continue;
          }
          const n = target.length;
          if (s.pts.length !== n) {
            // Länge geändert: fehlende Punkte vom Ende ergänzen oder abschneiden
            if (s.pts.length > n) s.pts.length = n;
            else for (let i = s.pts.length; i < n; i++) s.pts.push(target[i]);
          }
          for (let i = 0; i < n; i++) s.pts[i] += (target[i] - s.pts[i]) * k;
          s.r += (row[1] / 10 - s.r) * k;
          s.boost = row[2] === 1;
        }
      }
      for (const idx of [...shown.keys()]) if (!live.has(idx)) shown.delete(idx);

      // Eigene Schlange vorhersagen: vom letzten Server-Kopf aus mit der
      // aktuellen Mausrichtung weiterfahren, so weit wie Netz + Takt hinterher
      // hinken. So reagiert der Kopf sofort auf die Maus statt erst nach dem
      // Umweg über den Server.
      let lead: number[] | null = null;
      let leadAngle = 0;
      const mine = shown.get(v.meIndex);
      if (mine && myHead && frame?.me?.alive && playingRef.current && v.phase === 'play') {
        const ahead = Math.min(0.18, 0.06 + (now - frameAt) / 1000);
        const aim = ctl.current.angle ?? myHead.a;
        const speed = ctl.current.boost && myMass > BOOST_MIN ? BOOST_SPEED : BASE_SPEED;
        const turn = turnRate(myMass || 18);
        let x = myHead.x;
        let y = myHead.y;
        let a = myHead.a;
        const pts: number[] = [];
        const h = 1 / 120;
        for (let s = 0; s < ahead; s += h) {
          const d = Math.atan2(Math.sin(aim - a), Math.cos(aim - a));
          a += Math.max(-turn * h, Math.min(turn * h, d));
          x += Math.cos(a) * speed * h;
          y += Math.sin(a) * speed * h;
          pts.push(x, y);
        }
        // Von der geglätteten Schlange zum echten Kopf und weiter zur Vorhersage
        const path = [mine.pts[0], mine.pts[1], myHead.x, myHead.y, ...pts];
        const gap = Math.max(5, mine.r * 0.55);
        lead = [];
        let px = path[0];
        let py = path[1];
        for (let i = 2; i < path.length; i += 2) {
          const dx = path[i] - px;
          const dy = path[i + 1] - py;
          const dist = Math.hypot(dx, dy);
          if (dist < gap) continue;
          const n = Math.floor(dist / gap);
          for (let j = 1; j <= n; j++) lead.push(px + (dx * j) / n, py + (dy * j) / n);
          px = path[i];
          py = path[i + 1];
        }
        lead.reverse();
        // Paare wieder in x, y-Reihenfolge bringen (reverse hat sie vertauscht)
        for (let i = 0; i < lead.length; i += 2) [lead[i], lead[i + 1]] = [lead[i + 1], lead[i]];
        leadAngle = a;
        if (lead.length === 0) lead.push(x, y);
        lead[0] = x;
        lead[1] = y;
      }

      const focus = frame ? shown.get(frame.f) : undefined;
      if (focus) {
        const fx = focus === mine && lead ? lead[0] : focus.pts[0];
        const fy = focus === mine && lead ? lead[1] : focus.pts[1];
        const follow = focus === mine && lead ? 1 : Math.min(1, k * 1.6);
        cam.x += (fx - cam.x) * follow;
        cam.y += (fy - cam.y) * follow;
        const target = viewWidth(focus.r) * (W / H < 1 ? 0.7 : 1);
        cam.w += (target - cam.w) * Math.min(1, dt * 1.5);
      }
      const scale = W / cam.w;
      const toX = (x: number) => (x - cam.x) * scale + W / 2;
      const toY = (y: number) => (y - cam.y) * scale + H / 2;

      // Hintergrund: Waben-Punkte in der runden Arena
      g.fillStyle = '#05060a';
      g.fillRect(0, 0, W, H);
      g.save();
      g.beginPath();
      g.arc(toX(0), toY(0), v.radius * scale, 0, Math.PI * 2);
      g.clip();
      g.fillStyle = '#0c0f16';
      g.fillRect(0, 0, W, H);
      const stepW = 60;
      const halfH = (cam.w * H) / W / 2;
      const x0 = Math.floor((cam.x - cam.w / 2) / stepW) * stepW;
      const y0 = Math.floor((cam.y - halfH) / stepW) * stepW;
      g.fillStyle = 'rgba(163, 230, 53, 0.07)';
      for (let y = y0, row = 0; y <= cam.y + halfH + stepW; y += stepW, row++) {
        for (let x = x0 + (Math.floor(y / stepW) % 2 ? stepW / 2 : 0); x <= cam.x + cam.w / 2 + stepW; x += stepW) {
          g.beginPath();
          g.arc(toX(x), toY(y), Math.max(1, 3 * scale), 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();
      g.strokeStyle = 'rgba(255, 80, 90, 0.7)';
      g.lineWidth = Math.max(3, 14 * scale);
      g.shadowColor = '#ff5a5f';
      g.shadowBlur = 20;
      g.beginPath();
      g.arc(toX(0), toY(0), v.radius * scale, 0, Math.PI * 2);
      g.stroke();
      g.shadowBlur = 0;

      // Futter: leuchtende, leicht schwebende Punkte
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < food.length; i += 4) {
        const x = toX(food[i]);
        const y = toY(food[i + 1]);
        if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue;
        const val = food[i + 2];
        const rr = (3 + Math.sqrt(val) * 2.6) * scale * (0.85 + 0.15 * Math.sin(t * 3 + food[i] * 0.05));
        const col = FOOD_COLORS[food[i + 3] % FOOD_COLORS.length];
        g.globalAlpha = 0.22;
        g.fillStyle = col;
        g.beginPath();
        g.arc(x, y, rr * 2.2, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 0.95;
        g.beginPath();
        g.arc(x, y, rr, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      }
      g.globalCompositeOperation = 'source-over';

      // Schlangen: Kreise vom Schwanz zum Kopf, mit Streifen und Glanz
      const order = [...shown.entries()].sort((a, b) => (a[0] === v.meIndex ? 1 : b[0] === v.meIndex ? -1 : 0));
      for (const [idx, s] of order) {
        const info = v.snakes[idx];
        if (!info) continue;
        const r = s.r * scale;
        const own = idx === v.meIndex && lead;
        const pts = own ? [...lead!, ...s.pts] : s.pts;
        const dark = shade(info.color, -0.28);
        if (pts.length < 2) continue;
        if (s.boost) {
          g.shadowColor = info.color;
          g.shadowBlur = r * 2.2;
        }
        for (let i = pts.length - 2; i >= 0; i -= 2) {
          const x = toX(pts[i]);
          const y = toY(pts[i + 1]);
          if (x < -r * 2 || y < -r * 2 || x > W + r * 2 || y > H + r * 2) continue;
          const seg = i / 2;
          const stripe = Math.floor((seg + t * (s.boost ? 10 : 0)) / 3) % 2 === 0;
          g.fillStyle = stripe ? info.color : dark;
          g.beginPath();
          g.arc(x, y, r, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = 'rgba(255, 255, 255, 0.16)';
          g.beginPath();
          g.arc(x - r * 0.25, y - r * 0.3, r * 0.45, 0, Math.PI * 2);
          g.fill();
        }
        g.shadowBlur = 0;
        // Kopf mit Augen in Fahrtrichtung
        const hx = toX(pts[0]);
        const hy = toY(pts[1]);
        const a = own ? leadAngle : pts.length >= 4 ? Math.atan2(pts[1] - pts[3], pts[0] - pts[2]) : 0;
        for (const side of [-1, 1]) {
          const ex = hx + Math.cos(a) * r * 0.35 + Math.cos(a + Math.PI / 2) * side * r * 0.45;
          const ey = hy + Math.sin(a) * r * 0.35 + Math.sin(a + Math.PI / 2) * side * r * 0.45;
          g.fillStyle = '#fff';
          g.beginPath();
          g.arc(ex, ey, r * 0.32, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#0b0d12';
          g.beginPath();
          g.arc(ex + Math.cos(a) * r * 0.12, ey + Math.sin(a) * r * 0.12, r * 0.16, 0, Math.PI * 2);
          g.fill();
        }
        // Avatar und Name über dem Kopf
        const fs = Math.max(11, Math.min(22, r * 0.9));
        drawAvatar(g, info.avatar, hx, hy - r - fs * 2.3, fs * 2.4);
        g.font = `700 ${fs}px Inter, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = Math.max(2, fs * 0.2);
        g.strokeStyle = 'rgba(5, 6, 10, 0.8)';
        g.strokeText(info.name, hx, hy - r - fs * 0.8);
        g.fillStyle = idx === v.meIndex ? '#fff' : 'rgba(255,255,255,0.85)';
        g.fillText(info.name, hx, hy - r - fs * 0.8);
      }

      // Mini-Karte
      const mm = Math.min(W, H) * 0.2;
      const mx = W - mm / 2 - 14;
      const my = H - mm / 2 - 14;
      g.fillStyle = 'rgba(10, 11, 16, 0.65)';
      g.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(mx, my, mm / 2, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      if (frame?.map) {
        for (let i = 0; i < frame.map.length; i += 3) {
          const info = v.snakes[frame.map[i]];
          if (!info) continue;
          const me = frame.map[i] === v.meIndex;
          g.fillStyle = me ? '#fff' : info.color;
          g.beginPath();
          g.arc(mx + (frame.map[i + 1] / v.radius) * (mm / 2), my + (frame.map[i + 2] / v.radius) * (mm / 2), me ? 3.5 : 2.5, 0, Math.PI * 2);
          g.fill();
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      unsub();
      ro.disconnect();
    };
  }, [frames]);

  // Steuern: Richtung vom Kopf (Bildmitte) zum Zeiger. Klick/Leertaste = Schub.
  useEffect(() => {
    if (!playing) return;
    const cv = canvas.current!;
    let angle: number | null = null;
    let sentAngle = 99;
    let mouseBoost = false;
    let keyBoost = false;
    let sentBoost = false;
    const aim = (e: PointerEvent) => {
      // Finger steuern über den Joystick (siehe unten), nicht über die Position auf dem Feld
      if (e.pointerType === 'touch') return;
      const r = cv.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      if (Math.hypot(dx, dy) > 6) angle = Math.atan2(dy, dx);
      ctl.current.angle = angle;
      // Sofort schicken (höchstens alle 16 ms), nicht erst beim nächsten Intervall
      if (performance.now() - sentAt > 16) flush();
    };
    let sentAt = 0;
    const flush = () => {
      const boost = mouseBoost || keyBoost;
      ctl.current.boost = boost;
      const now = performance.now();
      // Richtung und Schub immer zusammen – und regelmässig wiederholt, weil
      // Eingaben unterwegs verloren gehen dürfen (sonst klemmt der Schub).
      const changed = (angle !== null && Math.abs(angle - sentAngle) > 0.01) || boost !== sentBoost;
      if (!changed && now - sentAt < 250) return;
      if (angle !== null) sentAngle = angle;
      if (boost && !sentBoost) sfx('whoosh', ID);
      sentBoost = boost;
      sentAt = now;
      send.current({ t: 'aim', a: angle === null ? null : Math.round(angle * 1000) / 1000, b: boost });
    };
    const id = setInterval(flush, 33);
    const down = (e: PointerEvent) => {
      aim(e);
      // Maus: Klick = Schub. Finger: ein zweiter Finger oder der Knopf gibt Schub.
      if (e.pointerType === 'mouse' || !e.isPrimary) mouseBoost = true;
      flush();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || !e.isPrimary) mouseBoost = false;
      flush();
    };
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      keyBoost = e.type === 'keydown';
      flush();
    };
    const blur = () => {
      mouseBoost = keyBoost = false;
      flush();
    };
    cv.addEventListener('pointermove', aim);
    cv.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', blur);
    const detachStick = attachTouchStick(cv, {
      onMove: (v) => {
        angle = v.angle;
        ctl.current.angle = angle;
        if (performance.now() - sentAt > 16) flush();
      },
    });
    const boostEvent = (e: Event) => {
      mouseBoost = (e as CustomEvent<boolean>).detail;
      flush();
    };
    window.addEventListener('sl-boost', boostEvent);
    return () => {
      clearInterval(id);
      detachStick();
      if (sentBoost) send.current({ t: 'aim', a: angle, b: false });
      cv.removeEventListener('pointermove', aim);
      cv.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', blur);
      window.removeEventListener('sl-boost', boostEvent);
    };
  }, [playing]);

  return (
    <div className="sl-arena" ref={wrap}>
      <canvas ref={canvas} className="sl-canvas" aria-label="Schlangen-Arena" />
    </div>
  );
}

function useHud(frames: GameViewProps['frames']) {
  const [f, setF] = useState<Frame | null>(() => frames.get());
  useEffect(() => {
    let pending: Frame | null = null;
    const unsub = frames.subscribe((x: Frame) => (pending = x));
    const id = setInterval(() => pending && setF(pending), 300);
    return () => {
      unsub();
      clearInterval(id);
    };
  }, [frames]);
  return f;
}

function View({ view, frames, input, me, room }: GameViewProps<SView>) {
  const isPlayer = view.meIndex >= 0;
  const playing = isPlayer && view.phase === 'play' && room.phase === 'playing';
  const hud = useHud(frames);
  const meInfo = view.snakes[view.meIndex];
  const mine = hud?.me;
  const ranked = [...view.snakes]
    .map((s, i) => ({ ...s, i, len: hud?.l?.[i] ?? s.len, alive: hud?.l ? (hud.l[i] ?? 0) > 0 : s.alive }))
    .sort((a, b) => Number(b.alive) - Number(a.alive) || b.len - a.len)
    .slice(0, 6);
  const respawnIn = mine && !mine.alive && hud ? Math.max(0, Math.ceil((mine.respawnAt - hud.t) / 1000)) : 0;
  const boostBtn = (on: boolean) => window.dispatchEvent(new CustomEvent('sl-boost', { detail: on }));

  return (
    <div className="sl">
      <div className="sl-stage">
        <Arena view={view} frames={frames} input={input} playing={playing} />
        <div className="sl-hud sl-board">
          <p className="meta">Am längsten</p>
          <ol>
            {ranked.map((s) => (
              <li key={s.id} className={s.i === view.meIndex ? 'me' : ''}>
                <span className="dot" style={{ background: s.color }} />
                <span className="n">{s.name}</span>
                <strong className="numeric">{s.alive ? s.len : '–'}</strong>
              </li>
            ))}
          </ol>
        </div>
        <div className="sl-hud sl-feed">
          {view.feed.slice(-3).map((f) => (
            <p key={f.id}>{f.text}</p>
          ))}
        </div>
        {isPlayer && mine && (
          <div className="sl-hud sl-len">
            <span className="meta">Länge</span>
            <strong className="numeric">{mine.alive ? mine.mass : 0}</strong>
            <span className="meta">Rekord {meInfo?.best ?? 0}</span>
          </div>
        )}
        {playing && (
          <button
            type="button"
            className={`sl-boost${mine?.canBoost ? ' ready' : ''}`}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              boostBtn(true);
            }}
            onPointerUp={() => boostBtn(false)}
            onPointerLeave={() => boostBtn(false)}
            aria-label="Schub"
          >
            Schub
          </button>
        )}
        {view.phase === 'countdown' && (
          <div className="sl-overlay">
            <h2>Bereit?</h2>
            <p className="muted">Maus oder Finger lenken · Klick, Leertaste oder «Schub» für Tempo</p>
          </div>
        )}
        {playing && mine && !mine.alive && (
          <div className="sl-overlay bad">
            <h2>Gecrasht!</h2>
            <p className="muted">Du tauchst in {respawnIn} s wieder auf.</p>
          </div>
        )}
      </div>
      {!isPlayer && <p className="muted">Du schaust zu. {me.name}, nächstes Spiel bist du dabei.</p>}
      {view.phase === 'over' && (
        <div className="sl-final">
          {[...view.snakes]
            .sort((a, b) => b.best - a.best)
            .map((s) => (
              <span key={s.id} className="badge">
                <Avatar name={s.name} color={s.color} avatar={s.avatar} size="sm" /> {s.name}: {s.best}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

function Cover() {
  return (
    <div className="sl-cover" aria-hidden="true">
      <svg viewBox="0 0 300 170" preserveAspectRatio="xMidYMid slice">
        <rect width="300" height="170" fill="#0c0f16" />
        {Array.from({ length: 15 }, (_, x) => Array.from({ length: 9 }, (_, y) => <circle key={`${x}-${y}`} cx={10 + x * 20 + (y % 2) * 10} cy={10 + y * 20} r="1.6" fill="rgb(163 230 53 / 0.12)" />))}
        <path className="sl-cover-snake" d="M20 140 C 70 150, 80 60, 130 80 S 200 150, 240 90" fill="none" stroke="#a3e635" strokeWidth="18" strokeLinecap="round" />
        <path d="M40 40 C 80 20, 110 50, 150 30" fill="none" stroke="#e879f9" strokeWidth="12" strokeLinecap="round" opacity="0.9" />
        <circle cx="240" cy="90" r="11" fill="#a3e635" />
        <circle cx="244" cy="86" r="4" fill="#fff" />
        <circle cx="245" cy="86" r="2" fill="#0b0d12" />
        {[[270, 60, '#ff6b70'], [200, 40, '#facc15'], [160, 140, '#2dd4bf'], [270, 140, '#60a5fa'], [100, 110, '#fb923c']].map(([x, y, c], i) => (
          <circle key={i} className="sl-cover-dot" cx={x as number} cy={y as number} r="5" fill={c as string} style={{ animationDelay: `${i * 0.3}s` }} />
        ))}
      </svg>
    </div>
  );
}

const module: GameClientModule = {
  id: ID,
  View,
  Cover,
  howTo: [
    'Deine Schlange folgt frei der Maus. Auf dem Handy: Daumen irgendwo aufs Feld legen und ziehen (Joystick), zweiter Finger oder «Schub» gibt Tempo.',
    'Leuchtende Punkte machen dich länger und dicker.',
    'Klick, Leertaste oder «Schub»: Tempo! Kostet Länge, die als Punkte hinten rausfällt.',
    'Kopf gegen eine andere Schlange oder den Rand: Du zerfällst zu Punkten und startest neu.',
    'Schneid den anderen den Weg ab. Es zählt die grösste Länge.',
  ],
  music: {
    main: { bpm: 116, root: 50, scale: 'dorian', chords: [0, 2, 3, 2], lead: 'sawtooth', pad: 'sine', bass: true, drums: 'groove', density: 0.3, seed: 90, level: 0.5 },
  },
  sfx: {
    eat: { wave: 'square', notes: [12, 19], step: 0.03, dur: 0.06, gain: 0.06, filter: 3500 },
  },
};

export default module;
