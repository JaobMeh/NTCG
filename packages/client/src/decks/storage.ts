// Gespeicherte Decks (im Browser, localStorage) und Deck-Codes zum Teilen.
import { CARD_DB, PRESET_DECKS, resolveCardId, type DeckList } from '@naruto-tcg/shared';

export interface NamedDeck {
  id: string;
  name: string;
  deck: DeckList;
  preset?: boolean;
}

const KEY = 'naruto-tcg.decks.v1';

export function loadSavedDecks(): NamedDeck[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    // Alte Leader-IDs (N-001, N-012) auf die neuen Starter-Leader abbilden.
    return (raw as NamedDeck[]).map((d) => ({ ...d, deck: { ...d.deck, leaderId: resolveCardId(d.deck.leaderId) } }));
  } catch {
    return [];
  }
}

function store(decks: NamedDeck[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(decks));
    return true;
  } catch {
    return false;
  }
}

export function saveDeck(d: NamedDeck): boolean {
  const decks = loadSavedDecks().filter((x) => x.id !== d.id);
  return store([...decks, { ...d, preset: false }]);
}

export function deleteDeck(id: string): boolean {
  return store(loadSavedDecks().filter((x) => x.id !== id));
}

/** Vorgefertigte und gespeicherte Decks zusammen (für Menü und Deck Builder). */
export function allDecks(): NamedDeck[] {
  return [...PRESET_DECKS.map((p) => ({ id: p.id, name: p.name, deck: p.deck, preset: true })), ...loadSavedDecks()];
}

/** Deck-Code: "LEADER|KARTE:ANZAHL,KARTE:ANZAHL" – z. B. "ST01-001|N-004:4,N-008:4". */
export function encodeDeck(deck: DeckList): string {
  const counts = new Map<string, number>();
  deck.cardIds.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
  return `${deck.leaderId}|${[...counts].map(([id, n]) => `${id}:${n}`).join(',')}`;
}

export function decodeDeck(code: string): DeckList | null {
  const [rawLeader, rest = ''] = code.trim().split('|');
  const leaderId = resolveCardId(rawLeader); // alte Codes mit N-001/N-012 funktionieren weiter
  if (!CARD_DB[leaderId] || CARD_DB[leaderId].type !== 'leader') return null;
  const cardIds: string[] = [];
  for (const part of rest.split(',').filter(Boolean)) {
    const [id, n] = part.split(':');
    const count = Number(n);
    if (!CARD_DB[id] || !Number.isInteger(count) || count < 1 || count > 50) return null;
    cardIds.push(...Array<string>(count).fill(id));
  }
  return { leaderId, cardIds };
}
