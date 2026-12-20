// Tests für die Karteneffekte: jede Karte mit Effekt wird mindestens einmal durchgespielt.
import { describe, expect, it } from 'vitest';
import { applyAction, createGame, DEFAULT_RULES, type Action, type DeckList, type GameState, type PlayerId } from '../src/index.ts';

const fill = (ids: string[], n = 50) => Array.from({ length: n }, (_, i) => ids[i % ids.length]);
const RED: DeckList = { leaderId: 'N-001', cardIds: fill(['N-004', 'N-006', 'N-007', 'N-008', 'N-009', 'N-011']) };
const BLUE: DeckList = { leaderId: 'N-012', cardIds: fill(['N-010', 'N-013', 'N-015', 'N-016', 'N-019', 'N-021']) };

/** Partie in Zug 3 (p1 ist dran, Angriffe sind ab jetzt erlaubt). */
function game(): GameState {
  // Supports aus der Hand sind hier aus, damit zufällige Handkarten die Kette nicht beeinflussen (eigener Test unten).
  let g = createGame({ decks: { p1: RED, p2: BLUE }, seed: 7, firstPlayer: 'p1', rules: { ...DEFAULT_RULES, maxCopies: 50, supportFromHand: false } });
  g = applyAction(g, { type: 'mulligan', player: 'p2', redraw: false });
  g = applyAction(g, { type: 'mulligan', player: 'p1', redraw: false });
  g = applyAction(g, { type: 'endTurn', player: 'p1' });
  g = applyAction(g, { type: 'endTurn', player: 'p2' });
  return g;
}

let uidCounter = 0;
/** Legt eine Karte direkt in eine Zone (für Tests). Characters auf dem Feld sind standardmäßig angriffsbereit. */
function put(g: GameState, player: PlayerId, cardId: string, zone: 'hand' | 'field' | 'support' | 'trash', opts: { sick?: boolean; rested?: boolean } = {}): string {
  const uid = `t${++uidCounter}`;
  g.players[player][zone].push({
    uid,
    cardId,
    owner: player,
    rested: opts.rested ?? false,
    faceDown: zone === 'support',
    damage: 0,
    summonedTurn: zone === 'field' ? (opts.sick ? g.turn : g.turn - 1) : null,
  });
  return uid;
}

function putTop(g: GameState, player: PlayerId, cardId: string): string {
  const uid = `t${++uidCounter}`;
  g.players[player].deck.unshift({ uid, cardId, owner: player, rested: false, faceDown: false, damage: 0, summonedTurn: null });
  return uid;
}

const act = (g: GameState, a: Action) => applyAction(g, a);
const fieldIds = (g: GameState, p: PlayerId) => g.players[p].field.map((c) => c.cardId);
const trashIds = (g: GameState, p: PlayerId) => g.players[p].trash.map((c) => c.cardId);
const openChakra = (g: GameState, p: PlayerId) => g.players[p].chakra.filter((c) => c.faceUp).length;
const leader = (g: GameState, p: PlayerId) => g.players[p].leader.uid;

describe('Leader-Fähigkeiten', () => {
  it('Naruto (ST01-001): 1 Chakra verdeckt, ein Character bekommt +3 Power', () => {
    let g = game();
    const shika = put(g, 'p1', 'N-008', 'field');
    const karin = put(g, 'p2', 'N-010', 'field', { rested: true });
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 });
    expect(g.pending).toMatchObject({ kind: 'choose', player: 'p1', min: 1, max: 1 });
    g = act(g, { type: 'choose', player: 'p1', uids: [shika] });
    expect(openChakra(g, 'p1')).toBe(4);
    // Shikamaru hat jetzt 9 Power und schlägt Karin (HP 6) mit einem Angriff K.O.
    g = act(g, { type: 'attack', player: 'p1', attackerUid: shika, target: karin });
    expect(fieldIds(g, 'p2')).not.toContain('N-010');
  });

  it('Sasuke (ST02-001): 1 Chakra, 1 ziehen, 1 Handkarte in den Ausschluss-Bereich, nur einmal pro Zug', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const before = g.players.p2.hand.length;
    g = act(g, { type: 'activateSkill', player: 'p2', uid: leader(g, 'p2'), skillIndex: 0 });
    expect(openChakra(g, 'p2')).toBe(4);
    expect(g.pending?.kind).toBe('choose');
    const gone = g.players.p2.hand[0].uid;
    g = act(g, { type: 'choose', player: 'p2', uids: [gone] });
    expect(g.players.p2.hand).toHaveLength(before);
    expect(g.players.p2.exclusion.map((c) => c.uid)).toEqual([gone]);
    expect(() => act(g, { type: 'activateSkill', player: 'p2', uid: leader(g, 'p2'), skillIndex: 0 })).toThrow(/already used/);
  });
});

