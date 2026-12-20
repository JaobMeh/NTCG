// Kern der Regel-Engine: erzeugt eine Partie und wendet Aktionen an.
// Jede Aktion arbeitet auf einer Kopie und gibt den neuen Zustand zurück,
// damit der Server jederzeit den alten Zustand behalten kann (Undo, Replays, Tests).
//
// Ablauf: Eine Aktion legt Effekte auf den Stapel (state.stack) und/oder Schritte in den Ablauf
// (state.flow). advance() arbeitet beides ab, bis ein Spieler etwas entscheiden muss (state.pending)
// oder alles erledigt ist.

import { DEFAULT_RULES, getCard, resolveCardId } from '../cards.ts';
import type {
  Action,
  CardInstance,
  ChainEntry,
  DeckList,
  Effect,
  FlowStep,
  GameState,
  PlayerId,
  PlayerState,
  ReactionEvent,
  RulesConfig,
  Skill,
} from '../types.ts';
import { validateDeck } from './deck.ts';
import { matches, stepStack, type Filter } from './effects.ts';
import { shuffle } from './rng.ts';
import {
  GameError,
  cardName,
  checkWinner,
  faceUpChakra,
  getStat,
  hasFlag,
  hasRush,
  ko,
  locate,
  log,
  loseGame,
  moveCard,
  other,
  payChakra,
} from './util.ts';

export { GameError, other } from './util.ts';

export interface CreateGameOptions {
  decks: Record<PlayerId, DeckList>;
  seed: number;
  firstPlayer: PlayerId;
  rules?: RulesConfig;
}

export function createGame(opts: CreateGameOptions): GameState {
  const rules = opts.rules ?? DEFAULT_RULES;
  for (const p of ['p1', 'p2'] as const) {
    const errors = validateDeck(opts.decks[p], rules);
    if (errors.length) throw new GameError(`Invalid deck for ${p}: ${errors.join(' ')}`);
  }

  let rng = opts.seed >>> 0;
  let nextUid = 1;
  const makeInstance = (cardId: string, owner: PlayerId): CardInstance => ({
    uid: `c${nextUid++}`,
    cardId: resolveCardId(cardId), // alte IDs (z. B. N-001) auf die neue Fassung abbilden
    owner,
    rested: false,
    faceDown: false,
    damage: 0,
    summonedTurn: null,
  });

  const makePlayer = (id: PlayerId): PlayerState => {
    const deckList = opts.decks[id];
    const leader = makeInstance(deckList.leaderId, id);
    const [deck, nextRng] = shuffle(
      deckList.cardIds.map((cid) => makeInstance(cid, id)),
      rng,
    );
    rng = nextRng;
    return {
      id,
      leader,
      life: getCard(deckList.leaderId).life ?? 15,
      deck,
      hand: [],
      field: [],
      support: [],
      trash: [],
      exclusion: [],
      sacrificed: [],
      checked: null,
      chakra: Array.from({ length: rules.chakraCount }, (_, i) => ({ uid: `${id}-chakra${i + 1}`, faceUp: true })),
      summonCardRested: false,
      summonsThisTurn: 0,
      mulliganDone: false,
    };
  };

  const state: GameState = {
    rules,
    turn: 0,
    firstPlayer: opts.firstPlayer,
    activePlayer: opts.firstPlayer,
    phase: 'mulligan',
    players: { p1: makePlayer('p1'), p2: makePlayer('p2') },
    winner: null,
    rngState: rng,
    nextUid,
    log: [],
    chainSource: null,
    reactions: [],
    reactionSeq: 0,
    pending: null,
    stack: [],
    flow: [],
    attack: null,
    chain: [],
    chainContext: null,
    chainPasses: 0,
    modifiers: [],
    flags: [],
    usedOncePerTurn: [],
    negated: [],
  };

  for (const p of ['p1', 'p2'] as const) draw(state, p, rules.startingHand);
  if (rules.mulliganOnlySecondPlayer) state.players[opts.firstPlayer].mulliganDone = true;
  log(state, `Game started. ${opts.firstPlayer} goes first.`);
  return state;
}

