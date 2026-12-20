import data from './cards.json';
import type { CardDef, RulesConfig } from './types.ts';

export const CARDS: CardDef[] = data.cards as CardDef[];

export const CARD_DB: Record<string, CardDef> = Object.fromEntries(CARDS.map((c) => [c.id, c]));

/** Alte Karten-IDs, die durch neuere Fassungen ersetzt wurden (z. B. in gespeicherten Decks). */
export const CARD_ALIASES: Record<string, string> = { 'N-001': 'ST01-001', 'N-012': 'ST02-001' };

export function resolveCardId(id: string): string {
  return CARD_ALIASES[id] ?? id;
}

export function getCard(id: string): CardDef {
  const card = CARD_DB[resolveCardId(id)];
  if (!card) throw new Error(`Unknown card: ${id}`);
  return card;
}

/** Regelwerte laut Regel-Dokument. Werte mit "Annahme" können sich mit dem offiziellen Regelheft ändern. */
export const DEFAULT_RULES: RulesConfig = {
  deckSize: 50,
  startingHand: 5,
  drawPerTurn: 2,
  firstPlayerFirstTurnDraw: 1,
  maxCharacters: 5,
  maxSupports: 5,
  chakraCount: 5,
  recoveryFromTurn: 2, // Leader-Karten: "From your second turn or later" – eigener Zug, nicht der Zugzähler beider Spieler
  summonsPerTurn: 1,
  // Regelbuch v1.4: nur Spieler 2. Auf Jakobs Wunsch dürfen im Simulator beide Spieler einmal neu ziehen.
  mulliganOnlySecondPlayer: false,
  exUsesSummonCard: false, // Annahme
  noAttacksUntilTurn: 2,
  attackOnlyRestedCharacters: true,
  maxCopies: 4, // Annahme (Gen-Con-Demodecks: 30 Karten, 3 Kopien je Karte; Regelbuch v1.4: noch offen)
  loseOnEmptyDeck: true, // Regelbuch v1.4: Deck erreicht 0 Karten = verloren
  separateBattlePhase: false, // Regelbuch v1.4: in der Main Phase frei zwischen Spielen und Angreifen wechseln
  supportFromHand: true, // Regelbuch v1.4: nur der Spieler am Zug
  damageResetsEndOfTurn: true, // Regelbuch v1.4
  cutInOnSummonAndEffect: true, // Regelbuch v1.4
  optionalTrashSummon: true, // experimentell (Wunsch von Jakob), noch unbestätigt
};
