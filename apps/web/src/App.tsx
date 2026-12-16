import { useStore } from './net.ts';
import { Home } from './Home.tsx';
import { Room } from './Room.tsx';

export function App() {
  const { room, notices, resuming } = useStore();
  return (
    <>
      {room ? <Room room={room} /> : resuming ? <Loading /> : <Home />}
      <div className="toasts" aria-live="polite">
        {notices.map((n) => (
          <div key={n.id} className={`toast ${n.tone}`}>
            {n.text}
          </div>
        ))}
      </div>
    </>
  );
}

function Loading() {
  return (
    <div className="home" style={{ display: 'grid', placeItems: 'center' }}>
      <div className="hero-veil" />
      <p className="meta" style={{ position: 'relative' }}>
        Verbinde mit deinem Raum …
      </p>
    </div>
  );
}