describe('Supports in der eigenen Main Phase', () => {
  it('Rasengan (N-004): 2 Chakra, alle Characters K.O.', () => {
    let g = game();
    put(g, 'p1', 'N-004', 'support');
    put(g, 'p1', 'N-011', 'field');
    put(g, 'p2', 'N-010', 'field');
    put(g, 'p2', 'N-013', 'field');
    const rasengan = g.players.p1.support[0].uid;
    g = act(g, { type: 'activateSupport', player: 'p1', uid: rasengan });
    expect(g.players.p1.field).toHaveLength(0);
    expect(g.players.p2.field).toHaveLength(0);
    expect(trashIds(g, 'p1')).toContain('N-004');
    expect(openChakra(g, 'p1')).toBe(3);
  });

  it('Chidori (N-015) funktioniert genauso', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const chidori = put(g, 'p2', 'N-015', 'support');
    put(g, 'p1', 'N-008', 'field');
    g = act(g, { type: 'activateSupport', player: 'p2', uid: chidori });
    expect(g.players.p1.field).toHaveLength(0);
  });

  it('Supports mit "During Your Opponent\'s Attack" gehen nicht in der eigenen Main Phase', () => {
    const g = game();
    const shika = put(g, 'p1', 'N-008', 'support');
    expect(() => act(g, { type: 'activateSupport', player: 'p1', uid: shika })).toThrow(/Main Phase/);
  });
});

describe('Supports bei gegnerischen Angriffen', () => {
  it('Shikamaru (N-008): beschwört sich und unterbricht den Angriff', () => {
    let g = game();
    const shika = put(g, 'p2', 'N-008', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    expect(g.pending).toMatchObject({ kind: 'response', player: 'p2', options: [shika] });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: shika });
    expect(g.players.p2.life).toBe(20);
    expect(fieldIds(g, 'p2')).toContain('N-008');
    expect(openChakra(g, 'p2')).toBe(4);
  });

  it('wer verzichtet, nimmt den Schaden', () => {
    let g = game();
    put(g, 'p2', 'N-008', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    g = act(g, { type: 'pass', player: 'p2' });
    expect(g.players.p2.life).toBe(19);
  });

  it('während einer Abfrage darf der Angreifer nichts anderes tun', () => {
    let g = game();
    put(g, 'p2', 'N-008', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    expect(() => act(g, { type: 'endTurn', player: 'p1' })).toThrow(/Waiting for p2/);
  });

  it('Karin (N-010): beschwört sich und gibt 2 Life, der Angriff trifft trotzdem', () => {
    let g = game();
    const karin = put(g, 'p2', 'N-010', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: karin });
    expect(fieldIds(g, 'p2')).toContain('N-010');
    expect(g.players.p2.life).toBe(21);
  });

  it('Jiraiya (N-006): bis zu 2 Characters auf Rest K.O., der Angriff verfällt', () => {
    let g = game();
    const ino = put(g, 'p1', 'N-011', 'field');
    const jiraiya = put(g, 'p2', 'N-006', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: ino, target: 'leader' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: jiraiya });
    expect(g.pending).toMatchObject({ kind: 'choose', player: 'p2', options: [ino], min: 0, max: 1 });
    g = act(g, { type: 'choose', player: 'p2', uids: [ino] });
    expect(trashIds(g, 'p1')).toContain('N-011');
    expect(g.players.p2.life).toBe(20);
  });

  it('Orochimaru: gleicher Effekt wie Jiraiya', () => {
    let g = game();
    const ino = put(g, 'p1', 'N-011', 'field');
    const oro = put(g, 'p2', 'DEMO-OROCHIMARU', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: ino, target: 'leader' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: oro });
    g = act(g, { type: 'choose', player: 'p2', uids: [ino] });
    expect(g.players.p1.field).toHaveLength(0);
  });

  it('Sakura: schickt den Angreifer auf die Hand zurück', () => {
    let g = game();
    const ino = put(g, 'p1', 'N-011', 'field');
    const sakura = put(g, 'p2', 'DEMO-SAKURA', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: ino, target: 'leader' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: sakura });
    // Ino ist der einzige Character auf dem Feld und wird automatisch gewählt.
    expect(g.players.p1.hand.some((c) => c.uid === ino)).toBe(true);
    expect(g.players.p2.life).toBe(20);
  });

  it('Suigetsu (N-021): beschwört sich und schützt einen Character vor gegnerischen Supports', () => {
    let g = game();
    const rasengan = put(g, 'p1', 'N-004', 'support');
    const sui = put(g, 'p2', 'N-021', 'support');
    g.rules.separateBattlePhase = false; // damit p1 nach dem Angriff noch Rasengan einsetzen darf
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: sui });
    // Suigetsu ist der einzige Character auf dem Feld; weil er sich selbst wählen würde, bestätigt p2 das.
    expect(g.pending).toMatchObject({ kind: 'choose', player: 'p2', options: [sui] });
    g = act(g, { type: 'choose', player: 'p2', uids: [sui] });
    expect(fieldIds(g, 'p2')).toContain('N-021');
    // Rasengan von p1 im selben Zug trifft den geschützten Suigetsu nicht.
    g = act(g, { type: 'activateSupport', player: 'p1', uid: rasengan });
    expect(fieldIds(g, 'p2')).toContain('N-021');
  });
});