/** Wendet eine Aktion an. Wirft GameError, wenn die Aktion nach den Regeln nicht erlaubt ist. */
export function applyAction(current: GameState, action: Action): GameState {
  const state = structuredClone(current);
  if (state.phase === 'gameOver') throw new GameError('The game is over.');

  // Solange eine Abfrage offen ist, darf nur der gefragte Spieler darauf antworten.
  if (state.pending) {
    const p = state.pending;
    if (action.player !== p.player) throw new GameError(`Waiting for ${p.player}: ${p.prompt}`);
    if (p.kind === 'choose' && action.type !== 'choose') throw new GameError(`Choose first: ${p.prompt}`);
    if (p.kind === 'response' && action.type !== 'activateSupport' && action.type !== 'pass') {
      throw new GameError(`Decide first: ${p.prompt}`);
    }
  }

  switch (action.type) {
    case 'mulligan':
      doMulligan(state, action.player, action.redraw);
      break;
    case 'summon':
      requireIdle(state, action.player, ['main']);
      doSummon(state, action.player, action.uid, action.faceDown);
      break;
    case 'summonEx':
      requireIdle(state, action.player, ['main']);
      doSummonEx(state, action.player, action.uid, action.costTargets);
      break;
    case 'activateSkill':
      requireIdle(state, action.player, ['main']);
      doActivateSkill(state, action.player, action.uid, action.skillIndex);
      break;
    case 'activateSupport':
      doActivateSupport(state, action.player, action.uid);
      break;
    case 'pass':
      if (state.pending?.kind !== 'response') throw new GameError('There is nothing to pass on right now.');
      state.pending = null;
      registerPass(state, action.player);
      break;
    case 'choose':
      doChoose(state, action.player, action.uids);
      break;
    case 'attack':
      requireIdle(state, action.player, ['main', 'battle']);
      doAttack(state, action.player, action.attackerUid, action.target);
      break;
    case 'recovery':
      requireIdle(state, action.player, ['main', 'battle']);
      doRecovery(state, action.player);
      break;
    case 'battlePhase':
      requireIdle(state, action.player, ['main']);
      if (!state.rules.separateBattlePhase) throw new GameError('There is no separate Battle Phase in these rules.');
      enterBattlePhase(state, action.player);
      break;
    case 'endTurn':
      requireIdle(state, action.player, ['main', 'battle']);
      log(state, `${action.player} ends their turn.`);
      if (state.rules.damageResetsEndOfTurn) {
        // Regelbuch v1.4: Schaden bleibt nur bis zum Ende des Zuges.
        for (const p of ['p1', 'p2'] as const) state.players[p].field.forEach((c) => (c.damage = 0));
      }
      startTurn(state, other(action.player));
      break;
  }

  advance(state);
  return state;
}

/** Wie applyAction, wirft aber nicht, sondern gibt das Ergebnis zurück (praktisch für den Server). */
export function tryAction(
  state: GameState,
  action: Action,
): { ok: true; state: GameState } | { ok: false; error: string } {
  try {
    return { ok: true, state: applyAction(state, action) };
  } catch (e) {
    if (e instanceof GameError) return { ok: false, error: e.message };
    throw e;
  }
}

// ---------- Ablauf ----------

/** Arbeitet Effekte und Ablaufschritte ab, bis eine Entscheidung nötig ist oder nichts mehr ansteht. */
function advance(state: GameState): void {
  for (let guard = 0; guard < 10_000; guard++) {
    checkWinner(state);
    if (state.phase === 'gameOver' || state.pending) return;
    if (state.stack.length) {
      stepStack(state);
      continue;
    }
    const step = state.flow.shift();
    if (!step) return;
    runFlowStep(state, step);
  }
  throw new Error('Infinite loop in the engine.');
}

