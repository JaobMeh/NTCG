// Fenster in der Bildschirmmitte, das man an der Titelleiste verschieben kann.
import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// Die zuletzt gewählte Position bleibt für die nächsten Fenster erhalten.
let lastOffset = { x: 0, y: 0 };

export function FloatingDialog({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  // offset = Verschiebung gegenüber der Mitte in Pixeln
  const [offset, setOffsetState] = useState(lastOffset);
  const setOffset = (o: { x: number; y: number }) => {
    lastOffset = o;
    setOffsetState(o);
  };
  const start = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);

  function onDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { px: e.clientX, py: e.clientY, ox: offset.x, oy: offset.y };
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s) return;
    // Im Fenster halten: höchstens bis kurz vor den Rand
    const maxX = window.innerWidth / 2 - 60;
    const maxY = window.innerHeight / 2 - 30;
    setOffset({
      x: Math.max(-maxX, Math.min(maxX, s.ox + e.clientX - s.px)),
      y: Math.max(-maxY, Math.min(maxY, s.oy + e.clientY - s.py)),
    });
  }
  function onUp() {
    start.current = null;
  }

  return createPortal(
    <div
      className={`floating-dialog ${wide ? 'wide' : ''}`}
      role="dialog"
      aria-label={title}
      style={{ transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))` }}
    >
      <div className="floating-dialog-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={() => setOffset({ x: 0, y: 0 })} title="Drag to move, double-click to re-center">
        <span className="grip">⠿</span>
        {title}
      </div>
      <div className="floating-dialog-body">{children}</div>
    </div>,
    document.body,
  );
}
