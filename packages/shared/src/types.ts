// Datenmodell für Karten und Spielzustand.
// Grundlage: Regel-Dokument (Stand 19.12.2026). Offene Regeln stehen in RulesConfig,
// damit sie sich ohne Code-Änderung anpassen lassen, sobald das offizielle Regelheft da ist.

export type Color = 'red' | 'blue' | 'green' | 'yellow' | 'purple' | 'black';
export type CardType = 'leader' | 'character' | 'ex_character' | 'chakra' | 'summon';
export type CardStatus = 'vorschau' | 'spielbar' | 'offiziell';

export type Trigger =
  | 'activate_main'
  | 'on_summon'
  | 'when_attacking'
  | 'continuous'
  | 'support'
  | 'recovery';

export type Timing =
  | 'during_your_main'
  | 'during_opponents_attack'
  | 'support_activated'
  | 'quick'
  | 'your_turn';

/** Ein Baustein eines Karteneffekts, z. B. { do: "draw", amount: 1 }. */
export interface Effect {
  do: string;
  [key: string]: unknown;
}

export interface Skill {
  trigger: Trigger;
  name?: string;
  timing?: Timing;
  oncePerTurn?: boolean;
  cost?: { chakra?: number };
  condition?: unknown;
  text?: string;
  effects?: Effect[];
}

export interface CardDef {
  id: string;
  name: string;
  type: CardType;
  color?: Color | null;
  rarity?: string | null;
  dmg?: number;
  pow?: number;
  hp?: number;
  life?: number;
  traits?: string[];
  keywords?: string[];
  skills?: Skill[];
  summonRequirement?: { text: string; cost: Effect[] };
  text?: string;
  image?: string | null;
  status: CardStatus;
  textLang: string;
  source: string;
  /** Hinweis für das Karten-Team: diese Angaben noch gegen eine offizielle Quelle prüfen. */
  pruefen?: string;
}

export interface RulesConfig {
  deckSize: number;
  startingHand: number;
  drawPerTurn: number;
  firstPlayerFirstTurnDraw: number;
  maxCharacters: number;
  maxSupports: number;
  chakraCount: number;
  /** Ab welcher Zugnummer (gezählt über beide Spieler) der Recovery-Skill erlaubt ist. Annahme. */
  /** Recovery ab dem soundsovielten EIGENEN Zug ("From your second turn or later"). */
  recoveryFromTurn: number;
  summonsPerTurn: number;
  /** Nur der zweite Spieler darf einen Mulligan machen. */
  mulliganOnlySecondPlayer: boolean;
  /** Braucht eine EX-Beschwörung die Summon-Karte? Annahme: nein. */
  exUsesSummonCard: boolean;
  /** Bis einschließlich dieser Zugnummer darf niemand angreifen (Bericht: beide ersten Züge). */
  noAttacksUntilTurn: number;
  /** Characters dürfen nur gegnerische Characters auf Rest angreifen (Bericht). */
  attackOnlyRestedCharacters: boolean;
  /** Höchstens so viele Kopien einer Karte im Deck. Annahme: 4 wie bei anderen Bandai-Spielen. */
  maxCopies: number;
  /** Wessen Deck 0 Karten erreicht, verliert sofort (Regelbuch v1.4). */
  loseOnEmptyDeck: boolean;
  /** Eigene Battle Phase nach der Main Phase (Fan-Grafik). Der erste Angriff wechselt automatisch hinein;
   *  danach kann nicht mehr beschworen werden. Regelbuch v1.4: aus, Beschwören und Angreifen frei abwechselnd. */
  separateBattlePhase: boolean;
  /** Schaden an Characters verschwindet am Ende des Zuges (Regelbuch v1.4). */
  damageResetsEndOfTurn: boolean;
  /** Support Cut-in auch, wenn der Gegner einen Character beschwört oder einen Karteneffekt aktiviert (Regelbuch v1.4). */
  cutInOnSummonAndEffect: boolean;
  /** EXPERIMENTELL: "Summon … from your trash" – der Spieler bestätigt die Wahl immer selbst und darf auch keinen wählen. */
  optionalTrashSummon: boolean;
  /** Supports mit "During Your Main"/"Quick" dürfen im eigenen Zug auch direkt aus der Hand eingesetzt werden (Fan-Grafik). */
  supportFromHand: boolean;
}

export type PlayerId = 'p1' | 'p2';

export interface CardInstance {
  uid: string;
  cardId: string;
  owner: PlayerId;
  rested: boolean;
  faceDown: boolean;
  /** Schaden, den dieser Character bisher erhalten hat. */
  damage: number;
  /** Zug, in dem der Character beschworen wurde (für die Beschwörungsschwäche). */
  summonedTurn: number | null;
}

export interface ChakraCard {
  uid: string;
  faceUp: boolean;
}

export interface PlayerState {
  id: PlayerId;
  leader: CardInstance;
  life: number;
  deck: CardInstance[];
  hand: CardInstance[];
  field: CardInstance[];
  support: CardInstance[];
  trash: CardInstance[];
  /** Ausschluss-Bereich auf der Spielmatte; bisher nutzt ihn keine Karte. */
  exclusion: CardInstance[];
  /** Karten-IDs, die zuletzt für eine EX-Beschwörung geopfert wurden (Anzeige "Sacrifice 1–3"). */
  sacrificed: string[];
  /** Karten-ID, die zuletzt oben vom Deck aufgedeckt wurde (Anzeige "Check"). */
  checked: string | null;
  chakra: ChakraCard[];
  summonCardRested: boolean;
  summonsThisTurn: number;
  mulliganDone: boolean;
}

