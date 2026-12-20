// Das Spielfeld, aufgebaut wie die Spielmatte: Character-, Support- und Chakra-Bereich untereinander,
// daneben Deck, Leader, Trash, Summon-Karte und Ausschluss-Bereich. Der Gegner ist gespiegelt.
//
// Bedienung:
// - Karte anklicken → Aktionsmenü direkt am Mauszeiger.
// - Karten ziehen: aus der Hand in den Character-Bereich (beschwören) oder Support-Bereich (verdeckt legen),
//   eigene Characters/Leader auf ein gegnerisches Ziel (angreifen).
// - Alle Entscheidungen (Mulligan, Auswahl, Support-Kette, Angriffsziel, Spielende) erscheinen als verschiebbares Fenster in der Mitte.
// - Escape bricht ab.
import { useEffect, useMemo, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { getCard, hasRush, ownTurnNumber, type CardInstance, type GameState, type GameView, type PlayerId, type VisibleCard } from '@naruto-tcg/shared';
import { CardView } from '../CardView.tsx';
import { CARD_BACK, MiniCard, type Badge } from './MiniCard.tsx';
import { PileStack } from './PileStack.tsx';
import { FloatingDialog } from './FloatingDialog.tsx';
import { DragGhost, EMPTY_DRAG_IMAGE } from './DragGhost.tsx';
import { ReactionBanner } from './ReactionBanner.tsx';
import { findCard, hasFlag, nameLog, opponentOf, stat, visible, type PlayerAction, type ZoneName } from './helpers.ts';

export interface BoardProps {
  view: GameView;
  names: Record<PlayerId, string>;
  act: (a: PlayerAction) => void;
  error: string | null;
  onDismissError: () => void;
  showImages: boolean;
  onLeave: () => void;
  onRestart?: () => void;
  notice?: string | null;
  localMode?: boolean;
}

type Mode = null | { kind: 'attack'; attacker: string } | { kind: 'exCost'; uid: string; needed: number; picked: string[] };
interface MenuItem {
  label: string;
  run: () => void;
}
interface Drag {
  uid: string;
  zone: ZoneName;
  cardId: string;
  start: { x: number; y: number };
}
/** Was rechts in der Vorschau steht: eine echte Karte (uid) oder eine feste Karte wie Chakra/Summon. */
type Preview = { uid: string } | { cardId: string; note: string } | null;

const TIMING_LABEL: Record<string, string> = {
  during_your_main: 'During Your Main',
  during_opponents_attack: "During Your Opponent's Attack",
  support_activated: 'Support Activated',
  quick: 'Quick',
};

// Regelbuch v1.4: Start, Refresh, Draw, Main, End. Battle nur, wenn die Option separateBattlePhase an ist.
const ALL_PHASES = ['Start', 'Refresh', 'Draw', 'Main', 'Battle', 'End'] as const;

export function Board({ view, names, act, error, onDismissError, showImages, onLeave, onRestart, notice, localMode }: BoardProps) {
  const me = view.me;
  const opp = opponentOf(me);
  const [preview, setPreview] = useState<Preview>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; uid: string } | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [picks, setPicks] = useState<string[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [trashOf, setTrashOf] = useState<PlayerId | null>(null);

  const pending = view.pending;
  const myPending = pending && pending.player === me ? pending : null;
  const inTurn = (view.phase === 'main' || view.phase === 'battle') && view.activePlayer === me && !pending;
  const canAct = inTurn;
  const inMain = inTurn && view.phase === 'main';
  const attacksAllowed = view.turn > view.rules.noAttacksUntilTurn;
  // Die Sicht hat dieselben Felder, die die Engine-Hilfen lesen (Flags, Modifikatoren, aktiver Spieler).
  const asState = view as unknown as GameState;
  /** Gerade beschworen und ohne Rush: kann diesen Zug noch nicht angreifen. */
  const summonSick = (inst: CardInstance, owner: PlayerId) => inst.summonedTurn === view.turn && !hasRush(asState, inst, owner);
  /** Darf dieser eigene Leader/Character jetzt angreifen? (Gleiche Prüfungen wie die Engine) */
  const canAttackWith = (inst: CardInstance, zone: ZoneName) =>
    attacksAllowed && !inst.rested && !hasFlag(view, inst.uid, 'cannot_attack') && (zone === 'leader' || !summonSick(inst, me));

  useEffect(() => {
    setPreview(null);
    setMenu(null);
  }, [me]);
  useEffect(() => {
    setPicks([]);
    setMode(null);
    setMenu(null);
  }, [view.turn, pending?.prompt, pending?.player, me]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu(null);
        setMode(null);
        setTrashOf(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------- Ziele und Hervorhebungen ----------

  function attackTargetsFor(): Set<string> {
    const ps = view.players[opp];
    const t = new Set<string>([ps.leader.uid]);
    ps.field.forEach((c) => (!view.rules.attackOnlyRestedCharacters || c.rested) && t.add(c.uid));
    return t;
  }

  const attackTargets = useMemo(() => {
    const attacking = mode?.kind === 'attack' || (drag && (drag.zone === 'field' || drag.zone === 'leader'));
    return attacking ? attackTargetsFor() : new Set<string>();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, drag, view]);

  const highlightSet = useMemo(() => {
    if (attackTargets.size) return attackTargets;
    if (mode?.kind === 'exCost') return new Set(view.players[me].field.map((c) => c.uid).filter((u) => !mode.picked.includes(u)));
    if (myPending) return new Set(myPending.options);
    return new Set<string>();
  }, [attackTargets, mode, myPending, view, me]);

  // ---------- Aktionen pro Karte ----------

  function actionsFor(uid: string): MenuItem[] {
    const f = findCard(view, uid);
    const inst = visible(f?.card);
    if (!f || !inst || f.owner !== me || !canAct) return [];
    const card = getCard(inst.cardId);
    const skills = card.skills ?? [];
    const items: MenuItem[] = [];
    const ps = view.players[me];

    const support = skills.find((s) => s.trigger === 'support');
    const mainSupport = support && (support.timing === 'during_your_main' || support.timing === 'quick');
    if (f.zone === 'hand' && inMain) {
      if (card.type === 'character') {
        if (!ps.summonCardRested) items.push({ label: 'Summon', run: () => act({ type: 'summon', uid, faceDown: false }) });
        if (support) items.push({ label: 'Set as Support (face-down)', run: () => act({ type: 'summon', uid, faceDown: true }) });
        if (support && mainSupport && view.rules.supportFromHand) {
          items.push({ label: `Use ${support.name} from hand (${support.cost?.chakra ?? 0} Chakra)`, run: () => act({ type: 'activateSupport', uid }) });
        }
      }
      if (card.type === 'ex_character' && card.summonRequirement && ps.field.length >= card.summonRequirement.cost.length) {
        const needed = card.summonRequirement.cost.length;
        items.push({ label: 'EX Summon …', run: () => setMode({ kind: 'exCost', uid, needed, picked: [] }) });
      }
    }
    if (f.zone === 'field' || f.zone === 'leader') {
      if (canAttackWith(inst, f.zone)) items.push({ label: 'Attack …', run: () => setMode({ kind: 'attack', attacker: uid }) });
      if (inMain) {
        skills.forEach((s, i) => {
          if (s.trigger !== 'activate_main') return;
          const cost = s.cost?.chakra ? ` (${s.cost.chakra} Chakra)` : '';
          items.push({ label: `Activate: Main${cost}`, run: () => act({ type: 'activateSkill', uid, skillIndex: i }) });
        });
      }
      if (f.zone === 'leader' && !inst.rested && ownTurnNumber(asState, me) >= view.rules.recoveryFromTurn) {
        items.push({ label: 'Recovery: rest Leader, all Chakra face-up', run: () => act({ type: 'recovery' }) });
      }
    }
    if (f.zone === 'support' && inMain && support && mainSupport) {
      items.push({ label: `Activate ${support.name} (${support.cost?.chakra ?? 0} Chakra)`, run: () => act({ type: 'activateSupport', uid }) });
    }
    return items;
  }

  // ---------- Klicks ----------

  function clickCard(e: MouseEvent, uid: string, owner: PlayerId, zone: ZoneName) {
    e.stopPropagation();
    if (mode?.kind === 'attack' && attackTargets.has(uid)) {
      act({ type: 'attack', attackerUid: mode.attacker, target: zone === 'leader' ? 'leader' : uid });
      setMode(null);
      return;
    }
    if (mode?.kind === 'exCost' && owner === me && zone === 'field' && !mode.picked.includes(uid)) {
      const picked = [...mode.picked, uid];
      if (picked.length >= mode.needed) {
        act({ type: 'summonEx', uid: mode.uid, costTargets: picked });
        setMode(null);
      } else setMode({ ...mode, picked });
      return;
    }
    if (myPending?.kind === 'choose' && myPending.options.includes(uid)) {
      if (myPending.min === 1 && myPending.max === 1) act({ type: 'choose', uids: [uid] });
      else setPicks((p) => (p.includes(uid) ? p.filter((x) => x !== uid) : p.length < myPending.max ? [...p, uid] : p));
      return;
    }
    if (myPending?.kind === 'response' && myPending.options.includes(uid)) {
      act({ type: 'activateSupport', uid });
      return;
    }
    setPreview({ uid });
    setMenu(actionsFor(uid).length ? { x: e.clientX, y: e.clientY, uid } : null);
  }

  // ---------- Drag & Drop ----------

  function startDrag(e: DragEvent, uid: string, zone: ZoneName) {
    e.dataTransfer.setData('text/plain', uid);
    e.dataTransfer.effectAllowed = 'move';
    if (EMPTY_DRAG_IMAGE) e.dataTransfer.setDragImage(EMPTY_DRAG_IMAGE, 0, 0);
    setMenu(null);
    const cardId = visible(findCard(view, uid)?.card)?.cardId ?? '';
    setDrag({ uid, zone, cardId, start: { x: e.clientX, y: e.clientY } });
  }

  function canDrag(c: VisibleCard, owner: PlayerId, zone: ZoneName): boolean {
    const inst = visible(c);
    if (!inst || owner !== me || !canAct) return false;
    if (zone === 'hand') return view.phase === 'main';
    if (zone === 'field' || zone === 'leader') return canAttackWith(inst, zone);
    return false;
  }

  /** Darf die gezogene Karte in diesen Bereich (eigener Character-/Support-Bereich)? */
  function zoneAccepts(owner: PlayerId, zone: 'field' | 'support'): boolean {
    if (!drag || drag.zone !== 'hand' || owner !== me) return false;
    const inst = visible(findCard(view, drag.uid)?.card);
    if (!inst) return false;
    const card = getCard(inst.cardId);
    const ps = view.players[me];
    if (zone === 'field') return (card.type === 'ex_character' && ps.field.length >= (card.summonRequirement?.cost.length ?? 99)) || (card.type === 'character' && !ps.summonCardRested);
    return card.type === 'character' && !!card.skills?.some((s) => s.trigger === 'support') && ps.support.length < view.rules.maxSupports;
  }

  function dropOnZone(owner: PlayerId, zone: 'field' | 'support') {
    if (!drag || !zoneAccepts(owner, zone)) return;
    const inst = visible(findCard(view, drag.uid)?.card)!;
    const card = getCard(inst.cardId);
    if (zone === 'field' && card.type === 'ex_character' && card.summonRequirement) {
      setMode({ kind: 'exCost', uid: inst.uid, needed: card.summonRequirement.cost.length, picked: [] });
    } else {
      act({ type: 'summon', uid: inst.uid, faceDown: zone === 'support' });
    }
    setDrag(null);
  }

  function dropOnCard(uid: string, zone: ZoneName) {
    if (!drag || !attackTargets.has(uid)) return;
    act({ type: 'attack', attackerUid: drag.uid, target: zone === 'leader' ? 'leader' : uid });
    setDrag(null);
  }

  // ---------- Bausteine ----------

  function badgesFor(inst: CardInstance, zone: ZoneName): Badge[] {
    const b: Badge[] = [];
    if (zone !== 'field' && zone !== 'leader') return b;
    const card = getCard(inst.cardId);
    if (inst.damage > 0 && card.hp) b.push({ text: `HP ${card.hp - inst.damage}/${card.hp}`, kind: 'dmg' });
    const pow = stat(view, inst, 'pow');
    if (pow !== (card.pow ?? 0)) b.push({ text: `POW ${pow}`, kind: 'buff' });
    const dmg = stat(view, inst, 'dmg');
    if (dmg !== (card.dmg ?? 0)) b.push({ text: `DMG ${dmg}`, kind: 'buff' });
    if (hasFlag(view, inst.uid, 'rush')) b.push({ text: 'Rush', kind: 'buff' });
    if (hasFlag(view, inst.uid, 'cannot_attack')) b.push({ text: 'no attack', kind: 'dmg' });
    if (hasFlag(view, inst.uid, 'protected_from_opponent_support')) b.push({ text: 'protected', kind: 'buff' });
    if (hasFlag(view, inst.uid, 'effects_negated')) b.push({ text: 'negated', kind: 'dmg' });
    return b;
  }

  function renderCard(c: VisibleCard, owner: PlayerId, zone: ZoneName, small = false) {
    const inst = visible(c);
    const draggable = canDrag(c, owner, zone);
    const isTarget = !!drag && attackTargets.has(c.uid);
    return (
      <MiniCard
        key={c.uid}
        cardId={inst?.cardId ?? null}
        showImages={showImages}
        small={small}
        rested={!!inst?.rested && (zone === 'field' || zone === 'leader')}
        sick={!!inst && zone === 'field' && summonSick(inst, owner)}
        faceDown={!!inst && inst.faceDown && zone === 'support'}
        selected={
          (preview && 'uid' in preview && preview.uid === c.uid) ||
          picks.includes(c.uid) ||
          (mode?.kind === 'exCost' && mode.picked.includes(c.uid)) ||
          (mode?.kind === 'attack' && mode.attacker === c.uid)
        }
        highlight={highlightSet.has(c.uid)}
        dropTarget={isTarget}
        dimmed={drag?.uid === c.uid}
        badges={inst ? badgesFor(inst, zone) : []}
        onClick={(e) => clickCard(e, c.uid, owner, zone)}
        onHover={() => inst && !menu && setPreview({ uid: c.uid })}
        draggable={draggable}
        onDragStart={draggable ? (e) => startDrag(e, c.uid, zone) : undefined}
        onDragEnd={() => setDrag(null)}
        onDragOver={isTarget ? (e) => e.preventDefault() : undefined}
        onDrop={isTarget ? () => dropOnCard(c.uid, zone) : undefined}
      />
    );
  }

  function zoneRow(owner: PlayerId, zone: 'field' | 'support', label: string, cards: VisibleCard[], max: number) {
    const accepts = zoneAccepts(owner, zone);
    return (
      <div
        className={`area ${zone} ${accepts ? 'accepts' : ''}`}
        onDragOver={accepts ? (e) => e.preventDefault() : undefined}
        onDrop={accepts ? () => dropOnZone(owner, zone) : undefined}
      >
        <span className="area-label">{label}</span>
        {cards.map((c) => renderCard(c, owner, zone))}
        {Array.from({ length: Math.max(0, max - cards.length) }, (_, i) => (
          <div key={`empty-${i}`} className="slot-empty" />
        ))}
      </div>
    );
  }

  function renderSide(owner: PlayerId) {
    const ps = view.players[owner];
    const mine = owner === me;
    const topTrash = ps.trash[ps.trash.length - 1];

    const chakraRow = (
      <div className="area chakra-area">
        <span className="area-label">Chakra Area</span>
        {ps.chakra.map((c) => (
          <MiniCard
            key={c.uid}
            cardId={c.faceUp ? 'C-001' : null}
            showImages={showImages}
            small
            dimmed={!c.faceUp}
            title={c.faceUp ? 'Chakra (face-up, ready)' : 'Chakra (face-down, spent)'}
            onHover={() => !menu && setPreview({ cardId: 'C-001', note: c.faceUp ? 'Face-up: ready to pay for Supports and abilities.' : 'Face-down: spent. Only comes back with Recovery.' })}
          />
        ))}
        <div className="summon-slot">
          <MiniCard
            cardId="S-001"
            showImages={showImages}
            small
            rested={ps.summonCardRested}
            title={ps.summonCardRested ? 'Summon Card used' : 'Summon Card ready'}
            onHover={() => !menu && setPreview({ cardId: 'S-001', note: ps.summonCardRested ? 'Rested: a Character was already summoned this turn.' : 'Ready: you can summon one Character.' })}
          />
          <span className="cell-label">Summon</span>
        </div>
      </div>
    );
    const rows = [
      <div key="f">{zoneRow(owner, 'field', 'Character Area', ps.field, view.rules.maxCharacters)}</div>,
      <div key="s">{zoneRow(owner, 'support', 'Support Area', ps.support, view.rules.maxSupports)}</div>,
      <div key="c">{chakraRow}</div>,
    ];
    const info = (
      <div className="cell info">
        <div className={`life ${ps.life <= 5 ? 'low' : ''}`} key={ps.life} title="Life">
          <span className="heart">♥</span> {ps.life}
        </div>
      </div>
    );
    const leaderCell = (
      <div className="cell pile-cell big-cell leader-cell">
        {renderCard(ps.leader, owner, 'leader')}
        <span className="cell-label">Leader Area</span>
      </div>
    );
    const trashCell = (
      <div className="cell pile-cell big-cell clickable-cell" onClick={() => setTrashOf(owner)}>
        <PileStack
          count={ps.trash.length}
          topCardId={topTrash?.cardId ?? null}
          showImages={showImages}
          big
          title={`Trash: ${ps.trash.length} cards (click to view)`}
          onHover={() => topTrash && !menu && setPreview({ uid: topTrash.uid })}
        />
        <span className="cell-label">Trash</span>
      </div>
    );
    const deckCell = (
      <div className="cell pile-cell big-cell">
        <PileStack count={ps.deck} topCardId={null} showImages={showImages} big title={`Deck: ${ps.deck} cards left`} />
        <span className="cell-label">Deck</span>
      </div>
    );
    const exclCell = (
      <div className="cell pile-cell big-cell" title="Exclusion Area (no card uses it yet)">
        <div className="slot-empty">{ps.exclusion.length || ''}</div>
        <span className="cell-label">Exclusion</span>
      </div>
    );
    // Eigene Seite: oben Life, darunter Leader + Deck, dann Trash + Exclusion (alle groß). Gegner gespiegelt.
    // Die Summon-Karte liegt in der Chakra-Reihe.
    const pileRows = [
      <div key="info">{info}</div>,
      <div key="big" className="pile-row big-row">{leaderCell}{deckCell}</div>,
      <div key="big2" className="pile-row big-row">{trashCell}{exclCell}</div>,
    ];

    return (
      <section className={`side ${mine ? 'mine' : 'theirs'} ${view.activePlayer === owner && (view.phase === 'main' || view.phase === 'battle') ? 'active' : ''}`}>
        <div className="player-tag">{names[owner]}</div>
        <div className="main-col">{mine ? rows : [...rows].reverse()}</div>
        <div className="pile-col">{mine ? pileRows : [...pileRows].reverse()}</div>
      </section>
    );
  }

  // ---------- Mittelleiste ----------

  function optionStrip(uids: string[], onPick: (e: MouseEvent, uid: string) => void) {
    return (
      <div className="option-strip">
        {uids.map((uid) => {
          const f = findCard(view, uid);
          const inst = visible(f?.card);
          return (
            <MiniCard
              key={uid}
              cardId={inst?.cardId ?? null}
              showImages={showImages}
              small
              selected={picks.includes(uid)}
              highlight
              onClick={(e) => onPick(e, uid)}
              onHover={() => inst && setPreview({ uid })}
              title={inst ? `${getCard(inst.cardId).name} (${names[f!.owner]})` : undefined}
            />
          );
        })}
      </div>
    );
  }

  function cardNameOf(uid: string) {
    const inst = visible(findCard(view, uid)?.card);
    return inst ? getCard(inst.cardId).name : 'the card';
  }

  // Alle Entscheidungen erscheinen als verschiebbares Fenster in der Bildschirmmitte;
  // in der Steuerleiste steht dann nur ein kurzer Hinweis.
  function decision(hint: string, title: string, body: ReactNode, wide = false) {
    return (
      <>
        <div className="midbar waiting">{hint}</div>
        <FloatingDialog title={title} wide={wide}>
          {body}
        </FloatingDialog>
      </>
    );
  }

  function midbar() {
    const who = localMode ? ` · ${names[me]}` : '';
    if (view.phase === 'gameOver') {
      const text = view.winner === me && !localMode ? 'You win!' : `${names[view.winner!]} wins!`;
      return decision(
        'Game over',
        'Game over',
        <>
          <strong className="dialog-big">{text}</strong>
          {onRestart && <button onClick={onRestart}>New game</button>}
          <button className="secondary" onClick={onLeave}>Back to menu</button>
        </>,
      );
    }
    if (view.phase === 'mulligan') {
      if (!view.players[me].mulliganDone) {
        return decision(
          'Decide on your opening hand …',
          `Mulligan${who}`,
          <>
            <span>
              {me === view.firstPlayer ? 'You go first' : 'You go second'} and may redraw your opening hand once (mulligan).
            </span>
            <button onClick={() => act({ type: 'mulligan', redraw: true })}>Mulligan</button>
            <button className="secondary" onClick={() => act({ type: 'mulligan', redraw: false })}>Keep hand</button>
          </>,
        );
      }
      return <div className="midbar waiting">Waiting for {names[opp]} to decide on a mulligan …</div>;
    }
    if (myPending?.kind === 'choose') {
      const ok = picks.length >= myPending.min && picks.length <= myPending.max;
      return decision(
        'Make your choice …',
        `Choose${who}`,
        <>
          <span>{myPending.prompt}</span>
          {optionStrip(myPending.options, (e, uid) => clickCard(e, uid, findCard(view, uid)?.owner ?? me, findCard(view, uid)?.zone ?? 'field'))}
          {!(myPending.min === 1 && myPending.max === 1) && (
            <button disabled={!ok} onClick={() => act({ type: 'choose', uids: picks })}>
              Confirm ({picks.length} selected{myPending.min !== myPending.max ? `, ${myPending.min}–${myPending.max}` : ''})
            </button>
          )}
          {myPending.min === 0 && (
            <button className="secondary" onClick={() => act({ type: 'choose', uids: [] })}>
              Choose none
            </button>
          )}
        </>,
        true,
      );
    }
    if (myPending?.kind === 'response') {
      return decision(
        'Respond or pass …',
        `Response${who}`,
        <>
          <span>{myPending.prompt}</span>
          {optionStrip(myPending.options, (_e, uid) => act({ type: 'activateSupport', uid }))}
          <button className="secondary" onClick={() => act({ type: 'pass' })}>Pass</button>
        </>,
        myPending.options.length > 0,
      );
    }
    if (pending) return <div className="midbar waiting">Waiting for {names[pending.player]} …</div>;
    if (mode?.kind === 'attack') {
      return decision(
        'Choose an attack target …',
        'Attack',
        <>
          <span>Choose a target for {cardNameOf(mode.attacker)}: the opponent's Leader or a rested Character.</span>
          <button className="secondary" onClick={() => setMode(null)}>Cancel</button>
        </>,
      );
    }
    if (mode?.kind === 'exCost') {
      const card = getCard(visible(findCard(view, mode.uid)?.card)!.cardId);
      return decision(
        'Choose Characters for the EX Summon …',
        'EX Summon',
        <>
          <span>
            {card.name}: choose {mode.needed} Character(s) on your field ({mode.picked.length}/{mode.needed}). {card.summonRequirement?.text}
          </span>
          <button className="secondary" onClick={() => setMode(null)}>Cancel</button>
        </>,
      );
    }
    const yourTurn = view.activePlayer === me;
    const current = view.phase === 'battle' ? 'Battle' : 'Main';
    const phases = ALL_PHASES.filter((p) => p !== 'Battle' || view.rules.separateBattlePhase);
    return (
      <div className="midbar">
        <span className="turn-chip">Turn {view.turn}</span>
        <span>{yourTurn && !localMode ? 'Your turn' : `${names[view.activePlayer]}'s turn`}</span>
        <span className="phases">
          {phases.map((p) => (
            <span key={p} className={`phase ${p === current ? 'current' : ''} ${phases.indexOf(p) < phases.indexOf(current) ? 'done' : ''}`}>
              {p}
            </span>
          ))}
        </span>
        {!attacksAllowed && <span className="note">No attacks on each player's first turn</span>}
        {inMain && view.rules.separateBattlePhase && attacksAllowed && (
          <button className="secondary" onClick={() => act({ type: 'battlePhase' })}>
            Battle Phase →
          </button>
        )}
        {canAct && (
          <button className="end-turn" onClick={() => act({ type: 'endTurn' })}>
            End turn
          </button>
        )}
      </div>
    );
  }

  // ---------- Vorschau ----------

  function previewPanel() {
    if (!preview) {
      return (
        <div className="hint">
          <p>Hover a card to see it large here.</p>
          <p>
            <b>Click</b> one of your cards to see its actions. You can also <b>drag</b> cards: from your hand to the Character
            or Support Area, or an attacker onto a target.
          </p>
        </div>
      );
    }
    if ('cardId' in preview) {
      return (
        <div className="detail">
          <div className="detail-card">
            <CardView card={getCard(preview.cardId)} showImages={showImages} />
          </div>
          <div className="detail-meta">{preview.note}</div>
        </div>
      );
    }
    const f = findCard(view, preview.uid);
    const inst = visible(f?.card);
    if (!f || !inst) return <div className="hint">Face-down card.</div>;
    const card = getCard(inst.cardId);
    const support = card.skills?.find((s) => s.trigger === 'support');
    return (
      <div className="detail">
        <div className="detail-card">
          <CardView card={card} showImages={showImages} />
        </div>
        <div className="detail-meta">
          <b>{names[f.owner]}</b> · {zoneLabel(f.zone)}
          {(f.zone === 'field' || f.zone === 'leader') && (
            <div>
              DMG {stat(view, inst, 'dmg')} · POW {stat(view, inst, 'pow')}
              {card.hp ? ` · HP ${card.hp - inst.damage}/${card.hp}` : ''}
              {inst.rested ? ' · rested' : ''}
            </div>
          )}
          {support && (
            <div>
              Support “{support.name}”: {TIMING_LABEL[support.timing ?? ''] ?? support.timing}, {support.cost?.chakra ?? 0} Chakra
            </div>
          )}
          {card.summonRequirement && <div>Summon requirement: {card.summonRequirement.text}</div>}
          {card.pruefen && <div className="warn">To check: {card.pruefen}</div>}
        </div>
      </div>
    );
  }

  // ---------- Seite ----------

  const myHand = view.players[me].hand;
  const oppHand = view.players[opp].hand.length;
  const menuItems = menu ? actionsFor(menu.uid) : [];

  return (
    <div className="game" onClick={() => setMenu(null)}>
      {error && (
        <div className="toast" onClick={onDismissError}>
          {error} <small>(click to close)</small>
        </div>
      )}
      {notice && <div className="toast info">{notice}</div>}
      <ReactionBanner view={view} names={names} showImages={showImages} localMode={localMode} />
      {drag?.cardId && <DragGhost cardId={drag.cardId} showImages={showImages} start={drag.start} />}

      <aside className="hand-col" onClick={(e) => e.stopPropagation()}>
        <div className="panel-top">
          <button className="secondary small" onClick={onLeave}>Menu</button>
          {localMode && <span className="perspective">Viewing: {names[me]}</span>}
        </div>
        <div className="preview-box left-preview">{previewPanel()}</div>
        <h3>{localMode ? `${names[me]}'s hand` : 'Your hand'} ({myHand.length})</h3>
        {/* Hand als aufgefächerte Reihe: Karten überlappen, beim Überfahren kommt eine Karte nach vorne. */}
        <div className="hand-fan" style={{ ['--n' as string]: myHand.length }}>
          {myHand.map((c, i) => (
            <div key={c.uid} className="fan-slot" style={{ ['--i' as string]: i }}>
              {renderCard(c, me, 'hand')}
            </div>
          ))}
          {myHand.length === 0 && <span className="hint">No cards in hand.</span>}
        </div>
      </aside>

      <main className="table">
        {renderSide(opp)}
        {renderSide(me)}
      </main>

      {/* Neben dem Feld: Hand des Gegners. Ganz rechts: Steuerleiste über dem Spielverlauf. */}
      <aside className="panel opp-col" onClick={(e) => e.stopPropagation()}>
        <div className="opp-fan" style={{ ['--n' as string]: oppHand }} title={`${names[opp]}: ${oppHand} cards in hand`}>
          {Array.from({ length: oppHand }, (_, i) => (
            <div key={i} className={`opp-fan-card ${showImages ? 'has-img' : ''}`} style={{ ['--i' as string]: i }}>
              {showImages ? <img src={CARD_BACK} alt="" draggable={false} /> : <div className="swirl" />}
            </div>
          ))}
        </div>
        <div className="opp-fan-count">
          <b>{oppHand}</b> <span>{names[opp]}'s hand</span>
        </div>
      </aside>

      <div className="right-stack">
        <aside className="control-bar" onClick={(e) => e.stopPropagation()}>
          {midbar()}
        </aside>
        <aside className="panel right-panel" onClick={(e) => e.stopPropagation()}>
          <h3>Game log</h3>
          <ol className="log" reversed>
            {[...view.log].reverse().slice(0, 80).map((l, i) => (
              <li key={view.log.length - i}>{nameLog(l, names)}</li>
            ))}
          </ol>
        </aside>
      </div>

      {menu && menuItems.length > 0 && (
        <div
          className="context-menu"
          style={{
            left: Math.min(menu.x + 8, window.innerWidth - 250),
            top: Math.min(menu.y + 8, window.innerHeight - 60 - menuItems.length * 40),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="context-title">{cardNameOf(menu.uid)}</div>
          {menuItems.map((it) => (
            <button
              key={it.label}
              onClick={() => {
                setMenu(null);
                it.run();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}

      {trashOf && (
        <div className="modal" onClick={() => setTrashOf(null)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <h3>{names[trashOf]}'s trash</h3>
            <div className="option-strip wrap">
              {view.players[trashOf].trash.length === 0 && <p>Empty.</p>}
              {view.players[trashOf].trash.map((c) => (
                <MiniCard key={c.uid} cardId={c.cardId} showImages={showImages} onClick={() => setPreview({ uid: c.uid })} onHover={() => setPreview({ uid: c.uid })} />
              ))}
            </div>
            <button onClick={() => setTrashOf(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

function zoneLabel(z: ZoneName): string {
  return { leader: 'Leader Area', hand: 'Hand', field: 'Character Area', support: 'Support Area', trash: 'Trash', exclusion: 'Exclusion Area' }[z];
}
