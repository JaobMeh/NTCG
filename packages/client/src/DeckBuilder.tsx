// Deck Builder: links die Kartenbibliothek (Leader, Suche, Filter), rechts das eigene Deck mit Statistiken.
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { CARDS, DEFAULT_RULES, TESTMODE_RULES, getCard, validateDeck, type CardDef, type DeckList, type Skill } from '@naruto-tcg/shared';
import { CardView } from './CardView.tsx';
import { MiniCard } from './game/MiniCard.tsx';
import { allDecks, decodeDeck, deleteDeck, encodeDeck, saveDeck, type NamedDeck } from './decks/storage.ts';

const LEADERS = CARDS.filter((c) => c.type === 'leader');
const PLAYABLE = CARDS.filter((c) => c.type === 'character' || c.type === 'ex_character');

const TIMING_LABEL: Record<string, string> = {
  during_your_main: 'During Your Main',
  during_opponents_attack: "Opponent's Attack",
  support_activated: 'Support Activated',
  quick: 'Quick',
};
const TYPE_LABEL: Record<string, string> = { character: 'Character', ex_character: 'EX Character' };

function supportOf(c: CardDef): Skill | undefined {
  return c.skills?.find((s) => s.trigger === 'support');
}
/** Chakra-Kosten des Support-Effekts, oder null ohne Support-Effekt. */
function supportCost(c: CardDef): number | null {
  const s = supportOf(c);
  return s ? (s.cost?.chakra ?? 0) : null;
}
function setOf(c: CardDef): string {
  return c.id.includes('-') ? c.id.split('-')[0] : c.id;
}
function newId() {
  return `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

type FilterKey = 'type' | 'cost' | 'power' | 'timing' | 'trait' | 'keyword' | 'rarity' | 'set';
type Filters = Record<FilterKey, string[]>;
const EMPTY_FILTERS: Filters = { type: [], cost: [], power: [], timing: [], trait: [], keyword: [], rarity: [], set: [] };

function powerBucket(c: CardDef): string {
  const p = c.pow ?? 0;
  return p <= 4 ? '≤ 4' : p <= 6 ? '5–6' : p <= 8 ? '7–8' : '9+';
}
/** Werte einer Karte für jeden Filter. */
function values(c: CardDef, key: FilterKey): string[] {
  switch (key) {
    case 'type':
      return [TYPE_LABEL[c.type] ?? c.type];
    case 'cost': {
      const s = supportCost(c);
      return [s === null ? 'No Support' : `${s} Chakra`];
    }
    case 'power':
      return [powerBucket(c)];
    case 'timing': {
      const t = supportOf(c)?.timing;
      return t ? [TIMING_LABEL[t] ?? t] : ['No Support'];
    }
    case 'trait':
      return c.traits ?? [];
    case 'keyword':
      return [...(c.keywords ?? []), ...(c.skills ?? []).map((s) => s.trigger).filter((t) => t === 'on_summon' || t === 'when_attacking' || t === 'activate_main').map((t) => (t === 'on_summon' ? 'On Summon' : t === 'when_attacking' ? 'When Attacking' : 'Activate: Main'))];
    case 'rarity':
      return [c.rarity ?? 'Unknown'];
    case 'set':
      return [setOf(c)];
  }
}
const FILTER_LABEL: Record<FilterKey, string> = {
  type: 'Type',
  cost: 'Chakra',
  power: 'Power',
  timing: 'Support',
  trait: 'Trait',
  keyword: 'Keyword',
  rarity: 'Rarity',
  set: 'Set',
};

// ---------- kleine Bausteine ----------

/** Filter-Chip mit Ausklappliste (Mehrfachauswahl). */
function FilterChip({ label, options, picked, onChange }: { label: string; options: string[]; picked: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: globalThis.MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="db-chip-wrap" ref={ref}>
      <button className={`db-chip ${picked.length ? 'on' : ''}`} onClick={() => setOpen(!open)} disabled={!options.length}>
        {label}
        {picked.length > 0 && <span className="db-chip-n">{picked.length}</span>}
        <span className="db-caret">▾</span>
      </button>
      {open && (
        <div className="db-pop">
          {options.map((o) => (
            <label key={o} className="db-opt">
              <input
                type="checkbox"
                checked={picked.includes(o)}
                onChange={(e) => onChange(e.target.checked ? [...picked, o] : picked.filter((p) => p !== o))}
              />
              {o}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** Balkendiagramm für die Statistik. */
function Bars({ data }: { data: { label: string; n: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  return (
    <div className="db-bars">
      {data.map((d) => (
        <div key={d.label} className="db-bar" title={`${d.label}: ${d.n}`}>
          <span className="db-bar-n">{d.n || ''}</span>
          <div className="db-bar-fill" style={{ height: `${(d.n / max) * 100}%` }} />
          <span className="db-bar-l">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

function StatBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="db-stat">
      <h4>{title}</h4>
      {children}
    </div>
  );
}

// ---------- Deck Builder ----------

export function DeckBuilder({ showImages, onDecksChanged }: { showImages: boolean; onDecksChanged: () => void }) {
  const [saved, setSaved] = useState<NamedDeck[]>(allDecks());
  const [id, setId] = useState(newId());
  const [name, setName] = useState('My deck');
  const [leaderId, setLeaderId] = useState(LEADERS[0].id);
  const [cardIds, setCardIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [testing, setTesting] = useState(true);
  const [leaderOpen, setLeaderOpen] = useState(false);
  const [ioOpen, setIoOpen] = useState(false);
  const [importCode, setImportCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [hover, setHover] = useState<{ card: CardDef; x: number; y: number; w: number } | null>(null);

  const leader = getCard(leaderId);
  const rules = testing ? TESTMODE_RULES : DEFAULT_RULES;
  const deck: DeckList = { leaderId, cardIds };
  const errors = validateDeck(deck, rules);
  const isSaved = saved.some((d) => d.id === id && !d.preset);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    cardIds.forEach((c) => m.set(c, (m.get(c) ?? 0) + 1));
    return m;
  }, [cardIds]);

  // Bibliothek: nur Karten in der Farbe des Leaders (Deckbau-Regel).
  const colorPool = PLAYABLE.filter((c) => c.color === leader.color);
  const optionsFor = (key: FilterKey) => [...new Set(colorPool.flatMap((c) => values(c, key)))].sort();
  const activeFilters = (Object.keys(filters) as FilterKey[]).reduce((n, k) => n + filters[k].length, 0);
  const q = search.trim().toLowerCase();
  const library = colorPool.filter(
    (c) =>
      (!q || c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) || (c.traits ?? []).some((t) => t.toLowerCase().includes(q))) &&
      (Object.keys(filters) as FilterKey[]).every((k) => !filters[k].length || values(c, k).some((v) => filters[k].includes(v))),
  );

  // Deck, gruppiert und sortiert
  const rows = [...counts].map(([cid, n]) => ({ card: getCard(cid), n }));
  const sortRows = (a: { card: CardDef }, b: { card: CardDef }) => (supportCost(a.card) ?? -1) - (supportCost(b.card) ?? -1) || a.card.id.localeCompare(b.card.id);
  const characters = rows.filter((r) => r.card.type === 'character').sort(sortRows);
  const exCards = rows.filter((r) => r.card.type === 'ex_character').sort(sortRows);
  const nChar = characters.reduce((s, r) => s + r.n, 0);
  const nEx = exCards.reduce((s, r) => s + r.n, 0);

  // Statistik
  const all = cardIds.map((c) => getCard(c));
  const costCurve = ['–', '0', '1', '2', '3+'].map((label) => ({
    label,
    n: all.filter((c) => {
      const s = supportCost(c);
      return label === '–' ? s === null : label === '3+' ? (s ?? -1) >= 3 : s === Number(label);
    }).length,
  }));
  const powerCurve = ['≤ 4', '5–6', '7–8', '9+'].map((label) => ({ label, n: all.filter((c) => powerBucket(c) === label).length }));
  const avg = (f: (c: CardDef) => number) => (all.length ? (all.reduce((s, c) => s + f(c), 0) / all.length).toFixed(1) : '–');
  const timingCounts = Object.entries(
    all.reduce<Record<string, number>>((m, c) => {
      const t = supportOf(c)?.timing;
      const k = t ? (TIMING_LABEL[t] ?? t) : 'No Support';
      m[k] = (m[k] ?? 0) + 1;
      return m;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);
  const traitCounts = Object.entries(
    all.reduce<Record<string, number>>((m, c) => {
      (c.traits ?? []).forEach((t) => (m[t] = (m[t] ?? 0) + 1));
      return m;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);

  // ---------- Aktionen ----------
  function flash(m: string) {
    setMessage(m);
    window.setTimeout(() => setMessage(null), 2600);
  }
  function add(cid: string) {
    if (cardIds.length >= rules.deckSize) return flash(`The deck already has ${rules.deckSize} cards.`);
    if ((counts.get(cid) ?? 0) >= rules.maxCopies) return flash(`Max ${rules.maxCopies} copies per card.`);
    setCardIds([...cardIds, cid]);
  }
  function remove(cid: string) {
    const i = cardIds.lastIndexOf(cid);
    if (i >= 0) setCardIds([...cardIds.slice(0, i), ...cardIds.slice(i + 1)]);
  }
  function changeLeader(lid: string) {
    const color = getCard(lid).color;
    const kept = cardIds.filter((c) => getCard(c).color === color);
    setLeaderId(lid);
    setCardIds(kept);
    setFilters(EMPTY_FILTERS);
    setLeaderOpen(false);
    if (kept.length !== cardIds.length) flash(`Removed ${cardIds.length - kept.length} card(s) that don't match the new Leader's color.`);
  }
  function load(deckId: string) {
    const d = saved.find((x) => x.id === deckId);
    if (!d) return;
    setId(d.preset ? newId() : d.id);
    setName(d.preset ? `${d.name} (copy)` : d.name);
    setLeaderId(d.deck.leaderId);
    setCardIds([...d.deck.cardIds]);
    flash(`Loaded “${d.name}”.`);
  }
  function refresh() {
    setSaved(allDecks());
    onDecksChanged();
  }
  function save(asNew: boolean) {
    const targetId = asNew ? newId() : id;
    const ok = saveDeck({ id: targetId, name: name.trim() || 'Unnamed deck', deck });
    setId(targetId);
    refresh();
    flash(ok ? (asNew ? 'Saved as a new deck.' : 'Deck saved in this browser.') : 'Could not save (browser storage unavailable).');
  }
  function del() {
    deleteDeck(id);
    refresh();
    newDeck();
    flash('Deck deleted.');
  }
  function newDeck() {
    setId(newId());
    setName('My deck');
    setCardIds([]);
  }
  async function copyCode() {
    const code = encodeDeck(deck);
    try {
      await navigator.clipboard.writeText(code);
      flash('Deck code copied to clipboard.');
    } catch {
      setImportCode(code);
      flash('Copy the code from the field.');
    }
  }
  function importDeck() {
    const d = decodeDeck(importCode);
    if (!d) return flash('Invalid deck code.');
    setLeaderId(d.leaderId);
    setCardIds(d.cardIds);
    setId(newId());
    setName('Imported deck');
    setIoOpen(false);
    flash('Deck imported.');
  }

  // Große Vorschau neben der Karte, über der die Maus steht.
  function showHover(e: MouseEvent, card: CardDef) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // So groß wie möglich: höchstens 400 px breit und nie höher als das Fenster.
    const w = Math.round(Math.min(400, (window.innerHeight - 70) / 1.397));
    const x = r.right + 12 + w < window.innerWidth ? r.right + 12 : Math.max(8, r.left - 12 - w);
    const y = Math.min(Math.max(8, r.top - 40), window.innerHeight - w * 1.397 - 50);
    setHover({ card, x, y, w });
  }
  const hoverProps = (card: CardDef) => ({ onMouseEnter: (e: MouseEvent) => showHover(e, card), onMouseLeave: () => setHover(null) });

  const full = cardIds.length === rules.deckSize;

  return (
    <div className="db">
      {/* ---------- Bibliothek ---------- */}
      <section className="db-panel db-lib">
        <div className="db-lib-head">
          <div className="db-leader-wrap">
            <button className="db-leader" onClick={() => setLeaderOpen(!leaderOpen)} {...hoverProps(leader)}>
              <span className="db-leader-thumb">
                <MiniCard cardId={leader.id} showImages={showImages} />
              </span>
              <span className="db-leader-text">
                <small>Leader</small>
                <b>{leader.name}</b>
                <small className={`db-color color-${leader.color}`}>{leader.color}</small>
              </span>
              <span className="db-caret">▾</span>
            </button>
            {leaderOpen && (
              <div className="db-pop db-leader-pop">
                {LEADERS.map((l) => (
                  <div key={l.id} className={`db-leader-opt ${l.id === leaderId ? 'on' : ''}`} {...hoverProps(l)}>
                    <MiniCard cardId={l.id} showImages={showImages} onClick={() => changeLeader(l.id)} title={`${l.name} (${l.color})`} />
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="db-seg" title="Standard checks the 4-copy limit; Testing ignores it because too few cards are revealed yet.">
            <button className={!testing ? 'on' : ''} onClick={() => setTesting(false)}>Standard</button>
            <button className={testing ? 'on' : ''} onClick={() => setTesting(true)}>Testing</button>
          </div>
        </div>

        <div className="db-search">
          <span>⌕</span>
          <input placeholder="Search by name, number or trait …" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        <div className="db-chips">
          {(Object.keys(FILTER_LABEL) as FilterKey[]).map((k) => (
            <FilterChip key={k} label={FILTER_LABEL[k]} options={optionsFor(k)} picked={filters[k]} onChange={(v) => setFilters({ ...filters, [k]: v })} />
          ))}
          {activeFilters > 0 && (
            <button className="db-clear" onClick={() => setFilters(EMPTY_FILTERS)}>
              Clear ({activeFilters})
            </button>
          )}
          <span className="db-count">{library.length} cards</span>
        </div>

        <div className="db-lib-grid">
          {library.map((c) => {
            const n = counts.get(c.id) ?? 0;
            return (
              <div
                key={c.id}
                className={`db-lib-card ${n ? 'in-deck' : ''}`}
                {...hoverProps(c)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  remove(c.id);
                }}
              >
                <MiniCard cardId={c.id} showImages={showImages} onClick={() => add(c.id)} title={`${c.name} – click to add, right-click to remove`} />
              </div>
            );
          })}
          {library.length === 0 && <p className="db-empty">{colorPool.length ? 'No cards match these filters.' : `No ${leader.color} cards revealed yet.`}</p>}
        </div>
        <p className="db-tip">Click a card to add it · right-click to remove · only cards in the Leader's color are shown</p>
      </section>

      {/* ---------- Deck ---------- */}
      <section className="db-panel db-deck">
        <div className="db-deck-top">
          <select className="db-select" value={saved.some((d) => d.id === id) ? id : ''} onChange={(e) => load(e.target.value)}>
            <option value="" disabled>
              Load a deck …
            </option>
            {saved.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.preset ? ' (preset)' : ''}
              </option>
            ))}
          </select>
          <input className="db-name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Deck name" />
          <span className={`db-total ${full ? 'ok' : ''}`}>
            {cardIds.length}/{rules.deckSize}
          </span>
          <span className={`db-legal ${errors.length ? 'bad' : 'ok'}`} title={errors.join('\n')}>
            {errors.length ? `✗ ${errors.length} issue${errors.length > 1 ? 's' : ''}` : `✓ ${testing ? 'Testing' : 'Standard'}`}
          </span>
          <div className="db-io-wrap">
            <button className="db-ghost" onClick={() => setIoOpen(!ioOpen)}>⇅ Import / Export</button>
            {ioOpen && (
              <div className="db-pop db-io">
                <button onClick={copyCode} disabled={!cardIds.length}>Copy deck code</button>
                <textarea placeholder="Paste a deck code …" value={importCode} onChange={(e) => setImportCode(e.target.value)} />
                <button className="secondary" onClick={importDeck} disabled={!importCode.trim()}>Import</button>
              </div>
            )}
          </div>
        </div>
        <div className="db-actions">
          <button className="db-link" onClick={() => setCardIds([])} disabled={!cardIds.length}>Clear all</button>
          <button className="db-ghost" onClick={newDeck}>New deck</button>
          <button className="db-ghost" onClick={() => save(false)} disabled={!isSaved}>Update deck</button>
          <button className="db-primary" onClick={() => save(isSaved)}>{isSaved ? 'Save as new' : 'Save deck'}</button>
          {isSaved && (
            <button className="db-link danger" onClick={del}>Delete</button>
          )}
          {message && <span className="db-flash">{message}</span>}
        </div>
        {errors.length > 0 && cardIds.length > 0 && <p className="db-errors">{errors.slice(0, 2).join(' · ')}</p>}

        <div className="db-stats">
          <StatBlock title={`Support cost · avg ${avg((c) => supportCost(c) ?? 0)}`}>
            <Bars data={costCurve} />
          </StatBlock>
          <StatBlock title={`Power · avg ${avg((c) => c.pow ?? 0)}`}>
            <Bars data={powerCurve} />
          </StatBlock>
          <StatBlock title="Types">
            <ul className="db-list">
              <li><b>{nChar}</b> Characters</li>
              <li><b>{nEx}</b> EX Characters</li>
              <li><b>{all.filter((c) => supportOf(c)).length}</b> with Support</li>
              <li><b>{avg((c) => c.hp ?? 0)}</b> avg HP · <b>{avg((c) => c.dmg ?? 0)}</b> avg DMG</li>
            </ul>
          </StatBlock>
          <StatBlock title="Support timing">
            <ul className="db-list scroll">
              {timingCounts.map(([k, n]) => (
                <li key={k}><b>{n}</b> {k}</li>
              ))}
              {!timingCounts.length && <li className="muted">–</li>}
            </ul>
          </StatBlock>
          <StatBlock title="Traits">
            <ul className="db-list scroll">
              {traitCounts.map(([k, n]) => (
                <li key={k}><b>{n}</b> {k}</li>
              ))}
              {!traitCounts.length && <li className="muted">–</li>}
            </ul>
          </StatBlock>
        </div>

        <div className="db-deck-body">
          <div className="db-group">
            <h4>Leader</h4>
            <div className="db-stack leader" {...hoverProps(leader)}>
              <MiniCard cardId={leader.id} showImages={showImages} onClick={() => setLeaderOpen(true)} />
            </div>
          </div>
          {[
            { title: `Characters · ${nChar}`, list: characters },
            { title: `EX Characters · ${nEx}`, list: exCards },
          ]
            .filter((g) => g.list.length || g.title.startsWith('Characters'))
            .map((g) => (
              <div key={g.title} className="db-group">
                <h4>{g.title}</h4>
                {g.list.length === 0 && <p className="db-empty">Click cards in the library to add them.</p>}
                {g.list.map(({ card, n }) => (
                  <div key={card.id} className={`db-stack layers-${Math.min(n, 4)}`} {...hoverProps(card)}>
                    <MiniCard cardId={card.id} showImages={showImages} onClick={() => remove(card.id)} title={`${card.name} – click to remove one`} />
                    <span className="db-badge">×{n}</span>
                    <div className="db-stack-ctrl">
                      <button onClick={() => remove(card.id)} aria-label="Remove one">−</button>
                      <button onClick={() => add(card.id)} aria-label="Add one">+</button>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          <div className="db-group">
            <h4>In play from the start</h4>
            <div className="db-stack layers-4" title="5 Chakra cards – not part of the 50-card deck">
              <MiniCard cardId="C-001" showImages={showImages} />
              <span className="db-badge">×{rules.chakraCount}</span>
            </div>
            <div className="db-stack" title="Summon card – not part of the 50-card deck">
              <MiniCard cardId="S-001" showImages={showImages} />
            </div>
          </div>
        </div>
      </section>

      {hover && (
        <div className="db-hover" style={{ left: hover.x, top: hover.y, width: hover.w }}>
          <CardView card={hover.card} showImages={showImages} />
        </div>
      )}
    </div>
  );
}
