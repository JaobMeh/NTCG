// Stresstest: spielt viele Partien mit zufälligen, erlaubten Aktionen und prüft dabei Regeln, die immer gelten müssen.
// Start: npx tsx scripts/fuzz.ts [Anzahl Partien] [Startwert]
import { CARDS, TESTMODE_RULES, createView, getCard, tryAction, whoActs, type Action, type CardInstance, type DeckList, type GameState, type PlayerId } from '../src/index.ts';
import { createGame } from '../src/engine/game.ts';

const GAMES = Number(process.argv[2] ?? 2000);
let seed = Number(process.argv[3] ?? 1);
const rnd = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
const shuffle = <T,>(a: T[]): T[] => a.map((x) => [rnd(), x] as const).sort((p, q) => p[0] - q[0]).map((p) => p[1]);

function randomDeck(leaderId: string): DeckList {
  const color = getCard(leaderId).color;
  const pool = CARDS.filter((c) => (c.type === 'character' || c.type === 'ex_character') && c.color === color).map((c) => c.id);
  return { leaderId, cardIds: Array.from({ length: 50 }, () => pick(pool)) };
}

const problems = new Map<string, { count: number; example: string }>();
function problem(kind: string, detail: string) {
  const p = problems.get(kind);
  if (p) p.count++;
  else problems.set(kind, { count: 1, example: detail });
}

function allCards(g: GameState, p: PlayerId): CardInstance[] {
  const ps = g.players[p];
  return [...ps.deck, ...ps.hand, ...ps.field, ...ps.support, ...ps.trash, ...ps.exclusion];
}

function checkInvariants(g: GameState, ctx: string) {
  for (const p of ['p1', 'p2'] as const) {
    const cards = allCards(g, p);
    if (cards.length !== 50) problem('card count', `${ctx}: ${p} has ${cards.length} cards`);
    const uids = new Set(cards.map((c) => c.uid));
    if (uids.size !== cards.length) problem('duplicate uid', ctx);
    if (cards.some((c) => c.owner !== p)) problem('wrong owner zone', ctx);
    const ps = g.players[p];
    if (ps.field.length > g.rules.maxCharacters) problem('field over max', `${ctx}: ${ps.field.length}`);
    if (ps.support.length > g.rules.maxSupports) problem('support over max', `${ctx}: ${ps.support.length}`);
    if (ps.chakra.length !== 5) problem('chakra count', ctx);
    if (ps.field.some((c) => c.faceDown)) problem('face-down card on field', ctx);
    if (ps.trash.some((c) => c.rested || c.damage)) problem('trash card keeps state', ctx);
    if (ps.field.some((c) => c.damage >= (getCard(c.cardId).hp ?? 99))) problem('character with 0 HP still on field', ctx);
    if (ps.field.some((c) => getCard(c.cardId).type !== 'character' && getCard(c.cardId).type !== 'ex_character')) problem('non-character on field', ctx);
  }
  if (g.phase !== 'gameOver') {
    if (!g.pending && (g.stack.length || g.flow.length)) problem('engine stopped with work left', `${ctx}: stack ${g.stack.length} flow ${g.flow.length}`);
    if (g.pending?.kind === 'choose' && g.pending.options.length === 0) problem('choose without options', ctx);
    if (g.pending?.kind === 'choose' && (g.pending.min > g.pending.max || g.pending.max > g.pending.options.length)) problem('choose min/max wrong', ctx);
  }
  // Sicht: verdeckte Karten dürfen nicht durchsickern
  for (const me of ['p1', 'p2'] as const) {
    const v = createView(g, me);
    const opp = me === 'p1' ? 'p2' : 'p1';
    if (v.players[opp].hand.some((c) => !('hidden' in c))) problem('opponent hand visible', ctx);
    if (v.players[opp].support.some((c) => 'cardId' in c && (c as CardInstance).faceDown)) problem('face-down support visible', ctx);
  }
}

