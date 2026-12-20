import { describe, expect, it } from 'vitest';
import {
  applyAction,
  createGame,
  whoActs,
  validateDeck,
  DEFAULT_RULES,
  type CardInstance,
  type DeckList,
  type GameState,
  type PlayerId,
} from '../src/index.ts';

const fill = (ids: string[], n = 50) => Array.from({ length: n }, (_, i) => ids[i % ids.length]);

const RED_DECK: DeckList = {
  leaderId: 'N-001',
  cardIds: fill(['N-004', 'N-006', 'N-007', 'N-008', 'N-009', 'N-011', 'N-005']),
};
const BLUE_DECK: DeckList = {
  leaderId: 'N-012',
  cardIds: fill(['N-010', 'N-013', 'N-015', 'N-016', 'N-019', 'N-021', 'N-014']),
};

// Mit den bisher bekannten Karten geht kein Deck mit max. 4 Kopien, daher für Tests ohne Kopien-Limit.
const TEST_RULES = { ...DEFAULT_RULES, maxCopies: 50 };

function newGame(): GameState {
  return createGame({ decks: { p1: RED_DECK, p2: BLUE_DECK }, seed: 42, firstPlayer: 'p1', rules: TEST_RULES });
}

/** Partie direkt bis zum ersten Zug von p1 vorspulen (beide verzichten auf den Mulligan). */
function startedGame(): GameState {
  const g = applyAction(newGame(), { type: 'mulligan', player: 'p2', redraw: false });
  return applyAction(g, { type: 'mulligan', player: 'p1', redraw: false });
}

/** Spult bis zu Zug 3 vor (p1 ist dran, ab jetzt darf angegriffen werden). */
function turn3(): GameState {
  let g = applyAction(startedGame(), { type: 'endTurn', player: 'p1' });
  g = applyAction(g, { type: 'endTurn', player: 'p2' });
  return g;
}

/** Legt für Tests eine bestimmte Karte auf die Hand. */
function giveCard(state: GameState, player: PlayerId, cardId: string): CardInstance {
  const inst: CardInstance = {
    uid: `test${state.nextUid++}`,
    cardId,
    owner: player,
    rested: false,
    faceDown: false,
    damage: 0,
    summonedTurn: null,
  };
  state.players[player].hand.push(inst);
  return inst;
}

describe('Deckbau', () => {
  it('akzeptiert ein gültiges Deck', () => {
    expect(validateDeck(RED_DECK, TEST_RULES)).toEqual([]);
  });

  it('erlaubt höchstens 4 Kopien einer Karte', () => {
    const errors = validateDeck(RED_DECK, DEFAULT_RULES);
    expect(errors.some((e) => e.includes('max 4 allowed'))).toBe(true);
  });

  it('lehnt Karten in der falschen Farbe ab', () => {
    const errors = validateDeck({ ...RED_DECK, cardIds: [...RED_DECK.cardIds.slice(1), 'N-013'] }, TEST_RULES);
    expect(errors.some((e) => e.includes('color'))).toBe(true);
  });

  it('lehnt eine falsche Deckgröße ab', () => {
    expect(validateDeck({ ...RED_DECK, cardIds: RED_DECK.cardIds.slice(0, 49) }, TEST_RULES)).not.toEqual([]);
  });
});

describe('Spielvorbereitung', () => {
  it('beide ziehen 5 Karten und haben 20 Life (Starter-Leader)', () => {
    const g = newGame();
    for (const p of ['p1', 'p2'] as const) {
      expect(g.players[p].hand).toHaveLength(5);
      expect(g.players[p].deck).toHaveLength(45);
      expect(g.players[p].life).toBe(20);
      expect(g.players[p].chakra.every((c) => c.faceUp)).toBe(true);
    }
  });

  it('beide Spieler dürfen einmal neu ziehen, zuerst der zweite Spieler', () => {
    const g = newGame();
    expect(whoActs(g)).toBe('p2');
    const a = applyAction(g, { type: 'mulligan', player: 'p2', redraw: true });
    expect(a.players.p2.hand).toHaveLength(5);
    expect(a.phase).toBe('mulligan');
    expect(whoActs(a)).toBe('p1');
    expect(() => applyAction(a, { type: 'mulligan', player: 'p2', redraw: true })).toThrow();
    const b = applyAction(a, { type: 'mulligan', player: 'p1', redraw: true });
    expect(b.players.p1.hand).toHaveLength(6); // 5 neu gezogen + 1 im ersten Zug
    expect(b.phase).toBe('main');
  });

  it('mit der Regelbuch-Einstellung darf nur der zweite Spieler neu ziehen', () => {
    const g = createGame({ decks: { p1: RED_DECK, p2: BLUE_DECK }, seed: 42, firstPlayer: 'p1', rules: { ...TEST_RULES, mulliganOnlySecondPlayer: true } });
    expect(() => applyAction(g, { type: 'mulligan', player: 'p1', redraw: true })).toThrow();
    const after = applyAction(g, { type: 'mulligan', player: 'p2', redraw: true });
    expect(after.phase).toBe('main');
  });

  it('der Startspieler zieht im ersten Zug nur 1 Karte, danach 2 pro Zug', () => {
    const g = startedGame();
    expect(g.turn).toBe(1);
    expect(g.players.p1.hand).toHaveLength(6);
    const t2 = applyAction(g, { type: 'endTurn', player: 'p1' });
    expect(t2.players.p2.hand).toHaveLength(7);
  });

  it('ist mit gleichem Seed reproduzierbar', () => {
    expect(newGame().players.p1.hand.map((c) => c.cardId)).toEqual(newGame().players.p1.hand.map((c) => c.cardId));
  });
});

