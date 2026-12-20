// Fertige Test-Decks aus den bisher bekannten Karten, bis es einen Deckbuilder gibt.
import { DEFAULT_RULES } from './cards.ts';
import type { DeckList, RulesConfig } from './types.ts';

const expand = (counts: Record<string, number>) => Object.entries(counts).flatMap(([id, n]) => Array<string>(n).fill(id));

export interface PresetDeck {
  id: string;
  name: string;
  deck: DeckList;
}

export const PRESET_DECKS: PresetDeck[] = [
  {
    id: 'naruto-red',
    name: 'Naruto (Red)',
    deck: {
      leaderId: 'ST01-001',
      cardIds: expand({
        'N-004': 6, 'N-005': 3, 'N-006': 6, 'N-007': 6, 'N-008': 8,
        'N-009': 6, 'N-011': 8, 'PROMO-NARUTO': 4, 'PROMO-HINATA': 3,
      }),
    },
  },
  {
    id: 'sasuke-blue',
    name: 'Sasuke (Blue)',
    deck: {
      leaderId: 'ST02-001',
      cardIds: expand({
        'N-010': 8, 'N-013': 6, 'N-014': 3, 'N-015': 6, 'N-016': 6,
        'DEMO-OROCHIMARU': 5, 'N-019': 6, 'DEMO-SAKURA': 5, 'N-021': 5,
      }),
    },
  },
];

/**
 * Regeln für den Testbetrieb: Mit den bisher bekannten Karten lässt sich kein 50-Karten-Deck
 * mit höchstens 4 Kopien bauen, deshalb ist das Kopien-Limit aufgehoben.
 */
export const TESTMODE_RULES: RulesConfig = { ...DEFAULT_RULES, maxCopies: 50 };