export type Phase = 'mulligan' | 'main' | 'battle' | 'gameOver';

/** Eine Abfrage, auf die ein Spieler antworten muss, bevor es weitergeht. */
export type Pending =
  | {
      kind: 'choose';
      player: PlayerId;
      prompt: string;
      options: string[];
      min: number;
      max: number;
    }
  | {
      /** Support-Kette: der Spieler darf einen Support hinzufügen oder passen. */
      kind: 'response';
      player: PlayerId;
      prompt: string;
      options: string[];
    };

/** Ein Support in der Kette. Aufgelöst wird rückwärts (der zuletzt hinzugefügte zuerst). */
export interface ChainEntry {
  uid: string;
  controller: PlayerId;
  /** Der Support, der direkt davor in der Kette lag (Ziel von "Negate that card"). */
  triggeringUid?: string;
}

/** Ein Effekt, der gerade abgearbeitet wird (kann für eine Auswahl pausieren). */
export interface EffectFrame {
  controller: PlayerId;
  sourceUid: string;
  fromSupport: boolean;
  effects: Effect[];
  index: number;
  choice?: string[];
  vars: { target?: string[]; revealed?: string | null; triggeringUid?: string };
}

/** Nächste Schritte im Ablauf (Angriff, Reaktionsfenster, Support auflösen). */
export type FlowStep =
  | { kind: 'openChain'; context: 'attack' | 'main' | 'summon' | 'effect'; first: PlayerId; sourceUid?: string; sourcePlayer?: PlayerId }
  | { kind: 'resolveAttack' }
  | { kind: 'resolveSupport'; supportUid: string; triggeringUid?: string }
  | { kind: 'cleanupSupport'; supportUid: string };

/** Für die Anzeige: Ein Support wurde eingesetzt – wer reagiert worauf? */
export interface ReactionEvent {
  id: number;
  player: PlayerId;
  uid: string;
  cardId: string;
  skillName: string;
  /** Worauf reagiert wird: einen anderen Support, einen Angriff, eine Beschwörung, einen aktivierten Effekt –
   *  oder nichts (main = selbst in der eigenen Main Phase eingesetzt). */
  respondsTo: {
    kind: 'support' | 'attack' | 'summon' | 'effect' | 'main';
    player?: PlayerId;
    uid?: string;
    cardId?: string;
    /** Bei einem Angriff: das Ziel. */
    targetCardId?: string;
    targetLeader?: boolean;
  };
}

export interface AttackInfo {
  attackerUid: string;
  attacker: PlayerId;
  target: 'leader' | string;
  interrupted: boolean;
}

export interface StatModifier {
  uid: string;
  stat: 'pow' | 'dmg';
  amount: number;
  untilTurn: number;
}

export interface TimedFlag {
  uid: string;
  flag: string;
  untilTurn: number;
}

export interface GameState {
  rules: RulesConfig;
  turn: number;
  firstPlayer: PlayerId;
  activePlayer: PlayerId;
  phase: Phase;
  players: Record<PlayerId, PlayerState>;
  winner: PlayerId | null;
  rngState: number;
  nextUid: number;
  log: string[];
  pending: Pending | null;
  stack: EffectFrame[];
  flow: FlowStep[];
  attack: AttackInfo | null;
  chain: ChainEntry[];
  chainContext: 'attack' | 'main' | 'summon' | 'effect' | null;
  /** Wie oft hintereinander gepasst wurde; bei 2 wird die Kette aufgelöst. */
  chainPasses: number;
  /** Was die aktuelle Kette ausgelöst hat (Angreifer, beschworene Karte, Karte mit aktiviertem Effekt). */
  chainSource: { uid: string; player: PlayerId } | null;
  /** Die letzten eingesetzten Supports, für die Reaktions-Anzeige (höchstens 20). */
  reactions: ReactionEvent[];
  reactionSeq: number;
  modifiers: StatModifier[];
  /** Zeitlich begrenzte Markierungen, z. B. rush, cannot_attack, protected_from_opponent_support,
   *  oder für Spieler (uid = p1/p2) cannot_flip_chakra_face_up. */
  flags: TimedFlag[];
  usedOncePerTurn: string[];
  negated: string[];
}

export interface DeckList {
  leaderId: string;
  /** Genau rules.deckSize Character- bzw. EX-Character-IDs. */
  cardIds: string[];
}

export type Action =
  | { type: 'mulligan'; player: PlayerId; redraw: boolean }
  | { type: 'summon'; player: PlayerId; uid: string; faceDown: boolean }
  | { type: 'attack'; player: PlayerId; attackerUid: string; target: 'leader' | string }
  | { type: 'summonEx'; player: PlayerId; uid: string; costTargets: string[] }
  | { type: 'activateSkill'; player: PlayerId; uid: string; skillIndex: number }
  | { type: 'activateSupport'; player: PlayerId; uid: string }
  | { type: 'pass'; player: PlayerId }
  | { type: 'choose'; player: PlayerId; uids: string[] }
  | { type: 'recovery'; player: PlayerId }
  | { type: 'battlePhase'; player: PlayerId }
  | { type: 'endTurn'; player: PlayerId };