describe('Beschwören', () => {
  it('nur ein Character pro Zug', () => {
    const g = startedGame();
    const a = giveCard(g, 'p1', 'N-008');
    const b = giveCard(g, 'p1', 'N-011');
    const s1 = applyAction(g, { type: 'summon', player: 'p1', uid: a.uid, faceDown: false });
    expect(s1.players.p1.field).toHaveLength(1);
    expect(() => applyAction(s1, { type: 'summon', player: 'p1', uid: b.uid, faceDown: false })).toThrow(/already summoned/);
  });

  it('verdeckt beschworene Karten landen im Support-Bereich', () => {
    const g = startedGame();
    const a = giveCard(g, 'p1', 'N-008');
    const s = applyAction(g, { type: 'summon', player: 'p1', uid: a.uid, faceDown: true });
    expect(s.players.p1.support).toHaveLength(1);
    expect(s.players.p1.support[0].faceDown).toBe(true);
  });

  it('Supports verdeckt legen kostet keine Summon-Karte', () => {
    let g = startedGame();
    const a = giveCard(g, 'p1', 'N-008');
    const b = giveCard(g, 'p1', 'N-006');
    const c = giveCard(g, 'p1', 'N-011');
    g = applyAction(g, { type: 'summon', player: 'p1', uid: a.uid, faceDown: true });
    g = applyAction(g, { type: 'summon', player: 'p1', uid: b.uid, faceDown: true });
    g = applyAction(g, { type: 'summon', player: 'p1', uid: c.uid, faceDown: false });
    expect(g.players.p1.support).toHaveLength(2);
    expect(g.players.p1.field).toHaveLength(1);
  });

  it('Characters ohne Support-Effekt können nicht in den Support-Bereich', () => {
    const g = startedGame();
    const ino = giveCard(g, 'p1', 'N-011');
    expect(() => applyAction(g, { type: 'summon', player: 'p1', uid: ino.uid, faceDown: true })).toThrow(/no Support effect/);
  });

  it('EX-Characters können nicht normal beschworen werden', () => {
    const g = startedGame();
    const ex = giveCard(g, 'p1', 'N-005');
    expect(() => applyAction(g, { type: 'summon', player: 'p1', uid: ex.uid, faceDown: false })).toThrow(/cannot be summoned normally/);
  });

  it('nur der aktive Spieler darf handeln', () => {
    const g = startedGame();
    const c = giveCard(g, 'p2', 'N-010');
    expect(() => applyAction(g, { type: 'summon', player: 'p2', uid: c.uid, faceDown: false })).toThrow(/not your turn/);
  });
});

