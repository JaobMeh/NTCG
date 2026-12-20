# NTCG – Naruto Card Game Simulator (fan project)

Unofficial, non-commercial online simulator for Bandai's **NARUTO CARD GAME** (release June 2027).
All rights to NARUTO and the NARUTO CARD GAME belong to their respective owners.

## Structure

| Folder | Contents |
| --- | --- |
| `packages/shared` | Data model, card database (`src/cards.json`) and rules engine – shared by server and client |
| `packages/server` | Real-time server (Node.js + Socket.io): private rooms, validates every action with the engine |
| `packages/client` | Website (React + Vite): menu, game board (local and online) and card gallery |

## Getting started

Requirement: [Node.js](https://nodejs.org) (version 20 or newer).

```bash
npm install          # once: install all dependencies
npm run dev          # start server and website together
```

Then open **http://localhost:5173** and choose under “Play”:

- **Local game:** both players on one screen, the view switches automatically. No server needed.
- **Online game:** “Create room”, send the room code to your opponent, who enters it under “Join room”.
  To test alone, open two browser windows. Friends on the same Wi-Fi can use the “Network” address shown at
  startup (Windows may ask for a firewall permission the first time).

More commands:

```bash
npm test             # run the rules tests
npm run dev:client   # website only
npm run dev:server   # server only (port 3001)
```

To hide all card images (e.g. after a takedown request), create `packages/client/.env` with `VITE_SHOW_IMAGES=false`.
The site then shows drawn cards only.

## Controls

The board follows the play mat: Character, Support and Chakra Area stacked, next to them Life, Leader Area, Deck, Trash and Exclusion Area (all full size). The Summon Card sits at the end of the Chakra Area.
The opponent sits mirrored across the table.
On the left: card details (on hover) above your fanned hand. Next to the board: the opponent's hand as fanned card backs. On the far right: the control bar (turn, phases,
prompts, buttons) above the game log. Deck and Trash are 3D stacks whose height shows how many
cards are left.

- **Click** one of your cards to open its actions next to the cursor.
- **Drag** cards: from your hand to the Character Area (summon) or Support Area (set face-down),
  or your Character/Leader onto the opponent's Leader or a rested Character (attack).
- **Hover** a card to see it large on the left with all details.
- Prompts (add a Support or pass, choose a target, mulligan) appear in the control bar.
- **Esc** cancels a selection. Click a Trash to see its contents.

## Deck Builder

Menu → **Deck Builder**: on the left the card library (Leader picker, search, filter chips for type, Chakra cost,
Power, Support timing, trait, keyword, rarity and set), on the right your deck with stats (Support cost curve, Power,
types, Support timing, traits) and the cards as stacks. Click a library card to add it, right-click to remove; hover a
deck stack for − / +. The deck is checked live (50 cards, color, copy limit; “Standard” checks max 4 copies,
“Testing” ignores it). Decks are saved in your browser and show up under “Play”.
“Copy deck code” gives a short code (e.g. `ST01-001|N-004:4,N-008:4`) that friends can paste under “Import”.
While only a few cards are revealed, the 4-copy limit can be ignored for testing.

## Engine status

Implemented and tested (61 tests). Rules follow the community rulebook v1.4 (The Lookout, from the Gen Con demos):
- Deck check (50 cards, Leader color, max 4 copies – lifted on the server for now because too few cards are known)
- Setup: 5 cards, only player 2 may mulligan, reproducible shuffling
- Turn: Start → Refresh → Draw (2 per turn, first player draws 1 on turn 1) → Main → End
- Main Phase: play cards and attack in any order; 1 Character per turn with the Summon Card; setting Supports
  face-down is free (max 5); Leader abilities; the turn player may also use Supports directly from hand
- EX summons via Summon Requirements (Gamabunta, EX Sasuke)
- Battle: no attacks on either player's first turn (not even with Rush); Characters can only be attacked while
  rested; "When Attacking" effects resolve first, then Support Cut-in, then damage; DMG hits Leaders, POW hits
  Characters, only the defender takes damage, damage on Characters is removed at the end of the turn
- Summoning sickness and Rush (also conditional, like Minato)
- Recovery from your own second turn; Chakra does not refresh on its own
- Effect system for all 29 known cards (incl. the starter Leaders Naruto ST01-001, Sasuke ST02-001, Gaara ST03-001 with 20 Life): Activate: Main, Once Per Turn, On Summon, When Attacking, Your Turn,
  Supports (During Your Main, During Your Opponent's Attack, Quick, Support Activated)
- Support Cut-in after an attack, an activated card effect, or a summon by the opponent.
- Support chain: players take turns adding Supports and passing; the chain resolves in reverse order.
  “Negate that card” hits the Support directly before it. Players without a usable Support pass automatically.
- Win at 0 Life; a player whose deck reaches 0 cards loses

Playable in the browser: local (hot seat) and online via room codes, with two preset test decks
(Naruto Red, Sasuke Blue).

Next:
- Reconnect after a short connection loss
- More animations

Assumptions until Bandai's official rulebook is out: activated Supports that are not summoned go to the trash;
revealed cards stay on top of the deck; only Characters with a Support effect can be set in the Support Area;
Recovery only in your own Main Phase (the rulebook says this is not confirmed yet); max 4 copies per card (the
demo decks used 3). All rule switches are in `DEFAULT_RULES` (`packages/shared/src/cards.ts`), e.g.
`separateBattlePhase` brings back the Battle Phase from the fan infographic.

## Hosting (playing online without your own PC)

In production the Node server also serves the built website, so everything runs under one address:

```bash
npm ci --include=dev
npm run build   # builds the website into packages/client/dist
npm start       # server + website on $PORT (default 3001)
```

`render.yaml` sets this up on [Render](https://render.com) (free plan): sign in with GitHub, choose
**New → Blueprint**, pick this repository, done. Every push to `main` deploys again automatically. On the free plan
the server goes to sleep after 15 minutes without players; the first visit after that takes about a minute.