describe('Negate', () => {
  it('Kakashi (N-009): negiert einen Support und kostet 2 Life', () => {
    let g = game();
    put(g, 'p1', 'N-009', 'support');
    const shika = put(g, 'p2', 'N-008', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: shika });
    expect(g.pending).toMatchObject({ kind: 'response', player: 'p1' });
    const kakashi = g.players.p1.support[0].uid;
    g = act(g, { type: 'activateSupport', player: 'p1', uid: kakashi });
    expect(trashIds(g, 'p2')).toContain('N-008'); // Shikamaru negiert, landet im Trash
    expect(g.players.p2.life).toBe(19); // Angriff wurde nicht unterbrochen
    expect(g.players.p1.life).toBe(18); // Kakashi kostet 2 Life
  });

  it('merkt sich für die Anzeige, wer worauf reagiert', () => {
    let g = game();
    put(g, 'p1', 'N-009', 'support');
    const shika = put(g, 'p2', 'N-008', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: shika });
    g = act(g, { type: 'activateSupport', player: 'p1', uid: g.players.p1.support[0].uid });
    const [r1, r2] = g.reactions;
    expect(r1).toMatchObject({ player: 'p2', cardId: 'N-008', respondsTo: { kind: 'attack', player: 'p1', cardId: 'ST01-001', targetLeader: true } });
    expect(r2).toMatchObject({ player: 'p1', cardId: 'N-009', respondsTo: { kind: 'support', player: 'p2', cardId: 'N-008' } });
    expect(r2.id).toBeGreaterThan(r1.id);
  });

  it('Shisui (N-016): negiert und sperrt das Chakra-Offendrehen bis zum Ende des nächsten eigenen Zugs', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' }); // Zug 4: p2
    put(g, 'p1', 'N-016', 'support');
    const chidori = put(g, 'p2', 'N-015', 'support');
    put(g, 'p2', 'N-010', 'field');
    g = act(g, { type: 'activateSupport', player: 'p2', uid: chidori });
    const shisui = g.players.p1.support[0].uid;
    g = act(g, { type: 'activateSupport', player: 'p1', uid: shisui });
    expect(fieldIds(g, 'p2')).toContain('N-010'); // Chidori wurde negiert
    g = act(g, { type: 'endTurn', player: 'p2' }); // Zug 5: p1
    expect(() => act(g, { type: 'recovery', player: 'p1' })).toThrow(/face-up right now/);
    g = act(g, { type: 'endTurn', player: 'p1' });
    g = act(g, { type: 'endTurn', player: 'p2' }); // Zug 7: Sperre vorbei
    g = act(g, { type: 'recovery', player: 'p1' });
    expect(g.players.p1.leader.rested).toBe(true);
  });
});

