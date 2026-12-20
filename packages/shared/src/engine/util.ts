// Hilfsfunktionen, die Engine und Effekt-System gemeinsam nutzen.
import { getCard } from '../cards.ts';
import type { CardInstance, GameState, PlayerId } from '../types.ts';

export class GameError extends Error {}

export const other = (p: PlayerId): PlayerId => (p === 'p1' ? 'p2' : 'p1');

export function log(state: GameState, line: string): void {
  state.log.push(line);
}

export type Zone = 'leader' | 'hand' | 'deck' | 'field' | 'support' | 'trash' | 'exclusion';

export interface Located {
  inst: CardInstance;
  owner: PlayerId;
  zone: Zone;
}

/** Sucht eine Karte anhand ihrer uid in allen Zonen beider Spieler. */
export function locate(state: GameState, uid: string): Located | null {
  for (const owner of ['p1', 'p2'] as const) {
    const ps = state.players[owner];
    if (ps.leader.uid === uid) return { inst: ps.leader, owner, zone: 'leader' };
    for (const zone of ['hand', 'deck', 'field', 'support', 'trash', 'exclusion'] as const) {
      const inst = ps[zone].find((c) => c.uid === uid);
      if (inst) return { inst, owner, zone };
    }
  }
  return null;
}

export function cardName(state: GameState, uid: string): string {
  const loc = locate(state, uid);
  return loc ? getCard(loc.inst.cardId).name : uid;
}

function removeFromZone(state: GameState, loc: Located): void {
  if (loc.zone === 'leader') throw new GameError('A Leader cannot leave its area.');
  const zone = state.players[loc.owner][loc.zone];
  zone.splice(zone.indexOf(loc.inst), 1);
}

function resetInstance(state: GameState, inst: CardInstance): void {
  inst.damage = 0;
  inst.rested = false;
  inst.faceDown = false;
  inst.summonedTurn = null;
  state.modifiers = state.modifiers.filter((m) => m.uid !== inst.uid);
  state.flags = state.flags.filter((f) => f.uid !== inst.uid);
}

/** Verschiebt eine Karte (außer Leader) in eine andere Zone ihres Besitzers. */
export function moveCard(state: GameState, uid: string, to: 'hand' | 'trash' | 'deck_top' | 'field' | 'exclusion'): void {
  const loc = locate(state, uid);
  if (!loc) throw new GameError(`Card ${uid} not found.`);
  removeFromZone(state, loc);
  const ps = state.players[loc.owner];
  if (to === 'field') {
    loc.inst.faceDown = false;
    loc.inst.rested = false;
    loc.inst.damage = 0;
    loc.inst.summonedTurn = state.turn;
    ps.field.push(loc.inst);
    return;
  }
  resetInstance(state, loc.inst);
  if (to === 'deck_top') ps.deck.unshift(loc.inst);
  else ps[to].push(loc.inst);
}

export function ko(state: GameState, uid: string): void {
  log(state, `${cardName(state, uid)} is K.O.'d.`);
  moveCard(state, uid, 'trash');
}

// ---------- Werte, Schlüsselwörter, Markierungen ----------

export function getStat(state: GameState, inst: CardInstance, stat: 'pow' | 'dmg'): number {
  const base = getCard(inst.cardId)[stat] ?? 0;
  const bonus = state.modifiers
    .filter((m) => m.uid === inst.uid && m.stat === stat && m.untilTurn >= state.turn)
    .reduce((sum, m) => sum + m.amount, 0);
  return base + bonus;
}

export function hasFlag(state: GameState, uid: string, flag: string): boolean {
  return state.flags.some((f) => f.uid === uid && f.flag === flag && f.untilTurn >= state.turn);
}

export function hasRush(state: GameState, inst: CardInstance, owner: PlayerId): boolean {
  const card = getCard(inst.cardId);
  if (hasFlag(state, inst.uid, 'rush')) return true;
  if (hasFlag(state, inst.uid, 'effects_negated')) return false; // eigene Fähigkeiten negiert (EX-Naruto)
  if (card.keywords?.includes('rush')) return true;
  // Dauerhafte Fähigkeiten wie bei Minato: "Your Turn: mit 10+ Power bekommt er Rush".
  return (card.skills ?? []).some(
    (s) =>
      s.trigger === 'continuous' &&
      (s.timing !== 'your_turn' || state.activePlayer === owner) &&
      (s.effects ?? []).some((e) => {
        if (e.do !== 'grant_keyword' || e.keyword !== 'rush') return false;
        const cond = e.condition as { selfMinPow?: number } | undefined;
        return !cond?.selfMinPow || getStat(state, inst, 'pow') >= cond.selfMinPow;
      }),
  );
}

export function faceUpChakra(state: GameState, player: PlayerId): number {
  return state.players[player].chakra.filter((c) => c.faceUp).length;
}

/** Bezahlt Chakra, indem die Karten verdeckt umgedreht werden. */
export function payChakra(state: GameState, player: PlayerId, amount: number): void {
  if (faceUpChakra(state, player) < amount) throw new GameError(`You need ${amount} face-up Chakra for this.`);
  let left = amount;
  for (const c of state.players[player].chakra) {
    if (left === 0) break;
    if (c.faceUp) {
      c.faceUp = false;
      left--;
    }
  }
}

/** Ein Spieler verliert sofort (z. B. weil er nicht mehr ziehen kann). */
export function loseGame(state: GameState, loser: PlayerId, reason: string): void {
  if (state.phase === 'gameOver') return;
  state.winner = other(loser);
  state.phase = 'gameOver';
  state.pending = null;
  state.stack = [];
  state.flow = [];
  log(state, `${loser} loses: ${reason}. ${other(loser)} wins!`);
}

export function checkWinner(state: GameState): void {
  if (state.phase === 'gameOver') return;
  for (const p of ['p1', 'p2'] as const) {
    if (state.rules.loseOnEmptyDeck && state.players[p].deck.length === 0) {
      loseGame(state, p, 'their deck reached 0 cards');
      return;
    }
    if (state.players[p].life <= 0) {
      state.players[p].life = 0;
      state.winner = other(p);
      state.phase = 'gameOver';
      state.pending = null;
      state.stack = [];
      state.flow = [];
      log(state, `${other(p)} wins!`);
      return;
    }
  }
}
