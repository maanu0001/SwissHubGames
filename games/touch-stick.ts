/**
 * Virtueller Joystick für Finger (Fondue.io, Schlängle).
 *
 * Wo der Daumen aufsetzt, ist die Mitte – ziehen gibt Richtung und Stärke.
 * So deckt der Finger nie die eigene Figur ab, und man muss nicht auf eine
 * bestimmte Stelle tippen. Maus und Stift laufen weiter über die normale
 * Zeiger-Steuerung; nur `pointerType === 'touch'` geht hierher.
 */
export interface StickVector {
  /** -1 … 1, auf Länge 1 begrenzt */
  x: number;
  y: number;
  /** 0 … 1 */
  len: number;
  angle: number;
}

interface Options {
  /** Radius in CSS-Pixeln, bei dem der Stick voll ausgelenkt ist */
  radius?: number;
  onMove: (v: StickVector) => void;
  onStart?: () => void;
  onEnd?: () => void;
}

/** Hängt den Stick an ein Element (meist die Canvas). Gibt eine Aufräum-Funktion zurück. */
export function attachTouchStick(target: HTMLElement, { radius = 58, onMove, onStart, onEnd }: Options): () => void {
  const host = target.parentElement ?? target;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  const base = document.createElement('div');
  base.className = 'touch-stick';
  base.setAttribute('aria-hidden', 'true');
  base.style.setProperty('--r', `${radius}px`);
  const knob = document.createElement('div');
  knob.className = 'touch-stick-knob';
  base.appendChild(knob);
  host.appendChild(base);

  let id: number | null = null;
  let ox = 0;
  let oy = 0;

  const local = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || id !== null) return;
    id = e.pointerId;
    const p = local(e);
    ox = p.x;
    oy = p.y;
    base.style.left = `${ox}px`;
    base.style.top = `${oy}px`;
    knob.style.transform = 'translate(-50%, -50%)';
    base.classList.add('on');
    target.setPointerCapture?.(e.pointerId);
    onStart?.();
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    e.preventDefault();
    const p = local(e);
    let dx = p.x - ox;
    let dy = p.y - oy;
    const d = Math.hypot(dx, dy);
    // Weit gezogen? Die Mitte wandert mit, damit Richtungswechsel kurz bleiben.
    if (d > radius * 1.6) {
      const k = (d - radius * 1.6) / d;
      ox += dx * k;
      oy += dy * k;
      base.style.left = `${ox}px`;
      base.style.top = `${oy}px`;
      dx = p.x - ox;
      dy = p.y - oy;
    }
    const len = Math.min(1, Math.hypot(dx, dy) / radius);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * len * radius;
    const ky = Math.sin(angle) * len * radius;
    knob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
    if (Math.hypot(dx, dy) < 4) return;
    onMove({ x: Math.cos(angle) * len, y: Math.sin(angle) * len, len, angle });
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = null;
    base.classList.remove('on');
    onEnd?.();
  };

  target.addEventListener('pointerdown', down);
  target.addEventListener('pointermove', move, { passive: false });
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  return () => {
    target.removeEventListener('pointerdown', down);
    target.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    base.remove();
  };
}
