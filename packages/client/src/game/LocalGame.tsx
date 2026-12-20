// Lokaler Modus: Beide Spieler an einem Bildschirm. Die Engine läuft direkt im Browser,
// die Ansicht wechselt automatisch zu dem Spieler, der gerade handeln muss.
import { useState } from 'react';
import { TESTMODE_RULES, createGame, createView, tryAction, whoActs, type DeckList, type GameState } from '@naruto-tcg/shared';
import { Board } from './Board.tsx';
import type { PlayerAction } from './helpers.ts';

const NAMES = { p1: 'Player 1', p2: 'Player 2' } as const;

function newGame(decks: { p1: DeckList; p2: DeckList }): GameState {
  return createGame({
    decks,
    rules: TESTMODE_RULES,
    seed: Math.floor(Math.random() * 2 ** 31),
    firstPlayer: Math.random() < 0.5 ? 'p1' : 'p2',
  });
}

export function LocalGame({ decks, showImages, onLeave }: { decks: { p1: DeckList; p2: DeckList }; showImages: boolean; onLeave: () => void }) {
  const [state, setState] = useState<GameState>(() => newGame(decks));
  const [error, setError] = useState<string | null>(null);
  const me = whoActs(state);

  function act(a: PlayerAction) {
    const result = tryAction(state, { ...a, player: me } as Parameters<typeof tryAction>[1]);
    if (result.ok) {
      setState(result.state);
      setError(null);
    } else setError(result.error);
  }

  return (
    <Board
      view={createView(state, me)}
      names={NAMES}
      act={act}
      error={error}
      onDismissError={() => setError(null)}
      showImages={showImages}
      onLeave={onLeave}
      onRestart={() => {
        setState(newGame(decks));
        setError(null);
      }}
      localMode
    />
  );
}
