// Sicht eines Spielers auf die Partie: Was der Gegner verdeckt hat, bleibt verborgen.
// Wird vom Server (Online-Modus) und vom Client (lokaler Modus) gleichermaßen genutzt.
import type { CardInstance, GameState, PlayerId, PlayerState } from './types.ts';

export interface HiddenCard {
  uid: string;
  hidden: true;
}
export type VisibleCard = CardInstance | HiddenCard;

export const isHidden = (c: VisibleCard): c is HiddenCard => 'hidden' in c;

export interface PlayerView extends Omit<PlayerState, 'deck' | 'hand' | 'support'> {
  /** Anzahl Karten im Deck. */
  deck: number;
  hand: VisibleCard[];
  support: VisibleCard[];
}

export interface GameView extends Omit<GameState, 'players' | 'stack' | 'flow' | 'rngState'> {
  me: PlayerId;
  players: Record<PlayerId, PlayerView>;
}

export function createView(state: GameState, me: PlayerId): GameView {
  const hide = (c: CardInstance): HiddenCard => ({ uid: c.uid, hidden: true });
  const playerView = (ps: PlayerState, mine: boolean): PlayerView => ({
    ...structuredClone(ps),
    deck: ps.deck.length,
    hand: mine ? structuredClone(ps.hand) : ps.hand.map(hide),
    support: ps.support.map((c) => (mine || !c.faceDown ? structuredClone(c) : hide(c))),
  });
  const { stack: _stack, flow: _flow, rngState: _rng, players, ...rest } = state;
  const opp: PlayerId = me === 'p1' ? 'p2' : 'p1';
  // Abfragen an den Gegner ohne Optionen zeigen (sonst verraten sie, welche verdeckten Supports passen).
  const pending = state.pending && state.pending.player !== me ? { ...state.pending, options: [] } : state.pending;
  return {
    ...structuredClone(rest),
    pending: structuredClone(pending),
    me,
    players: {
      [me]: playerView(players[me], true),
      [opp]: playerView(players[opp], false),
    } as Record<PlayerId, PlayerView>,
  };
}

/** Wer muss gerade handeln? (Für die Anzeige und den lokalen Modus.) */
export function whoActs(state: Pick<GameState, 'pending' | 'phase' | 'firstPlayer' | 'activePlayer'> & { players: Record<PlayerId, { mulliganDone: boolean }> }): PlayerId {
  if (state.pending) return state.pending.player;
  if (state.phase === 'mulligan') {
    // Zuerst entscheidet der zweite Spieler, danach (falls erlaubt) der Startspieler.
    const second: PlayerId = state.firstPlayer === 'p1' ? 'p2' : 'p1';
    return state.players[second].mulliganDone ? state.firstPlayer : second;
  }
  return state.activePlayer;
}