describe('EX-Characters', () => {
  it('Gamabunta (N-005): braucht einen Character mit 10+ Power und holt Minato aus dem Trash zurück', () => {
    let g = game();
    const minato = put(g, 'p1', 'N-007', 'field'); // POW 8
    const gama = put(g, 'p1', 'N-005', 'hand');
    expect(() => act(g, { type: 'summonEx', player: 'p1', uid: gama, costTargets: [minato] })).toThrow(/requirement/);
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 }); // Minato +3 → 11
    g = act(g, { type: 'summonEx', player: 'p1', uid: gama, costTargets: [minato] });
    // Experimentell: auch bei nur einer Möglichkeit bestätigt der Spieler selbst, und "keinen" ist erlaubt.
    expect(g.pending).toMatchObject({ kind: 'choose', player: 'p1', options: [minato], min: 0, max: 1 });
    g = act(g, { type: 'choose', player: 'p1', uids: [minato] });
    expect(fieldIds(g, 'p1').sort()).toEqual(['N-005', 'N-007']);
  });

  it('Gamabunta (N-005): man darf auch keinen Character aus dem Trash wählen (experimentell)', () => {
    let g = game();
    const minato = put(g, 'p1', 'N-007', 'field');
    const gama = put(g, 'p1', 'N-005', 'hand');
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 });
    g = act(g, { type: 'summonEx', player: 'p1', uid: gama, costTargets: [minato] });
    g = act(g, { type: 'choose', player: 'p1', uids: [] });
    expect(fieldIds(g, 'p1')).toEqual(['N-005']);
    expect(trashIds(g, 'p1')).toContain('N-007');
  });

  it('Gamabunta (N-005): ohne die experimentelle Regel wird automatisch gewählt', () => {
    let g = game();
    g.rules.optionalTrashSummon = false;
    const minato = put(g, 'p1', 'N-007', 'field');
    const gama = put(g, 'p1', 'N-005', 'hand');
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 });
    g = act(g, { type: 'summonEx', player: 'p1', uid: gama, costTargets: [minato] });
    expect(fieldIds(g, 'p1').sort()).toEqual(['N-005', 'N-007']);
  });

  it('EX-Sasuke (N-014): opfert 2 Characters (davon einer The Taka), schlägt einen Character K.O. und hat Rush', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const itachi = put(g, 'p2', 'N-013', 'field');
    const karin = put(g, 'p2', 'N-010', 'field');
    const enemy = put(g, 'p1', 'N-007', 'field');
    const sasuke = put(g, 'p2', 'N-014', 'hand');
    g = act(g, { type: 'summonEx', player: 'p2', uid: sasuke, costTargets: [itachi, karin] });
    expect(g.pending?.kind).toBe('choose'); // Wahl zwischen Minato und Sasuke selbst
    g = act(g, { type: 'choose', player: 'p2', uids: [enemy] });
    expect(g.players.p1.field).toHaveLength(0);
    g = act(g, { type: 'attack', player: 'p2', attackerUid: sasuke, target: 'leader' });
    expect(g.players.p1.life).toBe(17);
  });

  it('ohne passenden The-Taka-Character geht es nicht', () => {
    const g = act(game(), { type: 'endTurn', player: 'p1' });
    const a = put(g, 'p2', 'N-013', 'field');
    const b = put(g, 'p2', 'N-016', 'field');
    const sasuke = put(g, 'p2', 'N-014', 'hand');
    expect(() => act(g, { type: 'summonEx', player: 'p2', uid: sasuke, costTargets: [a, b] })).toThrow(/requirement/);
  });
});

describe('Weitere Character-Effekte', () => {
  it('Minato (N-007): bekommt mit 10+ Power Rush', () => {
    let g = game();
    const minato = put(g, 'p1', 'N-007', 'field', { sick: true });
    expect(() => act(g, { type: 'attack', player: 'p1', attackerUid: minato, target: 'leader' })).toThrow(/summoned this turn/);
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 });
    g = act(g, { type: 'attack', player: 'p1', attackerUid: minato, target: 'leader' });
    expect(g.players.p2.life).toBe(18);
  });

  it('Ino (N-011): braucht Shikamaru und Choji auf dem Feld', () => {
    const g = game();
    const ino = put(g, 'p1', 'N-011', 'field');
    put(g, 'p1', 'N-008', 'field');
    expect(() => act(g, { type: 'activateSkill', player: 'p1', uid: ino, skillIndex: 0 })).toThrow(/Choji Akimichi/);
  });

  it('Itachi (N-013): deckt eine Uchiha-Karte auf, das Ziel kann im nächsten Zug nicht angreifen', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const itachi = put(g, 'p2', 'N-013', 'hand');
    putTop(g, 'p2', 'N-015'); // Sasuke, Uchiha Clan
    g = act(g, { type: 'summon', player: 'p2', uid: itachi, faceDown: false });
    expect(g.pending?.kind).toBe('choose');
    g = act(g, { type: 'choose', player: 'p2', uids: [leader(g, 'p1')] });
    g = act(g, { type: 'endTurn', player: 'p2' });
    expect(() => act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' })).toThrow(/cannot attack/);
  });

  it('Itachi (N-013): ohne Uchiha-Karte oben passiert nichts', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const itachi = put(g, 'p2', 'N-013', 'hand');
    putTop(g, 'p2', 'N-010'); // Karin, kein Uchiha
    g = act(g, { type: 'summon', player: 'p2', uid: itachi, faceDown: false });
    g = act(g, { type: 'choose', player: 'p2', uids: [leader(g, 'p1')] });
    g = act(g, { type: 'endTurn', player: 'p2' });
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    expect(g.players.p2.life).toBe(19);
  });

  it('Jūgo (N-019): beschwört beim Angriff eine aufgedeckte The-Taka-Karte', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const jugo = put(g, 'p2', 'N-019', 'field');
    putTop(g, 'p2', 'N-021'); // Suigetsu, The Taka
    g = act(g, { type: 'attack', player: 'p2', attackerUid: jugo, target: 'leader' });
    expect(fieldIds(g, 'p2')).toContain('N-021');
    expect(g.players.p1.life).toBe(18);
  });

  it('Jūgo (N-019): keine EX-Characters', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const jugo = put(g, 'p2', 'N-019', 'field');
    putTop(g, 'p2', 'N-014');
    g = act(g, { type: 'attack', player: 'p2', attackerUid: jugo, target: 'leader' });
    expect(fieldIds(g, 'p2')).not.toContain('N-014');
  });
});

