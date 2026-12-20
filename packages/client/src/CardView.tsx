// Zeigt eine Karte: als Bild, wenn eins da ist und Bilder eingeschaltet sind,
// sonst als selbst gezeichnete Karte aus den Daten.
import { useState } from 'react';
import type { CardDef } from '@naruto-tcg/shared';

export function CardView({ card, showImages }: { card: CardDef; showImages: boolean }) {
  const [broken, setBroken] = useState(false);
  if (showImages && card.image && !broken) {
    return (
      <figure className="card-image" title={card.pruefen ? `To check: ${card.pruefen}` : undefined}>
        <img src={`${import.meta.env.BASE_URL}cards/${card.image}`} alt={card.name} loading="lazy" onError={() => setBroken(true)} />
        <figcaption>Source: {card.source}</figcaption>
      </figure>
    );
  }
  return <DrawnCard card={card} />;
}

const TYPE_LABEL: Record<CardDef['type'], string> = {
  leader: 'LEADER',
  character: 'CHARACTER',
  ex_character: 'EX CHARACTER',
  chakra: 'CHAKRA',
  summon: 'SUMMON',
};

/** Selbst gezeichnete Karte aus den Daten (Ersatz, wenn kein Bild da oder Bilder ausgeschaltet). */
export function DrawnCard({ card }: { card: CardDef }) {
  const support = card.skills?.find((s) => s.trigger === 'support');
  const otherSkills = card.skills?.filter((s) => s.trigger !== 'support' && s.text) ?? [];
  return (
    <article className={`card color-${card.color ?? 'none'} type-${card.type}`}>
      {card.dmg !== undefined && (
        <div className="stat dmg">
          <small>DMG</small>
          {card.dmg}
        </div>
      )}
      <div className="stats-right">
        {card.pow !== undefined && (
          <div className="stat">
            <small>POW</small>
            {card.pow}
          </div>
        )}
        {card.hp !== undefined && (
          <div className="stat">
            <small>HP</small>
            {card.hp}
          </div>
        )}
      </div>

      <div className="art" />

      <div className="text">
        {card.summonRequirement && (
          <p>
            <b>Summon Requirements:</b> {card.summonRequirement.text}
          </p>
        )}
        {otherSkills.map((s, i) => (
          <p key={i}>
            <span className="tag">{s.trigger.replace('_', ' ')}</span> {s.text}
          </p>
        ))}
        {support && (
          <p>
            <span className="tag support">Support {support.cost?.chakra ?? 0} Chakra</span> <b>{support.name}</b>:{' '}
            {support.text}
          </p>
        )}
        {card.text && <p>{card.text}</p>}
      </div>

      <footer>
        <strong>{card.name}</strong>
        {card.life !== undefined && <span className="life">LIFE {card.life}</span>}
        <small>{card.traits?.join(' / ')}</small>
        <small className="meta">
          {TYPE_LABEL[card.type]} · {card.id}
        </small>
      </footer>
    </article>
  );
}