/** Alle Aktionen, die der handelnde Spieler gerade versuchen könnte. */
function candidates(g: GameState): Action[] {
  const p = whoActs(g);
  const ps = g.players[p];
  const opp = g.players[p === 'p1' ? 'p2' : 'p1'];
  if (g.pending?.kind === 'choose') {
    const { options, min, max } = g.pending;
    const n = min + Math.floor(rnd() * (max - min + 1));
    return [{ type: 'choose', player: p, uids: shuffle(options).slice(0, n) }];
  }
  if (g.pending?.kind === 'response') {
    return [{ type: 'pass', player: p }, ...g.pending.options.map((uid) => ({ type: 'activateSupport' as const, player: p, uid }))];
  }
  if (g.phase === 'mulligan') return [{ type: 'mulligan', player: p, redraw: rnd() < 0.3 }];
  const acts: Action[] = [];
  for (const c of ps.hand) {
    acts.push({ type: 'summon', player: p, uid: c.uid, faceDown: false }, { type: 'summon', player: p, uid: c.uid, faceDown: true });
    acts.push({ type: 'activateSupport', player: p, uid: c.uid });
    const card = getCard(c.cardId);
    if (card.summonRequirement) {
      const k = card.summonRequirement.cost.length;
      for (let i = 0; i < 4; i++) acts.push({ type: 'summonEx', player: p, uid: c.uid, costTargets: shuffle(ps.field.map((f) => f.uid)).slice(0, k) });
    }
  }
  for (const c of ps.support) acts.push({ type: 'activateSupport', player: p, uid: c.uid });
  for (const c of [ps.leader, ...ps.field]) {
    (getCard(c.cardId).skills ?? []).forEach((s, i) => s.trigger === 'activate_main' && acts.push({ type: 'activateSkill', player: p, uid: c.uid, skillIndex: i }));
    acts.push({ type: 'attack', player: p, attackerUid: c.uid, target: 'leader' });
    for (const t of opp.field) acts.push({ type: 'attack', player: p, attackerUid: c.uid, target: t.uid });
  }
  acts.push({ type: 'recovery', player: p }, { type: 'battlePhase', player: p });
  return acts;
}

let finished = 0;
let totalActions = 0;
const errorsSeen = new Map<string, number>();
const leaders = CARDS.filter((c) => c.type === 'leader' && CARDS.some((x) => x.color === c.color && x.type === 'character'));

for (let gi = 0; gi < GAMES; gi++) {
  const l1 = pick(leaders).id;
  const l2 = pick(leaders).id;
  let g: GameState;
  try {
    g = createGame({ decks: { p1: randomDeck(l1), p2: randomDeck(l2) }, seed: gi + 1, firstPlayer: rnd() < 0.5 ? 'p1' : 'p2', rules: TESTMODE_RULES });
  } catch (e) {
    problem('createGame failed', String(e));
    continue;
  }
  checkInvariants(g, `game ${gi} start`);
  for (let step = 0; step < 400 && g.phase !== 'gameOver'; step++) {
    const acts = shuffle(candidates(g));
    let moved = false;
    for (const a of acts.slice(0, 30)) {
      let r;
      try {
        r = tryAction(g, a);
      } catch (e) {
        problem('engine crash', `game ${gi} step ${step} ${JSON.stringify(a)}: ${(e as Error).stack?.split('\n').slice(0, 3).join(' | ')}`);
        continue;
      }
      if (r.ok) {
        // Rush-Prüfung: ein Angriff mit Rush darf nicht an der Beschwörungsschwäche scheitern
        g = r.state;
        totalActions++;
        moved = true;
        checkInvariants(g, `game ${gi} step ${step} after ${a.type}`);
        break;
      } else {
        errorsSeen.set(r.error, (errorsSeen.get(r.error) ?? 0) + 1);
        if (a.type === 'attack' && /summoned this turn/.test(r.error)) {
          const inst = [...g.players[a.player].field].find((c) => c.uid === a.attackerUid);
          if (inst && getCard(inst.cardId).keywords?.includes('rush') && !g.flags.some((f) => f.uid === inst.uid && f.flag === 'effects_negated')) {
            problem('rush keyword ignored', `game ${gi}: ${getCard(inst.cardId).name}`);
          }
        }
      }
    }
    if (!moved && !g.pending && g.phase !== 'mulligan') {
      const r = tryAction(g, { type: 'endTurn', player: g.activePlayer });
      if (r.ok) g = r.state;
      else {
        problem('stuck: cannot end turn', `game ${gi} step ${step}: ${r.error}`);
        break;
      }
    } else if (!moved) {
      problem('stuck: no action works', `game ${gi} step ${step}: pending ${JSON.stringify(g.pending)?.slice(0, 200)}`);
      break;
    }
    // ab und zu den Zug beenden, damit Partien vorankommen
    if (!g.pending && g.phase !== 'gameOver' && g.phase !== 'mulligan' && rnd() < 0.12) {
      const r = tryAction(g, { type: 'endTurn', player: g.activePlayer });
      if (r.ok) g = r.state;
    }
  }
  if (g.phase === 'gameOver') finished++;
}

console.log(`${GAMES} games, ${finished} finished, ${totalActions} actions`);
console.log(problems.size ? 'PROBLEMS:' : 'No problems found.');
for (const [k, v] of problems) console.log(`- ${k}: ${v.count}× e.g. ${v.example}`);
console.log('Most common refusals:');
[...errorsSeen].sort((a, b) => b[1] - a[1]).slice(0, 25).forEach(([e, n]) => console.log(`  ${n}× ${e}`));
