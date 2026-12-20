// Effekt-System: führt die Effekt-Bausteine aus cards.json Schritt für Schritt aus.
// Braucht ein Effekt eine Auswahl (z. B. "Choose 1 Character"), pausiert er mit einer Abfrage
// (state.pending). Sobald der Spieler mit der Aktion "choose" antwortet, geht es an derselben Stelle weiter.

import { getCard } from '../cards.ts';
import type { CardInstance, Effect, EffectFrame, GameState, PlayerId } from '../types.ts';
import {
  cardName,
  getStat,
  hasFlag,
  ko,
  locate,
  log,
  loseGame,
  moveCard,
  other,
} from './util.ts';

export interface Filter {
  rested?: boolean;
  minPow?: number;
  nameIn?: string[];
  trait?: string;
  type?: string;
}

interface TargetSpec {
  choose?: number;
  upTo?: number;
  all?: boolean;
  count?: number;
  type?: string;
  types?: string[];
  owner?: 'self' | 'opponent' | 'any';
  filter?: Filter;
}

type TargetRef = TargetSpec | 'self' | 'triggering_card' | 'target';

export function matches(state: GameState, inst: CardInstance, f?: Filter): boolean {
  if (!f) return true;
  const card = getCard(inst.cardId);
  if (f.rested !== undefined && inst.rested !== f.rested) return false;
  if (f.minPow !== undefined && getStat(state, inst, 'pow') < f.minPow) return false;
  if (f.nameIn && !f.nameIn.includes(card.name)) return false;
  if (f.trait && !card.traits?.includes(f.trait)) return false;
  if (f.type && card.type !== f.type) return false;
  return true;
}

function ownersFor(frame: EffectFrame, owner: TargetSpec['owner']): PlayerId[] {
  if (owner === 'self') return [frame.controller];
  if (owner === 'opponent') return [other(frame.controller)];
  return ['p1', 'p2'];
}

/** Alle Karten auf dem Feld (und ggf. Leader), die ein Effekt wählen darf. */
function candidates(state: GameState, frame: EffectFrame, spec: TargetSpec): string[] {
  const types = spec.types ?? [spec.type ?? 'character'];
  const result: string[] = [];
  for (const owner of ownersFor(frame, spec.owner)) {
    const ps = state.players[owner];
    const pool: CardInstance[] = [];
    if (types.includes('leader')) pool.push(ps.leader);
    if (types.includes('character')) pool.push(...ps.field);
    for (const inst of pool) {
      if (!matches(state, inst, spec.filter)) continue;
      // Suigetsu: geschützte Karten sind für gegnerische Support-Effekte nicht wählbar.
      if (frame.fromSupport && owner !== frame.controller && hasFlag(state, inst.uid, 'protected_from_opponent_support')) {
        continue;
      }
      result.push(inst.uid);
    }
  }
  return result;
}

/** Wie ask, fragt aber immer nach (auch bei nur einer Möglichkeit). */
function askAlways(state: GameState, frame: EffectFrame, options: string[], min: number, max: number, prompt: string): string[] | null {
  if (frame.choice) {
    const picked = frame.choice;
    frame.choice = undefined;
    return picked;
  }
  if (options.length === 0) return [];
  state.pending = { kind: 'choose', player: frame.controller, prompt, options, min: Math.min(min, options.length), max: Math.min(max, options.length) };
  return null;
}

/** Fragt den Spieler nach einer Auswahl oder liefert sie, wenn sie schon da ist. null = wartet auf Antwort. */
function ask(state: GameState, frame: EffectFrame, options: string[], min: number, max: number, prompt: string): string[] | null {
  if (frame.choice) {
    const picked = frame.choice;
    frame.choice = undefined;
    return picked;
  }
  if (options.length === 0) return [];
  const lo = Math.min(min, options.length);
  const hi = Math.min(max, options.length);
  // Gibt es nur eine mögliche Antwort, wird nicht nachgefragt – außer die Karte selbst ist dabei
  // (z. B. EX-Sasuke "Choose 1 Character: K.O." auf leerem Feld): dann bestätigt der Spieler selbst.
  if (lo === hi && lo === options.length && !options.includes(frame.sourceUid)) return options;
  state.pending = { kind: 'choose', player: frame.controller, prompt, options, min: lo, max: hi };
  return null;
}

