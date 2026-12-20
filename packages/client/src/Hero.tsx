// Startseite (rechte Spalte neben den Menüs): die drei Starter-Leader als Fächer. Der mittlere ist groß, alle paar Sekunden
// rückt der nächste nach vorne; ein Klick auf eine Seitenkarte holt sie sofort in die Mitte.
import { useEffect, useState } from 'react';
import { CARDS } from '@naruto-tcg/shared';
import { MiniCard } from './game/MiniCard.tsx';

const LEADERS = CARDS.filter((c) => c.type === 'leader');

export function Hero({ showImages, onBuilder, onCard }: { showImages: boolean; onBuilder: () => void; onCard: (id: string) => void }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const n = LEADERS.length;

  useEffect(() => {
    if (paused || n < 2) return;
    const t = window.setInterval(() => setActive((a) => (a + 1) % n), 4500);
    return () => window.clearInterval(t);
  }, [paused, n]);

  const leader = LEADERS[active];
  return (
    <section className="hero">
      <div className="hero-rays" />
      <div className="hero-head">
        <h2>Starter Leaders</h2>
        <button className="hero-link" onClick={onBuilder}>Build a deck →</button>
      </div>
      <div className="hero-stage" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
        <div className="hero-fan">
          {LEADERS.map((c, i) => {
            // Platz im Fächer: -1 links, 0 Mitte, 1 rechts (bei mehr Leadern weiter außen)
            let pos = (i - active + n) % n;
            if (pos > n / 2) pos -= n;
            return (
              <div
                key={c.id}
                className={`hero-card ${pos === 0 ? 'front' : ''}`}
                style={{ ['--pos' as string]: pos, zIndex: 10 - Math.abs(pos) }}
                onClick={() => (pos === 0 ? onCard(c.id) : setActive(i))}
                title={pos === 0 ? `${c.name} – click to view` : `Show ${c.name}`}
              >
                <MiniCard cardId={c.id} showImages={showImages} />
              </div>
            );
          })}
        </div>
        <div className="hero-caption">
          <span>Starter Leader</span> {leader.name}, {leader.id}
        </div>
        <div className="hero-dots">
          {LEADERS.map((c, i) => (
            <button key={c.id} className={i === active ? 'on' : ''} onClick={() => setActive(i)} aria-label={`Show ${c.name}`} />
          ))}
        </div>
      </div>
    </section>
  );
}
