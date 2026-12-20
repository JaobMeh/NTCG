// Startmenü: Deck wählen und lokal oder online spielen.
import { useState } from 'react';
import { getCard } from '@naruto-tcg/shared';

// Auf GitHub Pages gibt es keinen Spielserver (außer er ist über VITE_SERVER_URL eingetragen).
const NO_SERVER = location.hostname.endsWith('github.io') && !import.meta.env.VITE_SERVER_URL;
import type { NamedDeck } from './decks/storage.ts';

export type StartChoice =
  | { kind: 'local'; p1: string; p2: string }
  | { kind: 'create'; deck: string }
  | { kind: 'join'; deck: string; code: string };

function DeckSelect({ value, onChange, label, decks }: { value: string; onChange: (v: string) => void; label: string; decks: NamedDeck[] }) {
  return (
    <label className="deck-select">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {decks.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name} – Leader {getCard(d.deck.leaderId).name}
            {d.preset ? ' (preset)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Lobby({ onStart, decks, onOpenBuilder }: { onStart: (c: StartChoice) => void; decks: NamedDeck[]; onOpenBuilder: () => void }) {
  const [p1, setP1] = useState(decks[0].id);
  const [p2, setP2] = useState(decks[1]?.id ?? decks[0].id);
  const [online, setOnline] = useState(decks[0].id);
  const [code, setCode] = useState('');

  return (
    <div className="lobby" id="lobby">
      <section className="lobby-card">
        <h2>Local game</h2>
        <p>Both players on this screen. The view switches automatically to whoever has to act. Great for testing.</p>
        <DeckSelect decks={decks} label="Player 1" value={p1} onChange={setP1} />
        <DeckSelect decks={decks} label="Player 2" value={p2} onChange={setP2} />
        <button onClick={() => onStart({ kind: 'local', p1, p2 })}>Start local game</button>
        <button className="secondary" onClick={onOpenBuilder}>Build your own deck →</button>
      </section>

      <section className="lobby-card">
        <h2>Online game</h2>
        {NO_SERVER ? (
          <p className="notice">Online play needs the NTCG game server, which this version of the site (GitHub Pages) doesn't have yet. Local games and the Deck Builder work.</p>
        ) : (
          <p>Play someone else with a room code. The server has to be running (<code>npm run dev</code>).</p>
        )}
        <DeckSelect decks={decks} label="Your deck" value={online} onChange={setOnline} />
        <button disabled={NO_SERVER} onClick={() => onStart({ kind: 'create', deck: online })}>Create room</button>
        <div className="join-row">
          <input placeholder="Room code" value={code} maxLength={5} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <button disabled={NO_SERVER || code.length !== 5} onClick={() => onStart({ kind: 'join', deck: online, code })}>
            Join room
          </button>
        </div>
      </section>

      <section className="lobby-card rules">
        <h2>Quick rules</h2>
        <ul>
          <li>Goal: reduce your opponent's Leader to 0 Life (a player whose deck reaches 0 cards also loses).</li>
          <li>Turn: Start → Refresh → Draw → Main → End. Turn 1: first player draws 1, the second player 2, afterwards 2 per turn.</li>
          <li>Main Phase: play cards and attack in any order. Summon 1 Character with your Summon Card, set Supports face-down (max 5), use Leader abilities.</li>
          <li>Attacking: no attacks on either player's first turn. Characters can only be attacked while rested. DMG hits Leaders, POW hits Characters; damage on Characters is removed at the end of the turn.</li>
          <li>Supports cost Chakra. Chakra only comes back with your Leader's Recovery (from your second turn on).</li>
          <li>Support Cut-in: after an attack, an activated effect or a summon, players take turns adding Supports to the chain; it resolves last to first.</li>
        </ul>
        <h3>Controls</h3>
        <ul>
          <li>Click one of your cards to open its actions next to the cursor.</li>
          <li>Drag cards: from hand to the Character or Support Area, or an attacker onto a target.</li>
          <li>Hover a card to see it large on the left. Esc cancels.</li>
        </ul>
      </section>
    </div>
  );
}