function resolveTargets(state: GameState, frame: EffectFrame, ref: TargetRef | undefined, prompt: string): string[] | null {
  if (!ref || ref === 'self') return [frame.sourceUid];
  if (ref === 'triggering_card') return frame.vars.triggeringUid ? [frame.vars.triggeringUid] : [];
  if (ref === 'target') return frame.vars.target ?? [];
  const options = candidates(state, frame, ref);
  if (ref.all) return options;
  if (ref.upTo !== undefined) return ask(state, frame, options, 0, ref.upTo, prompt);
  const n = ref.choose ?? ref.count ?? 1;
  return ask(state, frame, options, n, n, prompt);
}

function untilNextTurnOf(state: GameState, controller: PlayerId, whose: 'opponent' | 'self'): number {
  const controllerActive = state.activePlayer === controller;
  if (whose === 'opponent') return controllerActive ? state.turn + 1 : state.turn + 2;
  return controllerActive ? state.turn + 2 : state.turn + 1;
}

function evalCondition(state: GameState, frame: EffectFrame, cond: Record<string, unknown>): boolean {
  const revealed = frame.vars.revealed ? locate(state, frame.vars.revealed) : null;
  const card = revealed ? getCard(revealed.inst.cardId) : null;
  if (typeof cond.maxOwnCharacters === 'number') return state.players[frame.controller].field.length <= cond.maxOwnCharacters;
  if (cond.revealedType) return !!card && card.type === cond.revealedType;
  if (cond.revealedHasTrait) return !!card?.traits?.includes(cond.revealedHasTrait as string);
  if (cond.revealedMatches) {
    if (!card) return false;
    const m = cond.revealedMatches as { anyOf: { name?: string; trait?: string }[]; notType?: string };
    if (m.notType && card.type === m.notType) return false;
    if (card.type !== 'character' && card.type !== 'ex_character') return false;
    return m.anyOf.some((o) => (o.name ? card.name === o.name : o.trait ? card.traits?.includes(o.trait) : false));
  }
  return false;
}

/**
 * Führt den nächsten Baustein des obersten Effekts aus.
 * Gibt false zurück, wenn auf eine Auswahl gewartet wird.
 */
export function stepStack(state: GameState): boolean {
  const frame = state.stack[state.stack.length - 1];
  if (frame.index >= frame.effects.length) {
    state.stack.pop();
    return true;
  }
  const done = runEffect(state, frame, frame.effects[frame.index]);
  if (done) frame.index++;
  return done;
}

