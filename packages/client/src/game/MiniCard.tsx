// Kleine Karte für das Spielfeld: Bild (wenn vorhanden und eingeschaltet) oder kompakte gezeichnete Version.
import { getCard } from '@naruto-tcg/shared';
import { useState, type DragEvent, type MouseEvent } from 'react';

/** Kartenrückseite (hochgeladenes Bild); ohne Bilder wird die gezeichnete Rückseite genutzt. */
export const CARD_BACK = `${import.meta.env.BASE_URL}cards/card-back.png`;

export interface Badge {
  text: string;
  kind?: 'dmg' | 'buff' | 'info';
}

interface Props {
  cardId: string | null; // null = verdeckte Karte
  showImages: boolean;
  rested?: boolean;
  selected?: boolean;
  highlight?: boolean;
  dropTarget?: boolean;
  dimmed?: boolean;
  /** In diesem Zug beschworen und ohne Rush: leicht ausgegraut, weil er noch nicht angreifen kann */
  sick?: boolean;
  /** Verdeckte eigene Karte: halbdurchsichtig, pulsiert zu sichtbar */
  faceDown?: boolean;
  small?: boolean;
  badges?: Badge[];
  title?: string;
  onClick?: (e: MouseEvent) => void;
  onHover?: () => void;
  draggable?: boolean;
  onDragStart?: (e: DragEvent) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: DragEvent) => void;
  onDrop?: (e: DragEvent) => void;
}

export function MiniCard(p: Props) {
  const [broken, setBroken] = useState(false);
  const cls = [
    'mini',
    p.small && 'small',
    p.rested && 'rested',
    p.selected && 'selected',
    p.highlight && 'highlight',
    p.dropTarget && 'drop-target',
    p.dimmed && 'dimmed',
    p.sick && 'summon-sick',
    p.faceDown && 'face-down-own',
    (p.onClick || p.draggable) && 'clickable',
  ]
    .filter(Boolean)
    .join(' ');

  const common = {
    className: cls,
    onClick: p.onClick,
    onMouseEnter: p.onHover,
    draggable: p.draggable,
    onDragStart: p.onDragStart,
    onDragEnd: p.onDragEnd,
    onDragOver: p.onDragOver,
    onDrop: p.onDrop,
  };

  if (!p.cardId) {
    return (
      <div {...common} title={p.title ?? 'Face-down card'}>
        {p.showImages && !broken ? (
          <img className="back-img" src={CARD_BACK} alt="Card back" onError={() => setBroken(true)} draggable={false} />
        ) : (
          <div className="mini-back">
            <div className="swirl" />
          </div>
        )}
      </div>
    );
  }

  const card = getCard(p.cardId);
  const useImage = p.showImages && card.image && !broken;
  return (
    <div {...common} title={p.title ?? card.name}>
      {useImage ? (
        <img src={`${import.meta.env.BASE_URL}cards/${card.image}`} alt={card.name} onError={() => setBroken(true)} draggable={false} />
      ) : card.type === 'chakra' ? (
        <div className="mini-drawn chakra-face">
          <div className="swirl" />
          <div className="mini-name">CHAKRA</div>
        </div>
      ) : card.type === 'summon' ? (
        <div className="mini-drawn summon-face">
          <div className="mini-name">SUMMON</div>
        </div>
      ) : (
        <div className={`mini-drawn color-${card.color ?? 'none'}`}>
          <div className="mini-stats">
            {card.dmg !== undefined && <b>{card.dmg}</b>}
            <span>
              {card.pow !== undefined && <b>{card.pow}</b>}
              {card.hp !== undefined && <b className="hp">{card.hp}</b>}
            </span>
          </div>
          <div className="mini-name">{card.name}</div>
          <div className="mini-type">{card.type === 'ex_character' ? 'EX' : card.type === 'leader' ? 'LEADER' : ''}</div>
        </div>
      )}
      {p.badges && p.badges.length > 0 && (
        <div className="badges">
          {p.badges.map((b, i) => (
            <span key={i} className={`badge ${b.kind ?? 'info'}`}>
              {b.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
