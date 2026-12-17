import type { ComponentType } from 'react';
import type { PlayerView, RoomView } from '../packages/shared/src/protocol.ts';

/** Was jede Spielansicht vom Kern bekommt. */
export interface GameViewProps<V = any> {
  /** Ergebnis von `view()` auf dem Server – nur für diesen Spieler. */
  view: V;
  room: RoomView;
  me: PlayerView;
  send: (action: unknown) => void;
}

export interface GameClientModule {
  id: string;
  /** Die Spielfläche. */
  View: ComponentType<GameViewProps>;
  /** Motiv für das Magazin-Cover. */
  Cover: ComponentType;
  /** Kurzregeln in der Lobby. */
  howTo: string[];
}
