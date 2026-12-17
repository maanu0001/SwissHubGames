import { useEffect, useState, type ReactNode } from 'react';
import { useServerNow } from './net.ts';
import { sfx } from '@games/sound.ts';

const PATHS = {
  copy: 'M9 9h10v10H9zM5 15V5h10',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6L6 18',
  crown: 'M4 18h16M5 15l-1-8 5 4 3-6 3 6 5-4-1 8z',
  users: 'M16 20v-1.5a3.5 3.5 0 00-3.5-3.5h-5A3.5 3.5 0 004 18.5V20M10 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM20 20v-1.5a3.5 3.5 0 00-2.5-3.35M15.5 4.15a3.5 3.5 0 010 6.7',
  chat: 'M20 14.5a2 2 0 01-2 2H8l-4 3.5V6a2 2 0 012-2h12a2 2 0 012 2z',
  play: 'M7 5l12 7-12 7z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  logout: 'M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 16l-4-4 4-4M6 12h10',
  more: 'M12 6.5h.01M12 12h.01M12 17.5h.01',
  send: 'M5 12l14-7-5 14-2.5-5.5z',
  clock: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  minus: 'M6 12h12',
  plus: 'M12 6v12M6 12h12',
  trophy: 'M8 4h8v5a4 4 0 01-8 0zM8 6H5a3 3 0 003 4M16 6h3a3 3 0 01-3 4M12 13v4M8.5 20h7M10 17h4v3h-4z',
  stop: 'M6 6h12v12H6z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  link: 'M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  moon: 'M20 14.5A8 8 0 119.5 4a6.5 6.5 0 0010.5 10.5z',
  sun: 'M12 4V2.5M12 21.5V20M4 12H2.5M21.5 12H20M6.3 6.3L5.2 5.2M18.8 18.8l-1.1-1.1M6.3 17.7l-1.1 1.1M18.8 5.2l-1.1 1.1M12 16.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9z',
  volume: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11',
  mute: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5',
  palette: 'M12 3a9 9 0 100 18c1 0 1.5-.8 1.5-1.6 0-1.2-1-1.4-1-2.4 0-.9.7-1.5 1.6-1.5H16a5 5 0 005-5C21 6.5 17 3 12 3zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01',
  rejoin: 'M4 12a8 8 0 0113.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 01-13.7 5.6L4 15.3M4 20v-4.7h4.7',
  skull: 'M12 3a7.5 7.5 0 00-4.5 13.5V20h9v-3.5A7.5 7.5 0 0012 3zM9.5 12.5h.01M14.5 12.5h.01M10.5 20v-2M13.5 20v-2',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, stroke = 1.8 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export { Avatar, Confetti, CountUp } from '@games/ui-kit.tsx';

export function Logo({ sub }: { sub?: string }) {
  return (
    <a className="brand" href="/" aria-label="SwissHub Games – Start">
      <img src="/brand/swisshub-logo-128.png" alt="" width={36} height={36} />
      <span>
        <span className="brand-name">SwissHub</span>
        <span className="brand-sub">{sub ?? 'Games'}</span>
      </span>
    </a>
  );
}

/** Countdown-Ring, synchron zur Serveruhr. */
export function Timer({ deadline, total }: { deadline: number | null; total?: number }) {
  const now = useServerNow(200);
  const [span, setSpan] = useState<number | null>(null);
  useEffect(() => {
    if (deadline) setSpan(total ?? Math.max(1000, deadline - now));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline, total]);
  const left = deadline ? Math.max(0, deadline - now) : 0;
  const secs = Math.ceil(left / 1000);
  // Die letzten fünf Sekunden ticken hörbar.
  useEffect(() => {
    if (deadline && secs > 0 && secs <= 5) sfx(secs <= 3 ? 'urgent' : 'tick');
  }, [secs, deadline]);
  if (!deadline) return null;
  const ratio = span ? Math.min(1, left / span) : 0;
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <div className={`timer${secs <= 10 ? ' urgent' : ''}`} role="timer" aria-label={`${secs} Sekunden`}>
      <svg viewBox="0 0 48 48">
        <circle className="track" cx="24" cy="24" r={r} fill="none" strokeWidth="3.5" />
        <circle className="bar" cx="24" cy="24" r={r} fill="none" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - ratio)} />
      </svg>
      <span>{secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : secs}</span>
    </div>
  );
}

export function Panel({ children, className = '', edge = false, as: Tag = 'section', ...rest }: { children: ReactNode; className?: string; edge?: boolean; as?: 'section' | 'div' | 'aside'; [k: string]: unknown }) {
  return (
    <Tag className={`panel${edge ? ' edge-top' : ''} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

/** Hält den Bildschirm während eines Spiels wach. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch {
        /* nicht erlaubt – egal */
      }
      if (cancelled) lock?.release();
    };
    request();
    const onVisible = () => document.visibilityState === 'visible' && request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => {});
    };
  }, [active]);
}
