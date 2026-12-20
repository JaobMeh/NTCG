// Anschauliche Anzeige, wenn ein Support eingesetzt wird: links das, worauf reagiert wird, rechts der Support.
// Neue Einträge aus view.reactions werden nacheinander je ein paar Sekunden gezeigt; Klick schließt sofort.
import { useEffect, useRef, useState } from 'react';
import { getCard, type GameView, type PlayerId, type ReactionEvent } from '@naruto-tcg/shared';
import { MiniCard } from './MiniCard.tsx';

const SHOW_MS = 2800;

function cardName(cardId?: string): string {
  return cardId ? getCard(cardId).name : 'a card';
}

/** Kurzer Satz, worauf reagiert wird, z. B. "Naruto Uzumaki's attack on the Leader". */
function targetText(r: ReactionEvent, who: (p?: PlayerId) => string): string {
  const t = r.respondsTo;
  switch (t.kind) {
    case 'attack':
      return `the attack of ${who(t.player)} ${cardName(t.cardId)} on ${t.targetLeader ? 'the Leader' : cardName(t.targetCardId)}`;
    case 'summon':
      return `${who(t.player)} summon of ${cardName(t.cardId)}`;
    case 'effect':
      return `the effect of ${who(t.player)} ${cardName(t.cardId)}`;
    case 'support':
      return `${who(t.player)} Support ${cardName(t.cardId)}`;
    default:
      return '';
  }
}

const KIND_LABEL: Record<ReactionEvent['respondsTo']['kind'], string> = {
  attack: 'Attack',
  summon: 'Summon',
  effect: 'Effect',
  support: 'Support',
  main: '',
};

export function ReactionBanner({ view, names, showImages, localMode }: { view: GameView; names: Record<PlayerId, string>; showImages: boolean; localMode?: boolean }) {
  const reactions = view.reactions ?? [];
  // Beim ersten Anzeigen nichts Altes nachholen (z. B. nach dem Wiederverbinden).
  const seen = useRef(reactions.length ? reactions[reactions.length - 1].id : 0);
  const [queue, setQueue] = useState<ReactionEvent[]>([]);

  useEffect(() => {
    const fresh = reactions.filter((r) => r.id > seen.current);
    if (!fresh.length) return;
    seen.current = fresh[fresh.length - 1].id;
    setQueue((q) => [...q, ...fresh]);
  }, [reactions]);

  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), SHOW_MS);
    return () => clearTimeout(t);
  }, [current]);

  if (!current) return null;
  // Im lokalen Modus wechselt die Ansicht ständig, deshalb dort immer Namen statt "du".
  const me = localMode ? null : view.me;
  const who = (p?: PlayerId) => (p === current.player ? (p === me ? 'your own' : 'their own') : p === me ? 'your' : p ? `${names[p]}'s` : '');
  const actor = current.player === me ? 'You' : names[current.player];
  const t = current.respondsTo;
  const side = localMode ? (current.player === 'p1' ? 'mine' : 'theirs') : current.player === view.me ? 'mine' : 'theirs';
  const target = targetText(current, who);

  return (
    <div className={`reaction-banner ${side}`} key={current.id} onClick={() => setQueue((q) => q.slice(1))} title="Click to close">
      {t.kind !== 'main' && t.cardId && (
        <>
          <div className="reaction-card">
            <MiniCard cardId={t.cardId} showImages={showImages} />
            <span className="reaction-tag">{KIND_LABEL[t.kind]}</span>
          </div>
          <div className="reaction-arrow" aria-hidden>
            ⟵
          </div>
        </>
      )}
      <div className="reaction-card support">
        <MiniCard cardId={current.cardId} showImages={showImages} />
        <span className="reaction-tag">Support</span>
      </div>
      <div className="reaction-text">
        <b>
          {actor} {t.kind === 'main' ? 'activate' + (current.player === me ? '' : 's') : 'respond' + (current.player === me ? '' : 's')}
        </b>
        <span className="reaction-skill">
          {cardName(current.cardId)}
          {current.skillName && current.skillName !== 'Support' ? ` – ${current.skillName}` : ''}
        </span>
        {target && <span className="reaction-to">to {target}</span>}
        {queue.length > 1 && <small>+{queue.length - 1} more</small>}
      </div>
    </div>
  );
}