function runFlowStep(state: GameState, step: FlowStep): void {
  switch (step.kind) {
    case 'openChain':
      state.chainContext = step.context;
      state.chainPasses = 0;
      state.chainSource = step.sourceUid && step.sourcePlayer ? { uid: step.sourceUid, player: step.sourcePlayer } : null;
      givePriority(state, step.first);
      return;

    case 'resolveAttack':
      resolveAttack(state);
      return;

    case 'resolveSupport': {
      if (state.negated.includes(step.supportUid)) {
        log(state, `${cardName(state, step.supportUid)} was negated and has no effect.`);
        return;
      }
      const loc = locate(state, step.supportUid);
      const skill = loc && supportSkill(loc.inst);
      if (!loc || !skill) return;
      state.stack.push({
        controller: loc.owner,
        sourceUid: step.supportUid,
        fromSupport: true,
        effects: structuredClone(skill.effects ?? []),
        index: 0,
        vars: { triggeringUid: step.triggeringUid },
      });
      return;
    }

    case 'cleanupSupport': {
      // Annahme: Ein eingesetzter Support, der nicht aufs Feld beschworen wurde, geht in den Trash.
      const loc = locate(state, step.supportUid);
      if (loc?.zone === 'support' || loc?.zone === 'hand') moveCard(state, step.supportUid, 'trash');
      return;
    }
  }
}

function resolveAttack(state: GameState): void {
  const atk = state.attack;
  state.attack = null;
  if (!atk) return;
  if (atk.interrupted) {
    log(state, 'The attack was interrupted.');
    return;
  }
  const attackerLoc = locate(state, atk.attackerUid);
  if (!attackerLoc || (attackerLoc.zone !== 'field' && attackerLoc.zone !== 'leader')) {
    log(state, 'The attacker is no longer on the field; the attack fizzles.');
    return;
  }
  const attacker = attackerLoc.inst;
  const opp = state.players[other(atk.attacker)];
  const name = getCard(attacker.cardId).name;

  if (atk.target === 'leader') {
    const dmg = getStat(state, attacker, 'dmg');
    opp.life -= dmg;
    log(state, `${name} hits the Leader for ${dmg} damage, ${Math.max(opp.life, 0)} Life left.`);
    return;
  }

  const defender = opp.field.find((c) => c.uid === atk.target);
  if (!defender) {
    log(state, 'The target is no longer on the field; the attack fizzles.');
    return;
  }
  const pow = getStat(state, attacker, 'pow');
  defender.damage += pow; // nur der Verteidiger nimmt Schaden
  log(state, `${name} hits ${getCard(defender.cardId).name} for ${pow} damage.`);
  if (defender.damage >= (getCard(defender.cardId).hp ?? 0)) ko(state, defender.uid);
}

// ---------- Aktionen ----------

function doMulligan(state: GameState, player: PlayerId, redraw: boolean): void {
  if (state.phase !== 'mulligan') throw new GameError('A mulligan is only possible before the first turn.');
  const ps = state.players[player];
  if (ps.mulliganDone) throw new GameError(`${player} cannot mulligan (anymore).`);

  if (redraw) {
    ps.deck.push(...ps.hand);
    ps.hand = [];
    const [deck, rng] = shuffle(ps.deck, state.rngState);
    ps.deck = deck;
    state.rngState = rng;
    draw(state, player, state.rules.startingHand);
    log(state, `${player} mulligans.`);
  }
  ps.mulliganDone = true;

  if (state.players.p1.mulliganDone && state.players.p2.mulliganDone) {
    state.phase = 'main';
    startTurn(state, state.firstPlayer);
  }
}