describe('Support-Kette', () => {
  it('wird rückwärts aufgelöst wie in den Gen-Con-Demos (Shikamaru, Shisui, Kakashi, Shisui)', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' }); // Zug 4: p2 greift an
    const itachi = put(g, 'p2', 'N-013', 'field');
    const shika = put(g, 'p1', 'N-008', 'support');
    const kakashi = put(g, 'p1', 'N-009', 'support');
    const shisui1 = put(g, 'p2', 'N-016', 'support');
    const shisui2 = put(g, 'p2', 'N-016', 'support');

    g = act(g, { type: 'attack', player: 'p2', attackerUid: itachi, target: 'leader' });
    expect(g.pending).toMatchObject({ player: 'p1', options: [shika] });
    g = act(g, { type: 'activateSupport', player: 'p1', uid: shika });
    expect(g.pending).toMatchObject({ player: 'p2' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: shisui1 });
    expect(g.pending).toMatchObject({ player: 'p1', options: [kakashi] });
    g = act(g, { type: 'activateSupport', player: 'p1', uid: kakashi });
    expect(g.pending).toMatchObject({ player: 'p2', options: [shisui2] });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: shisui2 });

    // Shisui 2 negiert Kakashi, Shisui 1 negiert Shikamaru: der Angriff trifft.
    expect(g.pending).toBeNull();
    expect(g.players.p1.life).toBe(18);
    expect(trashIds(g, 'p1').sort()).toEqual(['N-008', 'N-009']);
    expect(openChakra(g, 'p1')).toBe(3);
    expect(openChakra(g, 'p2')).toBe(3);
  });

  it('wer auf der Kette ist, kann passen und der Gegner antwortet trotzdem', () => {
    let g = game();
    put(g, 'p1', 'N-009', 'support');
    const karin = put(g, 'p2', 'N-010', 'support');
    put(g, 'p2', 'N-006', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: karin });
    // p2 könnte noch Jiraiya hinzufügen, passt aber; dann negiert p1 Karin mit Kakashi.
    expect(g.pending).toMatchObject({ player: 'p2' });
    g = act(g, { type: 'pass', player: 'p2' });
    expect(g.pending).toMatchObject({ player: 'p1' });
    const kakashi = g.players.p1.support[0].uid;
    g = act(g, { type: 'activateSupport', player: 'p1', uid: kakashi });
    g = act(g, { type: 'pass', player: 'p2' });
    expect(trashIds(g, 'p2')).toContain('N-010'); // Karin negiert
    expect(g.players.p2.life).toBe(19);
    expect(g.players.p1.life).toBe(18);
  });
});

