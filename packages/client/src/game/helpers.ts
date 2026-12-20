// Kleine Hilfsfunktionen für die Anzeige des Spielfelds.
import { getCard, isHidden, type Action, type CardInstance, type GameView, type PlayerId, type VisibleCard } from '@naruto-tcg/shared';

/** Eine Aktion ohne "player" – der Spieler wird von der Partie (lokal/online) ergänzt. */
export type PlayerAction = Action extends infer A ? (A extends { player: PlayerId } ? Omit<A, 'player'> : never) : never;

export type ZoneName = 'leader' | 'hand' | 'field' | 'support' | 'trash' | 'exclusion';

export interface Found {
  card: VisibleCard;
  owner: PlayerId;
  zone: ZoneName;
}

export const opponentOf = (p: PlayerId): PlayerId => (p === 'p1' ? 'p2' : 'p1');

export function findCard(view: GameView, uid: string): Found | null {
  for (const owner of ['p1', 'p2'] as const) {
    const ps = view.players[owner];
    if (ps.leader.uid === uid) return { card: ps.leader, owner, zone: 'leader' };
    for (const zone of ['hand', 'field', 'support', 'trash', 'exclusion'] as const) {
      const card = (ps[zone] as VisibleCard[]).find((c) => c.uid === uid);
      if (card) return { card, owner, zone };
    }
  }
  return null;
}

export function visible(card: VisibleCard | undefined | null): CardInstance | null {
  return card && !isHidden(card) ? card : null;
}

export function stat(view: GameView, inst: CardInstance, s: 'pow' | 'dmg'): number {
  const base = getCard(inst.cardId)[s] ?? 0;
  return base + view.modifiers.filter((m) => m.uid === inst.uid && m.stat === s && m.untilTurn >= view.turn).reduce((a, m) => a + m.amount, 0);
}

export function hasFlag(view: GameView, uid: string, flag: string): boolean {
  return view.flags.some((f) => f.uid === uid && f.flag === flag && f.untilTurn >= view.turn);
}

/** Ersetzt p1/p2 im Log durch lesbare Namen. */
export function nameLog(line: string, names: Record<PlayerId, string>): string {
  return line.replace(/\bp1\b/g, names.p1).replace(/\bp2\b/g, names.p2);
}