function doSummon(state: GameState, player: PlayerId, uid: string, faceDown: boolean): void {
  const ps = state.players[player];
  const inst = ps.hand.find((c) => c.uid === uid);
  if (!inst) throw new GameError('This card is not in your hand.');
  const card = getCard(inst.cardId);

  if (card.type === 'ex_character') throw new GameError(`${card.name} cannot be summoned normally.`);
  if (card.type !== 'character') throw new GameError(`${card.name} is not a Character.`);
  const zone = faceDown ? ps.support : ps.field;
  const max = faceDown ? state.rules.maxSupports : state.rules.maxCharacters;
  if (zone.length >= max) throw new GameError(faceDown ? 'No room left in the Support Area (max 5).' : 'No room left in the Character Area.');
  if (faceDown) {
    // Supports verdeckt legen kostet keine Summon-Karte; mehrere pro Zug sind erlaubt (Bericht).
    // Annahme: Nur Characters mit Support-Skill kommen in den Support-Bereich.
    if (!supportSkill(inst)) throw new GameError(`${card.name} has no Support effect.`);
  } else {
    useSummonCard(state, player);
  }

  ps.hand.splice(ps.hand.indexOf(inst), 1);
  inst.faceDown = faceDown;
  inst.rested = false;
  inst.summonedTurn = state.turn;
  zone.push(inst);
  log(state, faceDown ? `${player} sets a Support face-down.` : `${player} summons ${card.name}.`);
  if (!faceDown) {
    triggerSkills(state, player, inst, 'on_summon');
    openCutIn(state, player, 'summon', inst.uid);
  }
}

function doSummonEx(state: GameState, player: PlayerId, uid: string, costTargets: string[]): void {
  const ps = state.players[player];
  const inst = ps.hand.find((c) => c.uid === uid);
  if (!inst) throw new GameError('This card is not in your hand.');
  const card = getCard(inst.cardId);
  if (card.type !== 'ex_character' || !card.summonRequirement) throw new GameError(`${card.name} is not an EX Character.`);

  // Summon Requirements prüfen: jeder Kosten-Baustein braucht einen eigenen passenden Character.
  const costs = card.summonRequirement.cost;
  if (costTargets.length !== costs.length || new Set(costTargets).size !== costTargets.length) {
    throw new GameError(`Choose ${costs.length} different Characters for: ${card.summonRequirement.text}`);
  }
  // Die Reihenfolge der Auswahl ist egal: gesucht wird eine Zuordnung Karte → Kosten-Baustein, die passt
  // (z. B. bei "1 Character und 1 Character mit 10+ Power" darf der starke zuerst gewählt werden).
  const targets = costTargets.map((u) => ps.field.find((c) => c.uid === u));
  if (targets.some((t) => !t)) throw new GameError(`The chosen Characters do not meet the requirement: ${card.summonRequirement.text}`);
  const fits = (t: CardInstance, i: number) => matches(state, t, costs[i].filter as Filter);
  const assign = (left: number[], rest: CardInstance[]): boolean =>
    rest.length === 0 || left.some((ci) => fits(rest[0], ci) && assign(left.filter((x) => x !== ci), rest.slice(1)));
  if (!assign(costs.map((_: Effect, i: number) => i), targets as CardInstance[])) {
    throw new GameError(`The chosen Characters do not meet the requirement: ${card.summonRequirement.text}`);
  }
  if (state.rules.exUsesSummonCard) useSummonCard(state, player);

  ps.sacrificed = costTargets.map((t) => ps.field.find((c) => c.uid === t)!.cardId);
  costTargets.forEach((t) => moveCard(state, t, 'trash'));
  ps.hand.splice(ps.hand.indexOf(inst), 1);
  inst.faceDown = false;
  inst.rested = false;
  inst.summonedTurn = state.turn;
  ps.field.push(inst);
  log(state, `${player} summons the EX Character ${card.name}.`);
  triggerSkills(state, player, inst, 'on_summon');
  openCutIn(state, player, 'summon', inst.uid);
}

