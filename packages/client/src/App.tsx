// Einstieg: Menü (lokal/online spielen), Spielfeld und Kartenübersicht.
import { useState } from 'react';
import { CARDS, type DeckList } from '@naruto-tcg/shared';
import { CardView } from './CardView.tsx';
import { CardLightbox } from './CardLightbox.tsx';
import { Hero } from './Hero.tsx';
import { Lobby, type StartChoice } from './Lobby.tsx';
import { DeckBuilder } from './DeckBuilder.tsx';
import { allDecks } from './decks/storage.ts';
import { LocalGame } from './game/LocalGame.tsx';
import { OnlineGame } from './game/OnlineGame.tsx';

// Not-Aus für Bilder: mit VITE_SHOW_IMAGES=false (z. B. in einer .env-Datei) zeigt die ganze Seite
// nur noch selbst gezeichnete Karten.
const IMAGES_ALLOWED = import.meta.env.VITE_SHOW_IMAGES !== 'false';


export function App() {
  const [page, setPage] = useState<'play' | 'builder' | 'cards'>('play');
  const [decks, setDecks] = useState(allDecks);
  const deckById = (id: string): DeckList => (decks.find((d) => d.id === id) ?? decks[0]).deck;
  const [game, setGame] = useState<StartChoice | null>(null);
  const [showImages, setShowImages] = useState(IMAGES_ALLOWED);
  const [filter, setFilter] = useState<'all' | 'red' | 'blue' | 'green'>('all');
  const [zoom, setZoom] = useState<number | null>(null);
  const [heroZoom, setHeroZoom] = useState<number | null>(null);
  const leaders = CARDS.filter((c) => c.type === 'leader');

  if (game) {
    const leave = () => setGame(null);
    if (game.kind === 'local') {
      return <LocalGame decks={{ p1: deckById(game.p1), p2: deckById(game.p2) }} showImages={showImages} onLeave={leave} />;
    }
    return (
      <OnlineGame deck={deckById(game.deck)} joinCode={game.kind === 'join' ? game.code : null} showImages={showImages} onLeave={leave} />
    );
  }

  const shown = CARDS.filter((c) => filter === 'all' || c.color === filter);
  return (
    <main className={page === 'builder' ? 'wide' : ''}>
      <header className="top">
        <h1 className="brand">
          <img src={`${import.meta.env.BASE_URL}ntcg-logo.svg`} alt="NTCG – Naruto Card Game Simulator" />
        </h1>
        <p>
          Unofficial, non-commercial fan project. All rights to NARUTO and the NARUTO CARD GAME belong to their respective
          owners.
        </p>
        <nav className="filters">
          <button className={page === 'play' ? 'active' : ''} onClick={() => setPage('play')}>Play</button>
          <button className={page === 'builder' ? 'active' : ''} onClick={() => setPage('builder')}>Deck Builder</button>
          <button className={page === 'cards' ? 'active' : ''} onClick={() => setPage('cards')}>Cards</button>
          {IMAGES_ALLOWED && (
            <label className="toggle">
              <input type="checkbox" checked={showImages} onChange={(e) => setShowImages(e.target.checked)} />
              Show images
            </label>
          )}
        </nav>
      </header>

      {page === 'play' ? (
        <div className="play-layout">
          <Lobby onStart={setGame} decks={decks} onOpenBuilder={() => setPage('builder')} />
          <Hero showImages={showImages} onBuilder={() => setPage('builder')} onCard={(id) => setHeroZoom(leaders.findIndex((c) => c.id === id))} />
          {heroZoom !== null && <CardLightbox cards={leaders} index={heroZoom} showImages={showImages} onChange={setHeroZoom} onClose={() => setHeroZoom(null)} />}
        </div>
      ) : page === 'builder' ? (
        <DeckBuilder showImages={showImages} onDecksChanged={() => setDecks(allDecks())} />
      ) : (
        <>
          <div className="filters">
            {(['all', 'red', 'blue', 'green'] as const).map((f) => (
              <button key={f} className={filter === f ? 'active' : ''} onClick={() => { setFilter(f); setZoom(null); }}>
                {f === 'all' ? 'All' : f === 'red' ? 'Red' : f === 'blue' ? 'Blue' : 'Green'}
              </button>
            ))}
          </div>
          <section className="grid">
            {shown.map((c, i) => (
              <div key={c.id} className="grid-card" onClick={() => setZoom(i)} title="Click to enlarge">
                <CardView card={c} showImages={showImages} />
              </div>
            ))}
          </section>
          {zoom !== null && <CardLightbox cards={shown} index={zoom} showImages={showImages} onChange={setZoom} onClose={() => setZoom(null)} />}
        </>
      )}
    </main>
  );
}