function runEffect(state: GameState, frame: EffectFrame, e: Effect): boolean {
  const me = frame.controller;
  const ps = state.players[me];
  const source = cardName(state, frame.sourceUid);

  switch (e.do) {
    case 'modify_stat': {
      const targets = resolveTargets(state, frame, e.target as TargetRef, `${source}: Choose a target for +${e.amount} ${String(e.stat).toUpperCase()}.`);
      if (!targets) return false;
      for (const uid of targets) {
        const loc = locate(state, uid);
        if (!loc) continue;
        const stat = e.stat as 'pow' | 'dmg';
        // "multiply": 2 = Wert verdoppeln (Choji) – als Bonus in Höhe des aktuellen Werts.
        const amount = typeof e.multiply === 'number' ? getStat(state, loc.inst, stat) * (e.multiply - 1) : (e.amount as number);
        state.modifiers.push({ uid, stat, amount, untilTurn: state.turn });
        log(state, typeof e.multiply === 'number'
          ? `${cardName(state, uid)}'s ${stat.toUpperCase()} is doubled this turn (+${amount}).`
          : `${cardName(state, uid)} gets +${amount} ${stat.toUpperCase()} this turn.`);
      }
      return true;
    }

    case 'draw': {
      if (state.rules.loseOnEmptyDeck && ps.deck.length < (e.amount as number)) {
        loseGame(state, me, 'no cards left to draw');
        return true;
      }
      const drawn = ps.deck.splice(0, e.amount as number);
      ps.hand.push(...drawn);
      log(state, `${me} draws ${drawn.length} card(s).`);
      return true;
    }

    case 'move': {
      if (e.from === 'hand' && (e.to === 'deck_top' || e.to === 'exclusion')) {
        const toTop = e.to === 'deck_top';
        const n = Math.min(e.choose as number, ps.hand.length);
        if (n === 0) return true;
        const picked = ask(state, frame, ps.hand.map((c) => c.uid), n, n, toTop ? `${source}: Choose a card from your hand to put on top of your deck.` : `${source}: Choose a card from your hand to exile.`);
        if (!picked) return false;
        picked.forEach((uid) => moveCard(state, uid, toTop ? 'deck_top' : 'exclusion'));
        log(state, toTop ? `${me} puts ${picked.length} card(s) on top of their deck.` : `${me} exiles ${picked.length} card(s) from their hand.`);
        return true;
      }
      if (e.to === 'owner_hand') {
        const targets = resolveTargets(state, frame, e.target as TargetRef, `${source}: Choose a Character to return to its owner's hand.`);
        if (!targets) return false;
        for (const uid of targets) {
          log(state, `${cardName(state, uid)} returns to its owner's hand.`);
          moveCard(state, uid, 'hand');
        }
        return true;
      }
      break;
    }

    case 'ko': {
      const targets = resolveTargets(state, frame, e.target as TargetRef, `${source}: Choose what to K.O.`);
      if (!targets) return false;
      for (const uid of targets) if (locate(state, uid)?.zone === 'field') ko(state, uid);
      return true;
    }

    case 'summon': {
      if (ps.field.length >= state.rules.maxCharacters) {
        log(state, `${source}: No room in the Character Area, nothing is summoned.`);
        return true;
      }
      if (e.from === 'revealed') {
        const uid = frame.vars.revealed;
        if (uid && locate(state, uid)?.zone === 'deck') {
          moveCard(state, uid, 'field');
          log(state, `${source}: ${cardName(state, uid)} is summoned from the deck.`);
        }
        return true;
      }
      if (e.from === 'deck_or_trash') {
        // EX-Naruto: bis zu 1 [Naruto Uzumaki] aus Deck oder Trash, dessen Effekte negiert sind.
        const pool = [...ps.deck, ...ps.trash].filter((c) => c.uid !== frame.sourceUid && matches(state, c, e.filter as Filter));
        const max = Math.min((e.upTo as number) ?? 1, state.rules.maxCharacters - ps.field.length);
        if (max <= 0 || !pool.length) {
          log(state, `${source}: nothing is summoned.`);
          return true;
        }
        const picked = ask(state, frame, pool.map((c) => c.uid), 0, max, `${source}: Choose up to ${max} card(s) from your deck or trash to summon.`);
        if (!picked) return false;
        for (const uid of picked) {
          const from = locate(state, uid)?.zone === 'deck' ? 'deck' : 'trash';
          moveCard(state, uid, 'field');
          if (e.negated) state.flags.push({ uid, flag: 'effects_negated', untilTurn: Number.MAX_SAFE_INTEGER });
          log(state, `${source}: ${cardName(state, uid)} is summoned from the ${from}${e.negated ? ' with its effects negated' : ''}.`);
        }
        return true;
      }
      if (e.from === 'trash') {
        const options = ps.trash.filter((c) => matches(state, c, e.filter as Filter)).map((c) => c.uid);
        // Experimentell (optionalTrashSummon): Der Spieler bestätigt die Auswahl selbst, auch wenn es nur eine
        // Möglichkeit gibt, und darf auch keinen Character wählen.
        const optional = state.rules.optionalTrashSummon;
        const picked = optional
          ? askAlways(state, frame, options, 0, e.choose as number, `${source}: Choose a Character from your trash to summon (or none).`)
          : ask(state, frame, options, e.choose as number, e.choose as number, `${source}: Choose a Character from your trash.`);
        if (!picked) return false;
        for (const uid of picked) {
          moveCard(state, uid, 'field');
          log(state, `${source}: ${cardName(state, uid)} is summoned from the trash.`);
        }
        return true;
      }
      break;
    }

    case 'summon_self': {
      const loc = locate(state, frame.sourceUid);
      if (loc?.zone === 'support' || loc?.zone === 'hand') {
        if (ps.field.length >= state.rules.maxCharacters) {
          log(state, `${source}: No room in the Character Area.`);
        } else {
          moveCard(state, frame.sourceUid, 'field');
          log(state, `${source} is summoned to the Character Area.`);
        }
      }
      return true;
    }

    case 'interrupt_attack': {
      if (state.attack) {
        state.attack.interrupted = true;
        log(state, `${source} interrupts the attack.`);
      }
      return true;
    }

    case 'gain_life':
      ps.life += e.amount as number;
      log(state, `${me} gains ${e.amount} Life (now ${ps.life}).`);
      return true;

    case 'lose_life':
      ps.life -= e.amount as number;
      log(state, `${me} loses ${e.amount} Life (now ${ps.life}).`);
      return true;

    case 'negate': {
      const uid = frame.vars.triggeringUid;
      if (uid) {
        state.negated.push(uid);
        log(state, `${source} negates ${cardName(state, uid)}.`);
      }
      return true;
    }

    case 'grant_keyword': {
      const targets = resolveTargets(state, frame, e.target as TargetRef, `${source}: Choose a target.`);
      if (!targets) return false;
      for (const uid of targets) state.flags.push({ uid, flag: e.keyword as string, untilTurn: state.turn });
      if (targets.length) log(state, `${targets.map((u) => cardName(state, u)).join(', ')} gain ${e.keyword}.`);
      return true;
    }

    case 'choose': {
      const spec: TargetSpec = { types: e.types as string[], owner: e.owner as TargetSpec['owner'], choose: (e.count as number) ?? 1 };
      const picked = resolveTargets(state, frame, spec, `${source}: Choose a Leader or Character.`);
      if (!picked) return false;
      frame.vars.target = picked;
      return true;
    }

    case 'reveal_top': {
      const top = ps.deck[0];
      frame.vars.revealed = top?.uid ?? null;
      if (top) ps.checked = top.cardId;
      log(state, top ? `${me} reveals ${getCard(top.cardId).name}.` : `${me} has no cards left in their deck.`);
      // Annahme: Die aufgedeckte Karte bleibt oben auf dem Deck, falls sie nicht genutzt wird.
      return true;
    }

    case 'ready_summon_card': {
      // Gaara: Summon-Karte wieder aktiv, damit in diesem Zug noch ein Character beschworen werden kann.
      ps.summonCardRested = false;
      ps.summonsThisTurn = Math.max(0, ps.summonsThisTurn - 1);
      log(state, `${me}'s Summon card is active again.`);
      return true;
    }

    case 'if': {
      if (evalCondition(state, frame, e.condition as Record<string, unknown>)) {
        frame.effects = [...frame.effects.slice(0, frame.index + 1), ...(e.then as Effect[]), ...frame.effects.slice(frame.index + 1)];
      }
      return true;
    }

    case 'cannot_attack': {
      const targets = resolveTargets(state, frame, e.target as TargetRef, `${source}: Choose a target.`);
      if (!targets) return false;
      for (const uid of targets) {
        state.flags.push({ uid, flag: 'cannot_attack', untilTurn: untilNextTurnOf(state, me, 'opponent') });
        log(state, `${cardName(state, uid)} cannot attack during the opponent's next turn.`);
      }
      return true;
    }

    case 'restriction': {
      state.flags.push({ uid: me, flag: e.rule as string, untilTurn: untilNextTurnOf(state, me, 'self') });
      log(state, `${me} cannot turn Chakra face-up until the end of their next turn.`);
      return true;
    }

    case 'protect': {
      const targets = resolveTargets(state, frame, e.target as TargetRef, `${source}: Choose a Character to protect.`);
      if (!targets) return false;
      for (const uid of targets) {
        state.flags.push({ uid, flag: 'protected_from_opponent_support', untilTurn: state.turn });
        log(state, `${cardName(state, uid)} is protected from opponent Support effects this turn.`);
      }
      return true;
    }
  }

  log(state, `Note: effect "${e.do}" is not implemented yet and is skipped.`);
  return true;
}
