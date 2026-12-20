import { getCard, CARD_DB, resolveCardId } from '../cards.ts';
import type { DeckList, RulesConfig } from '../types.ts';

/** Prüft eine Deckliste und gibt alle Fehler zurück (leere Liste = gültig). */
export function validateDeck(deck: DeckList, rules: RulesConfig): string[] {
  const errors: string[] = [];
  const leader = CARD_DB[resolveCardId(deck.leaderId)];
  if (!leader) return [`Unknown Leader: ${deck.leaderId}`];
  if (leader.type !== 'leader') errors.push(`${leader.name} (${leader.id}) is not a Leader.`);

  if (deck.cardIds.length !== rules.deckSize) {
    errors.push(`The deck needs exactly ${rules.deckSize} cards but has ${deck.cardIds.length}.`);
  }

  for (const id of new Set(deck.cardIds)) {
    const card = CARD_DB[resolveCardId(id)];
    if (!card) {
      errors.push(`Unknown card: ${id}`);
      continue;
    }
    if (card.type !== 'character' && card.type !== 'ex_character') {
      errors.push(`${card.name} (${id}) cannot be in the deck (only Characters and EX Characters).`);
    }
    if (card.color !== leader.color) {
      errors.push(`${card.name} (${id}) does not match the Leader's color.`);
    }
  }
  const counts = new Map<string, number>();
  for (const id of deck.cardIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const [id, n] of counts) {
    if (n > rules.maxCopies) {
      errors.push(`${CARD_DB[resolveCardId(id)]?.name ?? id} (${id}) is in the deck ${n} times, max ${rules.maxCopies} allowed.`);
    }
  }
  return errors;
}

export function isEx(cardId: string): boolean {
  return getCard(cardId).type === 'ex_character';
}
