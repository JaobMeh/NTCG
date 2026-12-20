// Große Kartenansicht für den Tab "Cards": Pfeile (oder Pfeiltasten) blättern, Esc oder Klick daneben schließt.
import { useEffect } from 'react';
import type { CardDef } from '@naruto-tcg/shared';
import { CardView } from './CardView.tsx';

export function CardLightbox({
  cards,
  index,
  showImages,
  onChange,
  onClose,
}: {
  cards: CardDef[];
  index: number;
  showImages: boolean;
  onChange: (i: number) => void;
  onClose: () => void;
}) {
  const n = cards.length;
  const prev = () => onChange((index - 1 + n) % n);
  const next = () => onChange((index + 1) % n);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const card = cards[index];
  if (!card) return null;
  return (
    <div className="lightbox" onClick={onClose} role="dialog" aria-label={card.name}>
      <button className="lightbox-arrow left" onClick={(e) => { e.stopPropagation(); prev(); }} aria-label="Previous card" disabled={n < 2}>
        ‹
      </button>
      <div className="lightbox-card" onClick={(e) => e.stopPropagation()}>
        <CardView card={card} showImages={showImages} />
        <div className="lightbox-info">
          <b>{card.name}</b> · {card.id} · {index + 1} / {n}
        </div>
      </div>
      <button className="lightbox-arrow right" onClick={(e) => { e.stopPropagation(); next(); }} aria-label="Next card" disabled={n < 2}>
        ›
      </button>
      <button className="lightbox-close" onClick={onClose} aria-label="Close">
        ×
      </button>
    </div>
  );
}