function doActivateSkill(state: GameState, player: PlayerId, uid: string, skillIndex: number): void {
  const ps = state.players[player];
  const inst = ps.leader.uid === uid ? ps.leader : ps.field.find((c) => c.uid === uid);
  if (!inst) throw new GameError('This card is not on your field.');
  const card = getCard(inst.cardId);
  const skill = card.skills?.[skillIndex];
  if (!skill || skill.trigger !== 'activate_main') throw new GameError(`${card.name} has no ability that can be activated.`);
  if (hasFlag(state, uid, 'effects_negated')) throw new GameError(`${card.name}'s effects are negated.`);

  const key = `${uid}:${skillIndex}`;
  if (skill.oncePerTurn && state.usedOncePerTurn.includes(key)) throw new GameError('This ability was already used this turn.');
  const cond = skill.condition as { controlsAll?: string[] } | undefined;
  if (cond?.controlsAll) {
    const names = ps.field.map((c) => getCard(c.cardId).name);
    const missing = cond.controlsAll.filter((n) => !names.includes(n));
    if (missing.length) throw new GameError(`You need these on your field: ${missing.join(', ')}.`);
  }
  payChakra(state, player, skill.cost?.chakra ?? 0);
  if (skill.oncePerTurn) state.usedOncePerTurn.push(key);
  log(state, `${player} activates ${card.name}.`);
  state.stack.push({ controller: player, sourceUid: uid, fromSupport: false, effects: structuredClone(skill.effects ?? []), index: 0, vars: {} });
  openCutIn(state, player, 'effect', uid);
}

function doActivateSupport(state: GameState, player: PlayerId, uid: string): void {
  const pending = state.pending;
  const ps = state.players[player];
  let inst = ps.support.find((c) => c.uid === uid);
  let fromHand = false;
  if (!inst && state.rules.supportFromHand && state.activePlayer === player) {
    // Fan-Grafik: Supports können im eigenen Zug auch direkt aus der Hand eingesetzt werden.
    inst = ps.hand.find((c) => c.uid === uid);
    fromHand = !!inst;
  }
  if (!inst) throw new GameError('This card is not in your Support Area.');
  const skill = supportSkill(inst);
  if (!skill) throw new GameError('This card has no Support effect.');
  const from = fromHand ? ' from hand' : '';

  if (pending?.kind === 'response') {
    // In einer laufenden Kette: Support oben auf die Kette legen.
    if (!pending.options.includes(uid)) throw new GameError('This Support cannot be used right now.');
    payChakra(state, player, skill.cost?.chakra ?? 0);
    inst.faceDown = false;
    const top = state.chain[state.chain.length - 1];
    recordReaction(state, player, inst, skill.name ?? 'Support', top);
    state.chain.push({ uid, controller: player, triggeringUid: top?.uid });
    state.chainPasses = 0;
    state.pending = null;
    log(state, `${player} chains ${getCard(inst.cardId).name}: ${skill.name}${from}.`);
    givePriority(state, player); // derselbe Spieler darf weitere Supports hinzufügen oder passen
    return;
  }

  // Außerhalb einer Kette: nur in der eigenen Main Phase; startet eine neue Kette.
  requireIdle(state, player, ['main']);
  if (skill.timing !== 'during_your_main' && skill.timing !== 'quick') {
    throw new GameError(`${getCard(inst.cardId).name} cannot be activated during your Main Phase.`);
  }
  payChakra(state, player, skill.cost?.chakra ?? 0);
  inst.faceDown = false;
  state.chain = [{ uid, controller: player }];
  recordReaction(state, player, inst, skill.name ?? 'Support', undefined, true);
  log(state, `${player} activates ${getCard(inst.cardId).name}: ${skill.name}${from}.`);
  state.flow.unshift({ kind: 'openChain', context: 'main', first: other(player) });
}

// ---------- Support-Kette ----------
// Ablauf laut Gen-Con-Demos: Die Spieler legen abwechselnd Supports auf die Kette (jeder bezahlt sein Chakra).
// Passen beide hintereinander, wird die Kette rückwärts aufgelöst. "Negate that card" trifft den Support,
// der direkt davor in der Kette liegt.

