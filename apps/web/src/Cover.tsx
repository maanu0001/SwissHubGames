import type { GameMeta } from '@shared/game-sdk.ts';
import { GAME_CLIENTS } from '@games/client.ts';
import { Icon } from './ui.tsx';

interface Props {
  meta: GameMeta;
  issue: number;
  selected?: boolean;
  onSelect?: () => void;
  disabled?: boolean;
  playable?: boolean;
  playerCount?: number;
  /** «Sofort spielen» – nur für Spiele, die auch allein gehen. */
  onPlay?: () => void;
  busy?: boolean;
}

/** Magazin-Cover: Motiv des Spiels oben, Titel und Eckdaten unten. */
export function GameCover({ meta, issue, selected, onSelect, disabled, playable = true, onPlay, busy }: Props) {
  const client = GAME_CLIENTS[meta.id];
  const Art = client?.Cover;
  const content = (
    <>
      <div className="cover-art">
        {Art ? <Art /> : null}
        <div className="cover-masthead">
          <span>Ausgabe {String(issue).padStart(2, '0')}</span>
          <span>{meta.tags[0]}</span>
        </div>
      </div>
      <div className="cover-body">
        <h3 className="cover-title">{meta.name}</h3>
        <p className="cover-tagline">{meta.tagline}</p>
        <div className="cover-facts">
          <span className="badge">
            <Icon name="users" size={13} /> {meta.minPlayers === meta.maxPlayers ? meta.minPlayers : `${meta.minPlayers}–${meta.maxPlayers}`}
          </span>
          <span className="badge">
            <Icon name="clock" size={13} /> ca. {meta.durationMin} Min.
          </span>
          {!playable && <span className="badge badge-brand">Zu wenige Spieler</span>}
        </div>
        {onPlay && (
          <button type="button" className="btn btn-primary btn-sm cover-play" onClick={onPlay} disabled={busy}>
            <Icon name="play" size={14} /> Sofort spielen
          </button>
        )}
      </div>
      {selected && (
        <span className="cover-check" aria-hidden="true">
          <Icon name="check" size={16} stroke={2.4} />
        </span>
      )}
    </>
  );
  const style = { ['--accent' as string]: meta.accent };
  const className = `cover${selected ? ' selected' : ''}${playable ? '' : ' unplayable'}`;
  if (!onSelect) {
    return (
      <article className={className} style={style}>
        {content}
      </article>
    );
  }
  return (
    <button type="button" className={className} style={style} onClick={onSelect} disabled={disabled} aria-pressed={selected}>
      {content}
    </button>
  );
}