describe('Regeln aus der Fan-Grafik', () => {
  it('Battle Phase: nach dem ersten Angriff kann nicht mehr beschworen werden', () => {
    let g = game();
    g.rules.separateBattlePhase = true; // nur noch als Option (Regelbuch v1.4: aus)
    const ino = put(g, 'p1', 'N-011', 'hand');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    expect(g.phase).toBe('battle');
    expect(() => act(g, { type: 'summon', player: 'p1', uid: ino, faceDown: false })).toThrow(/Battle Phase/);
    g = act(g, { type: 'endTurn', player: 'p1' });
    expect(g.phase).toBe('main');
  });

  it('Battle Phase kann auch direkt betreten werden', () => {
    let g = game();
    g.rules.separateBattlePhase = true;
    g = act(g, { type: 'battlePhase', player: 'p1' });
    expect(g.phase).toBe('battle');
    expect(() => act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 })).toThrow(/Battle Phase/);
  });

  it('Supports können im eigenen Zug direkt aus der Hand eingesetzt werden', () => {
    let g = game();
    g.rules.supportFromHand = true;
    const rasengan = put(g, 'p1', 'N-004', 'hand');
    put(g, 'p2', 'N-010', 'field');
    g = act(g, { type: 'activateSupport', player: 'p1', uid: rasengan });
    expect(g.players.p2.field).toHaveLength(0);
    expect(trashIds(g, 'p1')).toContain('N-004');
  });

  it('aus der Hand nicht im gegnerischen Zug', () => {
    let g = game();
    g.rules.supportFromHand = true;
    put(g, 'p2', 'N-008', 'hand'); // Shikamaru auf der Hand von p2
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    expect(g.pending).toBeNull(); // keine Abfrage für p2
    expect(g.players.p2.life).toBe(19);
  });

  it('merkt sich geopferte und aufgedeckte Karten (Sacrifice / Check)', () => {
    let g = game();
    const minato = put(g, 'p1', 'N-007', 'field');
    const gama = put(g, 'p1', 'N-005', 'hand');
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 });
    g = act(g, { type: 'summonEx', player: 'p1', uid: gama, costTargets: [minato] });
    expect(g.players.p1.sacrificed).toEqual(['N-007']);
    g = act(g, { type: 'choose', player: 'p1', uids: [] });
    g = act(g, { type: 'endTurn', player: 'p1' });
    const itachi = put(g, 'p2', 'N-013', 'hand');
    putTop(g, 'p2', 'N-010');
    g = act(g, { type: 'summon', player: 'p2', uid: itachi, faceDown: false });
    g = act(g, { type: 'choose', player: 'p2', uids: [leader(g, 'p1')] });
    expect(g.players.p2.checked).toBe('N-010');
  });
});

describe('Regelbuch v1.4', () => {
  it('Ohne eigene Battle Phase: nach einem Angriff darf man weiter beschwören', () => {
    let g = game();
    const ino = put(g, 'p1', 'N-011', 'hand');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: 'leader' });
    expect(g.phase).toBe('main');
    g = act(g, { type: 'summon', player: 'p1', uid: ino, faceDown: false });
    expect(fieldIds(g, 'p1')).toContain('N-011');
    expect(() => act(g, { type: 'battlePhase', player: 'p1' })).toThrow(/no separate Battle Phase/);
  });

  it('Schaden an Characters verschwindet am Ende des Zuges', () => {
    let g = game();
    const karin = put(g, 'p2', 'N-010', 'field', { rested: true }); // HP 6
    g = act(g, { type: 'attack', player: 'p1', attackerUid: leader(g, 'p1'), target: karin }); // POW 3
    expect(g.players.p2.field.find((c) => c.uid === karin)!.damage).toBe(3);
    g = act(g, { type: 'endTurn', player: 'p1' });
    expect(g.players.p2.field.find((c) => c.uid === karin)!.damage).toBe(0);
  });

  it('Wessen Deck 0 Karten erreicht, verliert sofort', () => {
    let g = game();
    g.players.p1.deck = [];
    g = act(g, { type: 'endTurn', player: 'p1' });
    expect(g.phase).toBe('gameOver');
    expect(g.winner).toBe('p2');
  });

  it('Nach einer Beschwörung darf der Gegner mit einem Quick-Support einschreiten', () => {
    let g = game();
    put(g, 'p2', 'N-021', 'support'); // Suigetsu: Quick
    const ino = put(g, 'p1', 'N-011', 'hand');
    g = act(g, { type: 'summon', player: 'p1', uid: ino, faceDown: false });
    expect(g.pending?.kind).toBe('response');
    expect(g.pending?.player).toBe('p2');
    g = act(g, { type: 'pass', player: 'p2' });
    expect(g.pending).toBeNull();
    expect(fieldIds(g, 'p1')).toContain('N-011');
  });

  it('Ohne passende Supports gibt es keine Abfrage nach der Beschwörung', () => {
    let g = game();
    const ino = put(g, 'p1', 'N-011', 'hand');
    g = act(g, { type: 'summon', player: 'p1', uid: ino, faceDown: false });
    expect(g.pending).toBeNull();
  });
});