/** Gibt einem Spieler das Wort in der Kette. Hat er nichts Passendes, passt er automatisch. */
function givePriority(state: GameState, player: PlayerId): void {
  const options = chainOptions(state, player);
  if (!options.length) {
    registerPass(state, player);
    return;
  }
  const top = state.chain[state.chain.length - 1];
  let prompt: string;
  if (top) prompt = `${cardName(state, top.uid)} is on top of the chain. Add a Support or pass?`;
  else if (state.attack) {
    const target = state.attack.target === 'leader' ? 'your Leader' : cardName(state, state.attack.target);
    prompt = `${cardName(state, state.attack.attackerUid)} attacks ${target}. Activate a Support or pass?`;
  } else prompt = 'Add a Support or pass?';
  state.pending = { kind: 'response', player, prompt, options };
}

function registerPass(state: GameState, player: PlayerId): void {
  state.chainPasses += 1;
  if (state.chainPasses >= 2) closeChain(state);
  else givePriority(state, other(player));
}

/** Löst die Kette rückwärts auf: der zuletzt hinzugefügte Support zuerst. */
function closeChain(state: GameState): void {
  const steps: FlowStep[] = [];
  for (const entry of [...state.chain].reverse()) {
    steps.push({ kind: 'resolveSupport', supportUid: entry.uid, triggeringUid: entry.triggeringUid });
    steps.push({ kind: 'cleanupSupport', supportUid: entry.uid });
  }
  state.chain = [];
  state.chainContext = null;
  state.chainSource = null;
  state.chainPasses = 0;
  state.flow.unshift(...steps);
}

/** Supports, die ein Spieler gerade auf die Kette legen darf (mit genug offenem Chakra). */
function chainOptions(state: GameState, player: PlayerId): string[] {
  const chakra = faceUpChakra(state, player);
  const top = state.chain[state.chain.length - 1];
  const ps = state.players[player];
  // Aus der Hand nur im eigenen Zug (Fan-Grafik).
  const pool = state.rules.supportFromHand && state.activePlayer === player ? [...ps.support, ...ps.hand] : ps.support;
  return pool
    .filter((c) => {
      if (state.chain.some((e) => e.uid === c.uid)) return false;
      const s = supportSkill(c);
      if (!s || (s.cost?.chakra ?? 0) > chakra) return false;
      switch (s.timing) {
        case 'during_opponents_attack':
          return state.chainContext === 'attack' && !!state.attack && state.attack.attacker !== player;
        case 'support_activated':
          return !!top && top.controller !== player;
        case 'quick':
          return true;
        default:
          return false;
      }
    })
    .map((c) => c.uid);
}

function doChoose(state: GameState, player: PlayerId, uids: string[]): void {
  const p = state.pending;
  if (p?.kind !== 'choose' || p.player !== player) throw new GameError('There is nothing to choose right now.');
  if (new Set(uids).size !== uids.length || uids.some((u) => !p.options.includes(u))) {
    throw new GameError('This selection is not allowed.');
  }
  if (uids.length < p.min || uids.length > p.max) {
    throw new GameError(p.min === p.max ? `Choose exactly ${p.min}.` : `Choose ${p.min} to ${p.max}.`);
  }
  state.stack[state.stack.length - 1].choice = uids;
  state.pending = null;
}