describe('Kampf', () => {
  it('in den ersten beiden Zügen darf niemand angreifen', () => {
    let g = startedGame();
    expect(() => applyAction(g, { type: 'attack', player: 'p1', attackerUid: g.players.p1.leader.uid, target: 'leader' })).toThrow(/first turn/);
    g = applyAction(g, { type: 'endTurn', player: 'p1' });
    expect(() => applyAction(g, { type: 'attack', player: 'p2', attackerUid: g.players.p2.leader.uid, target: 'leader' })).toThrow(/first turn/);
  });

  it('Characters können im Zug ihrer Beschwörung nicht angreifen', () => {
    const g = turn3();
    const c = giveCard(g, 'p1', 'N-011');
    const s = applyAction(g, { type: 'summon', player: 'p1', uid: c.uid, faceDown: false });
    expect(() => applyAction(s, { type: 'attack', player: 'p1', attackerUid: c.uid, target: 'leader' })).toThrow(/summoned this turn/);
  });

  it('Angriff auf den Leader zieht Damage von der Life ab', () => {
    let g = startedGame();
    const ino = giveCard(g, 'p1', 'N-011'); // DMG 2
    g = applyAction(g, { type: 'summon', player: 'p1', uid: ino.uid, faceDown: false });
    g = applyAction(g, { type: 'endTurn', player: 'p1' });
    g = applyAction(g, { type: 'endTurn', player: 'p2' });
    g = applyAction(g, { type: 'attack', player: 'p1', attackerUid: ino.uid, target: 'leader' });
    expect(g.players.p2.life).toBe(18);
    expect(g.players.p1.field[0].rested).toBe(true);
  });

  it('nur Characters auf Rest können angegriffen werden', () => {
    let g = startedGame();
    const shika = giveCard(g, 'p1', 'N-008'); // POW 6
    g = applyAction(g, { type: 'summon', player: 'p1', uid: shika.uid, faceDown: false });
    g = applyAction(g, { type: 'endTurn', player: 'p1' });
    const karin = giveCard(g, 'p2', 'N-010'); // HP 6
    g = applyAction(g, { type: 'summon', player: 'p2', uid: karin.uid, faceDown: false });
    g = applyAction(g, { type: 'endTurn', player: 'p2' });
    expect(() => applyAction(g, { type: 'attack', player: 'p1', attackerUid: shika.uid, target: karin.uid })).toThrow(/while they are rested/);
    g.players.p2.field[0].rested = true;
    g = applyAction(g, { type: 'attack', player: 'p1', attackerUid: shika.uid, target: karin.uid });
    expect(g.players.p2.field).toHaveLength(0);
    expect(g.players.p2.trash.map((c) => c.cardId)).toContain('N-010');
    expect(g.players.p1.field).toHaveLength(1); // Angreifer nimmt keinen Schaden
  });

  it('Schaden an Characters bleibt über Züge hinweg bestehen (nur mit damageResetsEndOfTurn: false)', () => {
    let g = turn3();
    g.rules.damageResetsEndOfTurn = false;
    const karin: CardInstance = { uid: 'k1', cardId: 'N-010', owner: 'p2', rested: true, faceDown: false, damage: 0, summonedTurn: 1 };
    g.players.p2.field.push(karin); // HP 6
    g = applyAction(g, { type: 'attack', player: 'p1', attackerUid: g.players.p1.leader.uid, target: 'k1' }); // POW 3
    g = applyAction(g, { type: 'endTurn', player: 'p1' });
    g = applyAction(g, { type: 'endTurn', player: 'p2' });
    expect(g.players.p2.field[0].damage).toBe(3);
    g.players.p2.field[0].rested = true;
    g = applyAction(g, { type: 'attack', player: 'p1', attackerUid: g.players.p1.leader.uid, target: 'k1' });
    expect(g.players.p2.field).toHaveLength(0);
  });

  it('Rush erlaubt einen Angriff im Zug der Beschwörung', () => {
    const g = turn3();
    const ex: CardInstance = {
      uid: 'rush1', cardId: 'N-014', owner: 'p1', rested: false, faceDown: false, damage: 0, summonedTurn: g.turn,
    };
    g.players.p1.field.push(ex);
    const after = applyAction(g, { type: 'attack', player: 'p1', attackerUid: 'rush1', target: 'leader' });
    expect(after.players.p2.life).toBe(17);
  });

  it('wer die gegnerische Life auf 0 bringt, gewinnt', () => {
    const g = turn3();
    g.players.p2.life = 1;
    const after = applyAction(g, { type: 'attack', player: 'p1', attackerUid: g.players.p1.leader.uid, target: 'leader' });
    expect(after.winner).toBe('p1');
    expect(after.phase).toBe('gameOver');
  });

  it('wer nicht mehr ziehen kann, verliert', () => {
    const g = startedGame();
    g.players.p2.deck = g.players.p2.deck.slice(0, 1);
    const after = applyAction(g, { type: 'endTurn', player: 'p1' });
    expect(after.winner).toBe('p1');
  });
});

describe('Recovery', () => {
  it('ist im ersten eigenen Zug nicht erlaubt, auch nicht für den zweiten Spieler', () => {
    expect(() => applyAction(startedGame(), { type: 'recovery', player: 'p1' })).toThrow(/only allowed from your turn/);
    const g = applyAction(startedGame(), { type: 'endTurn', player: 'p1' });
    expect(() => applyAction(g, { type: 'recovery', player: 'p2' })).toThrow(/only allowed from your turn/);
  });

  it('dreht ab dem zweiten eigenen Zug alle Chakra offen und stellt den Leader auf Rest', () => {
    let g = applyAction(startedGame(), { type: 'endTurn', player: 'p1' });
    g = applyAction(g, { type: 'endTurn', player: 'p2' });
    g = applyAction(g, { type: 'endTurn', player: 'p1' });
    g.players.p2.chakra.forEach((c) => (c.faceUp = false));
    g = applyAction(g, { type: 'recovery', player: 'p2' });
    expect(g.players.p2.chakra.every((c) => c.faceUp)).toBe(true);
    expect(g.players.p2.leader.rested).toBe(true);
    expect(() => applyAction(g, { type: 'recovery', player: 'p2' })).toThrow(/already rested/);
  });

  it('Chakra erholt sich nicht automatisch zu Beginn eines Zugs', () => {
    let g = startedGame();
    g.players.p1.chakra[0].faceUp = false;
    g = applyAction(g, { type: 'endTurn', player: 'p1' });
    g = applyAction(g, { type: 'endTurn', player: 'p2' });
    expect(g.players.p1.chakra[0].faceUp).toBe(false);
  });
});
