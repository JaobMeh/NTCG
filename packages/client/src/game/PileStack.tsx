// Ein Kartenstapel in 3D-Optik (Deck, Trash). Wie im echten Leben zeigt die Höhe des Stapels,
// wie viele Karten noch darin liegen: pro 3 Karten eine sichtbare Schicht (höchstens 17).
import type { MouseEvent } from 'react';
import { MiniCard } from './MiniCard.tsx';

interface Props {
  count: number;
  topCardId: string | null; // null = Kartenrücken oben
  showImages: boolean;
  title: string;
  onClick?: (e: MouseEvent) => void;
  onHover?: () => void;
  /** Volle Kartengröße statt klein (z. B. Trash). */
  big?: boolean;
}

export function PileStack({ count, topCardId, showImages, title, onClick, onHover, big }: Props) {
  if (count === 0) return <div className={`slot-empty ${big ? '' : 'small'}`} title={title} />;
  const layers = Math.min(17, Math.max(1, Math.ceil(count / 3)));
  return (
    <div className={`pile3d ${big ? 'big' : ''}`} title={title} onClick={onClick} onMouseEnter={onHover} style={{ ['--layers' as string]: layers }}>
      {Array.from({ length: layers - 1 }, (_, i) => (
        <div key={i} className="pile3d-layer" style={{ ['--i' as string]: i }} />
      ))}
      <div className="pile3d-top" style={{ ['--i' as string]: layers - 1 }}>
        <MiniCard cardId={topCardId} showImages={showImages} small={!big} onClick={onClick} />
      </div>
      <span className="pile3d-count">{count}</span>
    </div>
  );
}