function doAttack(state: GameState, player: PlayerId, attackerUid: string, target: 'leader' | string): void {
  const ps = state.players[player];
  const opp = state.players[other(player)];

  const isLeader = ps.leader.uid === attackerUid;
  const attacker = isLeader ? ps.leader : ps.field.find((c) => c.uid === attackerUid);
  if (!attacker) throw new GameError('This attacker is not on your field.');
  const name = getCard(attacker.cardId).name;
  if (attacker.rested) throw new GameError(`${name} is already rested.`);
  if (hasFlag(state, attacker.uid, 'cannot_attack')) throw new GameError(`${name} cannot attack this turn.`);
  if (!isLeader && attacker.summonedTurn === state.turn && !hasRush(state, attacker, player)) {
    throw new GameError(`${name} was summoned this turn and cannot attack yet.`);
  }
  if (state.turn <= state.rules.noAttacksUntilTurn) {
    throw new GameError('No one can attack on their first turn (not even with Rush).');
  }
  if (target !== 'leader') {
    const defender = opp.field.find((c) => c.uid === target);
    if (!defender) throw new GameError('This target is not on the opponent\'s field.');
    if (state.rules.attackOnlyRestedCharacters && !defender.rested) {
      throw new GameError('Characters can only be attacked while they are rested.');
    }
  }

  if (state.phase === 'main' && state.rules.separateBattlePhase) enterBattlePhase(state, player);
  attacker.rested = true; // Angreifer gehen auf Rest (Bericht)
  state.attack = { attackerUid, attacker: player, target, interrupted: false };
  log(state, `${name} attacks ${target === 'leader' ? 'the Leader' : cardName(state, target)}.`);
  state.flow.push({ kind: 'openChain', context: 'attack', first: other(player), sourceUid: attackerUid, sourcePlayer: player }, { kind: 'resolveAttack' });
  triggerSkills(state, player, attacker, 'when_attacking');
}

function doRecovery(state: GameState, player: PlayerId): void {
  const ps = state.players[player];
  if (ownTurnNumber(state, player) < state.rules.recoveryFromTurn) {
    throw new GameError(`Recovery is only allowed from your turn ${state.rules.recoveryFromTurn} on.`);
  }
  if (ps.leader.rested) throw new GameError('Your Leader is already rested.');
  if (hasFlag(state, player, 'cannot_flip_chakra_face_up')) {
    throw new GameError('You cannot turn your Chakra face-up right now.');
  }
  ps.leader.rested = true;
  ps.chakra.forEach((c) => (c.faceUp = true));
  log(state, `${player} uses Recovery: all Chakra face-up again.`);
}

// ---------- Hilfsfunktionen ----------

function enterBattlePhase(state: GameState, player: PlayerId): void {
  state.phase = 'battle';
  log(state, `${player} enters the Battle Phase.`);
}

function startTurn(state: GameState, player: PlayerId): void {
  state.turn += 1;
  state.phase = 'main';
  state.activePlayer = player;
  state.modifiers = state.modifiers.filter((m) => m.untilTurn >= state.turn);
  state.flags = state.flags.filter((f) => f.untilTurn >= state.turn);
  state.usedOncePerTurn = [];
  state.negated = [];
  const ps = state.players[player];
  // Refresh Phase: Leader, Characters und Summon-Karte wieder aktiv. Chakra bleibt, wie es ist.
  ps.leader.rested = false;
  ps.field.forEach((c) => (c.rested = false));
  ps.summonCardRested = false;
  ps.summonsThisTurn = 0;
  const amount = state.turn === 1 ? state.rules.firstPlayerFirstTurnDraw : state.rules.drawPerTurn;
  draw(state, player, amount);
  log(state, `Turn ${state.turn}: ${player}'s turn.`);
}

function draw(state: GameState, player: PlayerId, amount: number): void {
  const ps = state.players[player];
  if (state.rules.loseOnEmptyDeck && ps.deck.length < amount) {
    ps.hand.push(...ps.deck.splice(0));
    loseGame(state, player, 'no cards left to draw');
    return;
  }
  ps.hand.push(...ps.deck.splice(0, amount));
}

/** Der wievielte eigene Zug läuft gerade (der Zugzähler zählt beide Spieler). */
export function ownTurnNumber(state: GameState, player: PlayerId): number {
  return player === state.firstPlayer ? Math.ceil(state.turn / 2) : Math.floor(state.turn / 2);
}