describe('Starter-Leader', () => {
  it('Gaara (ST03-001): mit höchstens 1 Character wird die Summon-Karte wieder aktiv', () => {
    let g = game();
    g.players.p1.leader.cardId = 'ST03-001'; // grüne Characters gibt es noch nicht, daher nur der Leader getauscht
    const a = put(g, 'p1', 'N-011', 'hand');
    const b = put(g, 'p1', 'N-008', 'hand');
    g = act(g, { type: 'summon', player: 'p1', uid: a, faceDown: false });
    expect(() => act(g, { type: 'summon', player: 'p1', uid: b, faceDown: false })).toThrow(/already summoned/);
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 });
    expect(g.players.p1.summonCardRested).toBe(false);
    g = act(g, { type: 'summon', player: 'p1', uid: b, faceDown: false });
    expect(g.players.p1.field).toHaveLength(2);
  });

  it('Gaara (ST03-001): mit 2 Characters passiert nichts', () => {
    let g = game();
    g.players.p1.leader.cardId = 'ST03-001'; // grüne Characters gibt es noch nicht, daher nur der Leader getauscht
    put(g, 'p1', 'N-008', 'field');
    const c = put(g, 'p1', 'N-011', 'hand');
    g = act(g, { type: 'summon', player: 'p1', uid: c, faceDown: false });
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 });
    expect(g.players.p1.summonCardRested).toBe(true);
  });

  it('alte Leader-IDs (N-001, N-012) in gespeicherten Decks funktionieren weiter', () => {
    const old: DeckList = { leaderId: 'N-001', cardIds: RED.cardIds };
    const g = createGame({ decks: { p1: old, p2: BLUE }, seed: 1, firstPlayer: 'p1', rules: { ...DEFAULT_RULES, maxCopies: 50 } });
    expect(g.players.p1.leader.cardId).toBe('ST01-001');
    expect(g.players.p1.life).toBe(20);
  });
});

describe('Neue Karten (Dezember 2026)', () => {
  it('EX-Naruto: opfert 2 Characters (einer mit 10+ Power), holt einen Naruto mit negierten Effekten und hat Rush', () => {
    let g = game();
    const ino = put(g, 'p1', 'N-011', 'field');
    const minato = put(g, 'p1', 'N-007', 'field'); // POW 8
    const trashNaruto = put(g, 'p1', 'PROMO-NARUTO', 'trash');
    const ex = put(g, 'p1', 'N-NARUTO-EX', 'hand');
    expect(() => act(g, { type: 'summonEx', player: 'p1', uid: ex, costTargets: [ino, minato] })).toThrow(/requirement/);
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 });
    if (g.pending?.kind === 'choose') g = act(g, { type: 'choose', player: 'p1', uids: [minato] }); // Minato +3 → 11
    g = act(g, { type: 'summonEx', player: 'p1', uid: ex, costTargets: [ino, minato] });
    expect(g.pending).toMatchObject({ kind: 'choose', player: 'p1', min: 0, max: 1 });
    expect(g.pending?.kind === 'choose' && g.pending.options).toContain(trashNaruto);
    g = act(g, { type: 'choose', player: 'p1', uids: [trashNaruto] });
    expect(fieldIds(g, 'p1').sort()).toEqual(['N-NARUTO-EX', 'PROMO-NARUTO']);
    expect(g.flags.some((f) => f.uid === trashNaruto && f.flag === 'effects_negated')).toBe(true);
    g = act(g, { type: 'attack', player: 'p1', attackerUid: ex, target: 'leader' }); // Rush, DMG 3
    expect(g.players.p2.life).toBe(17);
  });

  it('Manda (N-022): opfert 1 Character und beschwört eine aufgedeckte Nicht-EX-Karte', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const karin = put(g, 'p2', 'N-010', 'field');
    putTop(g, 'p2', 'N-013');
    const manda = put(g, 'p2', 'N-022', 'hand');
    g = act(g, { type: 'summonEx', player: 'p2', uid: manda, costTargets: [karin] });
    expect(fieldIds(g, 'p2').sort()).toEqual(['N-013', 'N-022']);
  });

  it('Manda (N-022): ein EX-Character oben bleibt liegen', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const karin = put(g, 'p2', 'N-010', 'field');
    const top = putTop(g, 'p2', 'N-014');
    const manda = put(g, 'p2', 'N-022', 'hand');
    g = act(g, { type: 'summonEx', player: 'p2', uid: manda, costTargets: [karin] });
    expect(fieldIds(g, 'p2')).toEqual(['N-022']);
    expect(g.players.p2.deck[0].uid).toBe(top);
  });

  it('Choji: Quick, beschwört sich und verdoppelt die Power des gewählten Characters', () => {
    let g = game();
    const minato = put(g, 'p1', 'N-007', 'field'); // POW 8
    const choji = put(g, 'p1', 'N-CHOJI', 'support');
    g = act(g, { type: 'activateSupport', player: 'p1', uid: choji });
    if (g.pending?.kind === 'choose') g = act(g, { type: 'choose', player: 'p1', uids: [minato] });
    expect(fieldIds(g, 'p1').sort()).toEqual(['N-007', 'N-CHOJI']);
    expect(g.modifiers.find((m) => m.uid === minato)?.amount).toBe(8); // 8 → 16
  });

  it('Hinata (Air Palm): schlägt bei einem Angriff einen Nicht-EX-Character K.O.', () => {
    let g = game();
    const ino = put(g, 'p1', 'N-011', 'field');
    put(g, 'p1', 'N-014', 'field', { rested: true }); // EX-Character: nicht wählbar
    const hinata = put(g, 'p2', 'N-HINATA', 'support');
    g = act(g, { type: 'attack', player: 'p1', attackerUid: ino, target: 'leader' });
    g = act(g, { type: 'activateSupport', player: 'p2', uid: hinata });
    expect(trashIds(g, 'p1')).toContain('N-011');
    expect(fieldIds(g, 'p1')).toEqual(['N-014']);
  });
});

