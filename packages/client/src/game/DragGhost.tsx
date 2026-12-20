// Beim Ziehen folgt eine Kopie der Karte dem Mauszeiger (das Standard-Vorschaubild des Browsers wird ausgeblendet).
import { useEffect, useState } from 'react';
import { MiniCard } from './MiniCard.tsx';

/** Durchsichtiges 1×1-Bild, damit der Browser kein eigenes Vorschaubild zeigt. */
export const EMPTY_DRAG_IMAGE = (() => {
  if (typeof Image === 'undefined') return null;
  const img = new Image();
  img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  return img;
})();

export function DragGhost({ cardId, showImages, start }: { cardId: string; showImages: boolean; start: { x: number; y: number } }) {
  const [pos, setPos] = useState(start);
  useEffect(() => {
    // dragover feuert auf dem Element unter dem Mauszeiger, auch in Firefox mit gültigen Koordinaten.
    const move = (e: DragEvent) => {
      if (e.clientX || e.clientY) setPos({ x: e.clientX, y: e.clientY });
    };
    document.addEventListener('dragover', move);
    return () => document.removeEventListener('dragover', move);
  }, []);
  return (
    <div className="drag-ghost" style={{ left: pos.x, top: pos.y }}>
      <MiniCard cardId={cardId} showImages={showImages} />
    </div>
  );
}