function useSummonCard(state: GameState, player: PlayerId): void {
  const ps = state.players[player];
  if (ps.summonCardRested || ps.summonsThisTurn >= state.rules.summonsPerTurn) {
    throw new GameError('You already summoned this turn.');
  }
  ps.summonCardRested = true;
  ps.summonsThisTurn += 1;
}

function requireIdle(state: GameState, player: PlayerId, phases: ('main' | 'battle')[]): void {
  if (state.phase === 'mulligan') throw new GameError('The game has not started yet.');
  if (!phases.includes(state.phase as 'main' | 'battle')) {
    throw new GameError(state.phase === 'battle' ? 'Not possible in the Battle Phase – only attacks, Recovery and ending the turn.' : 'Not possible right now.');
  }
  if (state.activePlayer !== player) throw new GameError('It is not your turn.');
  if (state.pending || state.stack.length || state.flow.length) throw new GameError('Wait until the current effect has finished.');
}

/** Regelbuch v1.4: Nach einer Beschwörung oder einem aktivierten Karteneffekt darf der Gegner mit
 *  passenden Supports (z. B. Quick) einschreiten. Effekte lösen zuerst auf, dann folgt der Cut-in. */
function openCutIn(state: GameState, player: PlayerId, context: 'summon' | 'effect', sourceUid: string): void {
  if (!state.rules.cutInOnSummonAndEffect) return;
  state.flow.unshift({ kind: 'openChain', context, first: other(player), sourceUid, sourcePlayer: player });
}

/** Merkt sich für die Anzeige, welcher Support worauf reagiert. */
function recordReaction(state: GameState, player: PlayerId, inst: CardInstance, skillName: string, top: ChainEntry | undefined, ownMain = false): void {
  let respondsTo: ReactionEvent['respondsTo'];
  if (ownMain) respondsTo = { kind: 'main' };
  else if (top) {
    const loc = locate(state, top.uid);
    respondsTo = { kind: 'support', player: top.controller, uid: top.uid, cardId: loc?.inst.cardId };
  } else if (state.chainContext === 'attack' && state.attack) {
    const a = state.attack;
    const atk = locate(state, a.attackerUid);
    const tgt = a.target === 'leader' ? undefined : locate(state, a.target);
    respondsTo = { kind: 'attack', player: a.attacker, uid: a.attackerUid, cardId: atk?.inst.cardId, targetLeader: a.target === 'leader', targetCardId: tgt?.inst.cardId };
  } else if (state.chainSource) {
    const loc = locate(state, state.chainSource.uid);
    respondsTo = { kind: state.chainContext === 'summon' ? 'summon' : 'effect', player: state.chainSource.player, uid: state.chainSource.uid, cardId: loc?.inst.cardId };
  } else respondsTo = { kind: 'main' };
  state.reactionSeq += 1;
  state.reactions.push({ id: state.reactionSeq, player, uid: inst.uid, cardId: inst.cardId, skillName, respondsTo });
  if (state.reactions.length > 20) state.reactions.shift();
}

function supportSkill(inst: CardInstance): Skill | undefined {
  return getCard(inst.cardId).skills?.find((s) => s.trigger === 'support');
}

function triggerSkills(state: GameState, player: PlayerId, inst: CardInstance, trigger: 'on_summon' | 'when_attacking'): void {
  if (hasFlag(state, inst.uid, 'effects_negated')) return;
  const skills = (getCard(inst.cardId).skills ?? []).filter((s) => s.trigger === trigger);
  for (const s of skills.reverse()) {
    state.stack.push({ controller: player, sourceUid: inst.uid, fromSupport: false, effects: structuredClone(s.effects ?? []), index: 0, vars: {} });
  }
}

export function hasKeyword(inst: CardInstance, keyword: string): boolean {
  return getCard(inst.cardId).keywords?.includes(keyword) ?? false;
}