describe('Fehlerbehebungen', () => {
  it('EX-Kosten: die Reihenfolge der gewählten Characters ist egal (EX-Sasuke, The Taka zuerst)', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const karin = put(g, 'p2', 'N-010', 'field'); // The Taka
    const itachi = put(g, 'p2', 'N-013', 'field');
    const sasuke = put(g, 'p2', 'N-014', 'hand');
    g = act(g, { type: 'summonEx', player: 'p2', uid: sasuke, costTargets: [karin, itachi] });
    expect(fieldIds(g, 'p2')).toContain('N-014');
    // Einziges Ziel ist Sasuke selbst: der Spieler muss das selbst bestätigen, statt dass es automatisch passiert.
    expect(g.pending).toMatchObject({ kind: 'choose', player: 'p2', options: [sasuke] });
  });

  it('EX-Kosten: EX-Naruto mit dem starken Character zuerst gewählt', () => {
    let g = game();
    const ino = put(g, 'p1', 'N-011', 'field');
    const minato = put(g, 'p1', 'N-007', 'field'); // POW 8
    const ex = put(g, 'p1', 'N-NARUTO-EX', 'hand');
    g = act(g, { type: 'activateSkill', player: 'p1', uid: leader(g, 'p1'), skillIndex: 0 });
    if (g.pending?.kind === 'choose') g = act(g, { type: 'choose', player: 'p1', uids: [minato] }); // 8 + 3 = 11
    g = act(g, { type: 'summonEx', player: 'p1', uid: ex, costTargets: [minato, ino] });
    expect(fieldIds(g, 'p1')).toContain('N-NARUTO-EX');
  });

  it('EX-Kosten: ohne passenden Character wird abgelehnt, egal in welcher Reihenfolge', () => {
    const g = game();
    const ino = put(g, 'p1', 'N-011', 'field');
    const minato = put(g, 'p1', 'N-007', 'field'); // POW 8 < 10
    const ex = put(g, 'p1', 'N-NARUTO-EX', 'hand');
    expect(() => act(g, { type: 'summonEx', player: 'p1', uid: ex, costTargets: [minato, ino] })).toThrow(/requirement/);
    expect(() => act(g, { type: 'summonEx', player: 'p1', uid: ex, costTargets: [ino, minato] })).toThrow(/requirement/);
  });

  it('Rush: EX-Character mit Rush darf im Zug der Beschwörung angreifen, normale Characters nicht', () => {
    let g = act(game(), { type: 'endTurn', player: 'p1' });
    const karin = put(g, 'p2', 'N-010', 'field');
    const itachi = put(g, 'p2', 'N-013', 'field');
    const sasuke = put(g, 'p2', 'N-014', 'hand');
    const jugo = put(g, 'p2', 'N-019', 'hand');
    g = act(g, { type: 'summonEx', player: 'p2', uid: sasuke, costTargets: [itachi, karin] });
    if (g.pending?.kind === 'choose') g = act(g, { type: 'choose', player: 'p2', uids: [g.pending.options.find((u) => u !== sasuke) ?? g.pending.options[0]] });
    g = act(g, { type: 'summon', player: 'p2', uid: jugo, faceDown: false });
    expect(() => act(g, { type: 'attack', player: 'p2', attackerUid: jugo, target: 'leader' })).toThrow(/summoned this turn/);
    if (fieldIds(g, 'p2').includes('N-014')) {
      g = act(g, { type: 'attack', player: 'p2', attackerUid: sasuke, target: 'leader' });
      expect(g.players.p1.life).toBeLessThan(20);
    }
  });
});
