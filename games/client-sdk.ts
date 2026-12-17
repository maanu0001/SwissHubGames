import type { ComponentType } from 'react';
import type { PlayerView, RoomView } from '../packages/shared/src/protocol.ts';
import type { MusicSpec, SfxSpec } from './sound.ts';

/** Echtzeit-Daten vom Server (siehe `frame` im GameModule). */
export interface FrameSource<F = any> {
  /** Letzter Frame oder `null`. */
  get(): F | null;
  /** Ruft `cb` bei jedem neuen Frame auf. Gibt die Abmeldung zurück. */
  subscribe(cb: (frame: F) => void): () => void;
}

/** Was jede Spielansicht vom Kern bekommt. */
export interface GameViewProps<V = any> {
  /** Ergebnis von `view()` auf dem Server – nur für diesen Spieler. */
  view: V;
  room: RoomView;
  me: PlayerView;
  send: (action: unknown) => void;
  /** Häufige Eingaben für Echtzeit-Spiele (Steuern, Zeichnen). */
  input: (input: unknown) => void;
  frames: FrameSource;
}

export interface GameClientModule {
  id: string;
  /** Die Spielfläche. */
  View: ComponentType<GameViewProps>;
  /** Motiv für das Magazin-Cover. */
  Cover: ComponentType;
  /** Kurzregeln in der Lobby. */
  howTo: string[];
  /**
   * Hintergrundmusik je Stimmung (z. B. `main`, `night`). Ohne eigene
   * Audiodatei erzeugt der Browser sie aus diesem Rezept. Eigene Musik:
   * `games/<id>/sounds/music-<stimmung>.mp3` ablegen (siehe README).
   */
  music?: Record<string, MusicSpec>;
  /** Spieleigene Effekte. Eigene Datei: `games/<id>/sounds/<name>.mp3`. */
  sfx?: Record<string, SfxSpec>;
  /** Welche Stimmung gerade läuft (Standard `main`), z. B. Nacht/Tag. */
  musicTrack?: (view: any) => string;
}
