# Velden: The Serpent's Throne — Design Document

*Status: 5.0 — a 13-chapter campaign on two roads
(21 chapters with the four side chapters); The Regent's Shadow, an eight-chapter follow-up
with four side chapters of its own; Before the Throne, a six-chapter prequel with its own
army; The Serpent Seal, the war from Varnhold's side, six chapters with Prince Caius; the
Trials and Today's Trial; puzzles with foresight; living terrain (fire, breaking, day and
night); Advice from the tactician; supports, shop and forge, branching promotions with class
skills, a world map with skirmishes and Proving Grounds, New Game+ and challenge rules,
Extras; Classic/Casual/Hard modes, on the web (also phones) and on Windows/Linux. Release
notes for every version are in [releases/](releases/). Last updated 2026-12-06.*

## 1. Vision

A single-player, turn-based tactics RPG in the style of classic GBA-era tactics RPGs:
a story-driven campaign of chapters (battle maps) fought with a cast of **named units**
who **level up**, carry items between chapters, and **die permanently** when defeated.

The game deliberately adopts GBA-era constraints as an aesthetic: low internal resolution,
pixel-perfect scaling, tile-based maps, chunky menu windows, short skippable animations.

### Pillars

1. **Every unit matters.** Named characters, permadeath, and growth make each decision weigh.
2. **Readable tactics.** All information needed to make a decision (ranges, forecasts, threat
   zones) is one button press away. Surprises come from the map design, not hidden rules.
3. **Snappy play.** Turns are fast; every animation can be sped up or skipped.

### Non-goals (for now)

- Multiplayer, online features, cloud saves.
- Advance Wars-style production/economy.
- Native mobile apps (the browser version has on-screen touch controls; see
  `src/presentation/touchControls.ts`).

## 2. Platform & technology

| Concern | Choice | Notes |
|---|---|---|
| Language | TypeScript (strict) | `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` enabled. |
| Rendering | PixiJS v8 | Added in Milestone 1. Used only by the presentation layer. |
| Build / dev | Vite | Day-to-day development runs in a browser tab. |
| Tests | Vitest | Engine is tested headlessly; no rendering in tests. |
| Content validation | Zod | Added in Milestone 3. Schemas validate all JSON content at load. |
| Map editor | [Tiled](https://www.mapeditor.org/) | Maps exported as JSON into `/maps`. |
| Pixel art | Code: [`tools/pixelart/`](../tools/pixelart/) (`npm run art`) | PNGs in `assets/`; any file can be replaced by hand. See [ART.md](ART.md). |
| Desktop shell | Tauri v2 | `src-tauri/`. Needs a Rust toolchain (`rustup`). `npm run desktop` / `npm run desktop:build`. |
| Target platforms | The browser (GitHub Pages; installable, works offline, also on phones); desktop builds for Windows and Linux (AppImage) | macOS builds are paused: without paid code signing they don't open. Both web and desktop update themselves. |

## 3. Architecture

The single most important rule: **the engine is pure and knows nothing about rendering.**

```
┌──────────────────────────────┐        ┌───────────────────────────────┐
│ engine/  (pure TypeScript)   │        │ presentation/  (PixiJS)       │
│  GameState (plain data)      │ state  │  renders GameState            │
│  apply(state, action)        │──────► │  plays GameEvents as anims    │
│    → { state, events }       │ events │  cursor, menus, windows       │
│  movement, combat, AI, RNG   │ ◄───── │  turns input into Actions     │
└──────────────────────────────┘ action └───────────────────────────────┘
              ▲                                         │
              │ content (validated JSON)                │ saves
┌──────────────────────────────┐        ┌───────────────────────────────┐
│ content/  loaders + schemas  │        │ platform/  SaveStore, settings│
└──────────────────────────────┘        └───────────────────────────────┘
```

### Principles

- **State is plain, serializable data.** No classes with hidden state, no references
  between objects — units refer to items/classes by id. Any `GameState` can be
  `JSON.stringify`-ed.
- **Single entry point for change.** `apply(state, action) → { state, events }`.
  The reducer validates the action (is it legal?) and returns the new state plus a list of
  semantic events (`UnitMoved`, `AttackResolved`, `UnitDied`, `LevelUp`, …).
- **Deterministic.** All randomness comes from a seeded PRNG stored in the state.
  Same initial state + same actions ⇒ same result. This enables replays, reproducible bug
  reports, suspend saves as action logs, and AI simulation.
- **The AI produces actions** exactly like the player's input does. It is engine code and
  is tested headlessly.
- **Presentation is replaceable.** It reads state, animates events, and dispatches actions.
  Swapping placeholder graphics for real art touches only the sprite registry.

### Project layout

```
/src
  /engine         pure TS — no Pixi, no DOM
    types.ts        GameState, UnitState, MapState, definitions
    actions.ts      Action union (Wait, EndPhase; later Attack, Staff, Item, Trade, …)
                    and the GameEvent union produced by the reducer
    grid.ts         positions, neighbours, terrain/unit lookups
    reducer.ts      apply(state, action)
    movement.ts     reachable tiles (Dijkstra over terrain costs), paths
    items.ts        inventory, equipped weapon, weapon ranges
    combat.ts       forecast + resolution
    threat.ts       move + attack ranges for overlays and the AI
    progression.ts  EXP, level-ups, weapon ranks
    promotion.ts    Mentor Crest promotion
    carry.ts        rescue and drop
    field.ts        villages, map shops, doors, chests, talk
    act.ts          helpers shared by the action handlers
    rng.ts          seeded PRNG, 1RN/2RN rolls
    objectives.ts   win/lose evaluation
    ai.ts           enemy behaviors (aggressive, stationary)
    tactician.ts    a careful player's move and why (Advice, and the simulation's player)
  /content        Zod schemas, content loader, Tiled map reader, battle setup, campaign
  /presentation   Pixi app, Game flow, scenes (title, slots, dialogue, battle), menus, sprites
  /platform       save format (versioned, validated) and storage
/content          JSON: classes, units, items, terrain, chapters, dialogue
/maps             Tiled maps (JSON export)
/docs             this document and others
/src-tauri        desktop shell (Tauri): config, icons, save-file commands
```

## 4. Presentation

- **Internal resolution:** 240×160 (GBA), 16×16 px tiles → 15×10 tiles visible.
  Maps larger than the screen scroll with the cursor.
- **Scaling:** the game fills the window, keeping its 3:2 shape, and is drawn at the
  screen's full resolution so text and shapes stay crisp; Options → Screen size → Whole
  pixels uses the largest whole-number scale instead. Nearest-neighbour filtering. With
  touch controls the game leaves room for them (below it in portrait, beside it in landscape).
- **Graphics:** pixel art from `assets/` (terrain, map sprites with idle frames, battle
  sprites, portraits; see [ART.md](ART.md)). Any missing file falls back to a placeholder
  drawn by the sprite registry (a coloured box with the class letter or initials).
  Blue = player, red = enemy, green = allied NPC; greyed out after acting.
- **Text:** a bundled monospace font ("Tactics Mono", a DejaVu Sans Mono subset), so it
  looks the same in every browser and on every desktop.
- **Overlays:** blue movement range, red attack range, green staff range, toggleable
  enemy threat zone (all enemies or selected ones).
- **Windows:** unit info (on hover), terrain info, combat forecast, action menu,
  full stat screen, dialogue box with portrait and name plate.
- **Animations:** map-sprite movement along the path. Fights play on a **battle screen**
  (the two fighters on the terrain they stand on, HP bars and names, then EXP and level-ups),
  drawn at the screen's own resolution with an animation per weapon (see ART.md, battle sprites);
  Options → Battle scenes chooses On, Your attacks (only fights the player starts) or Off (fights
  play on the map, with attack bumps and damage numbers). A promotion has a short
  ceremony. A, Start or a tap skips to the end of a fight. All animations obey the speed
  setting (normal / fast / instant), and holding B speeds them up further.
- **Colour-blind mode** (2.8, Options → Colours): `setColorBlind` swaps `PALETTE` (in
  `theme.ts`) for colours from the Okabe–Ito palette, so red and green never carry meaning
  alone; the map overlays get patterns (attack range striped, danger dotted, staff range
  crossed). Scenes read `PALETTE` as they draw, so the change shows on the next redraw. The
  map sprites' art keeps its colours: factions also differ by facing and the line under
  each unit.
- **Translation-ready text** (2.8): the menu and system text lives in one strings table,
  `presentation/strings.ts` (`t("key", { placeholders })`); a language is added by copying
  its `EN` table, translating the values and registering it in `LANGUAGES`, and
  `strings.test.ts` checks the keys, the placeholders and that menu labels still fit. Story
  text stays in `content/*.json`, and the engine's own words (objectives) stay in the engine.

### Controls

Keyboard, gamepad, mouse and touch. The default keys are mGBA's; they can be changed
under Options → Controls.

| GBA | Keyboard | Function |
|---|---|---|
| D-pad | Arrow keys | Move cursor / navigate menus |
| A | X | Confirm / select |
| B | Z / Esc | Cancel / back; hold to speed up |
| L | A | Cycle to next ready unit |
| R | S | Unit stat screen |
| Start | Enter | Map menu (objective, log, rewind, suspend, options, end turn) |
| Select | Backspace | Toggle enemy threat zone |

**Mouse and touch:** a tap moves the cursor to a tile, and a tap on the cursor's tile
confirms; tapping a menu option chooses it and tapping outside cancels; dragging scrolls
the map. On touch screens on-screen controls (D-pad and buttons) appear (Options → Touch
controls), and the page never zooms on double taps or pinches.

## 5. Game rules

Rules follow classic GBA tactics conventions unless stated otherwise. All numbers here are
starting values for tuning, not final balance.

### 5.1 Turn structure

Phases: **Player → Enemy → Allied NPC (other)**, then the turn counter increments.
During player phase, each unit may act once: move (optional), then one action
(Attack, Staff, Item, Trade, Rescue/Drop, Visit, Seize, Talk, Wait). Trading and
using items from the menu may happen before moving, as in GBA.

### 5.2 Stats

| Stat | Meaning |
|---|---|
| HP | Hit points; 0 = defeated |
| Str / Mag | Physical / magical attack |
| Skl | Hit and crit |
| Spd | Avoid, doubling |
| Lck | Hit, avoid, crit avoid |
| Def / Res | Physical / magical damage reduction |
| Con | Weight tolerance, rescue |
| Mov | Movement points (class-based) |

GBA merges Str/Mag into "Pow"; we keep them separate for clarity (decision can be revisited).

### 5.3 Movement

- Move points = Mov; each terrain has a cost per move type (`foot`, `armor`, `horse`, `flier`,
  `mage`, …). Impassable = cost ∞.
- Units may pass through allies but not enemies.
- Reachable tiles via Dijkstra; the path the cursor traces is remembered and preferred
  when valid (GBA-style path drawing).

### 5.4 Combat

**Weapon types:** sword, lance, axe, bow, anima, light, dark, staff.

**Weapon triangle:** sword > axe > lance > sword; anima > light > dark > anima.
Advantage: +15 hit, +1 damage. Disadvantage: −15 hit, −1 damage.

**Formulas (GBA baseline):**

```
Attack speed   AS  = Spd − max(0, weaponWeight − Con)
Attack         Atk = Str|Mag + weaponMight (+ triangle bonus)
Damage             = max(0, Atk − Def|Res of defender (+ terrain def))
Hit rate           = weaponHit + Skl×2 + Lck/2 (+ triangle)
Avoid              = AS×2 + Lck + terrainAvoid
Displayed hit      = clamp(Hit − enemy Avoid, 0, 100)
Crit rate          = weaponCrit + Skl/2
Crit avoid         = Lck
Displayed crit     = clamp(Crit − enemy CritAvoid, 0, 100)
Crit damage        = damage × 3
Doubling           = attacker AS − defender AS ≥ 4
```

**Sequence:** attacker strikes → defender counters (if in range and has a usable weapon)
→ the faster unit strikes again if doubling. Combat ends immediately when a unit dies.
Weapons lose one use per strike landed or attempted (GBA: per hit attempt); a weapon at
0 uses breaks.

**Hit RNG:** *2RN "true hit"* — a hit occurs when the average of two rolls (0–99) is below
the displayed hit. Crits use a single roll. *(Open decision — see §11.)*

**Combat forecast** shows both sides: HP, damage per hit, hit %, crit %, and ×2 indicators.
The forecast is computed by the same engine function as the resolution, so it never lies.

### 5.5 Experience and leveling

- Levels 1–30 per class tier (raised from 20: tier-1 units were still far below their
  class caps at 20, and Mentor Crests are scarce). 100 EXP = level up; leftover EXP carries
  over. At level 30 EXP stays at 0. Only player units with personal growths gain EXP.
- **Combat EXP** (per combat, for every surviving player participant, attacking or defending;
  `diff` = enemy level − own level, result clamped to 1–100):
  - no hit landed: 1
  - hit landed: `max(1, ⌊(31 + diff) / 3⌋)` — 10 against an equal level
  - kill: hit EXP `+ max(0, 35 + 3·diff)` `+ 40` for a boss — 45 against an equal level
    (raised from 20 after the full-campaign simulation showed the army falling ever further
    behind the enemies' levels)
- **Staff EXP:** fixed per staff (`exp` in items.json; Heal 11, Mend 13).
- **Level up:** each stat rolls independently against the unit's growth rate (%); growths
  over 100% give a guaranteed +1 plus a roll for the remainder. Capped by class caps
  (`caps` in classes.json). Max-HP gains also raise current HP. Rolls use the seeded RNG.
- **Weapon ranks:** weapon experience per type, thresholds E 1, D 31, C 71, B 121, A 181,
  S 251 (GBA). Using a weapon in a combat adds its `wexp` (usually 1); a staff use adds the
  staff's `wexp`. Units never learn a new weapon type from scratch.
- **Promotion:** using a Mentor Crest at level 10+ turns a tier-1 class into its
  `promotesTo` class: level 1, EXP 0, the new class's `promotionGains` (within its caps),
  and rank E in any weapon type the new class adds.

### 5.5b Rescue and drop

- **Rescue** an adjacent ally whose Con is at most the rescuer's **Aid** (infantry and
  armour: Con − 1; mounted and fliers: 25 − Con). The rescued unit leaves the map and
  rides along; the carrier's Skl and Spd are halved in combat while carrying.
- **Drop** puts the ally on a free adjacent tile it could stand on. Both end the turn.
- If the carrier falls, the carried unit is put down on its tile.

### 5.5c Map events

- **Villages:** a player unit ending on a village may Visit once: dialogue and an item
  (to the convoy if the inventory is full). Enemies of a class with `razesVillages`
  (brigands, pirates) burn villages they reach instead: the reward is lost and the tile
  becomes its terrain's `razesTo` (ruins). Raiders head for the nearest village first.
- **Doors and chests:** terrain with `lock: "door"|"chest"` and `opensTo`. A Door Key
  opens an adjacent door; a Chest Key opens the chest the unit stands on (and gives its
  item). Keys are used up.
- **Talk:** scripted conversations a specific unit can start next to a specific enemy;
  with `recruit`, the enemy (a named character) joins the army and the roster for good.
- **Reinforcements** appear at the start of enemy phase on their turn, or later if their
  tile is occupied.
- **Ballistae / siege weapons:** terrain with `siege: <item id>`; a unit standing there
  whose class can use that weapon type (bows) can attack with it (range 3–10 for the
  ballista) without carrying it — the weapon is lent for the attack only (`weaponSlot`
  −1). Enemy archers on ballistae use them too.
- **Healing terrain** (`heal: <percent>` on a terrain, the oasis): units standing there
  regain that share of their max HP at the start of their own phase — enemies too.
- **Sandstorms** (`"storm": { "every": 2 }` on a chapter): calm for `every` turns, then
  blowing for as many, and so on (`GameState.storm`). While it blows the player sees only
  the tiles next to their units (`STORM_VISION` = 1, fog of war on any map, drawn as a sandy
  haze); the enemy sees everything, as in fog. The objective screen says when it turns.
- **Tides** (`"tide": { "at": "flats", "every": 4 }` on a chapter): the rectangle `at` is
  out (the map's own terrain) for `every` turns, then in for as many, and so on, turning
  at the start of a turn. Coming in it becomes sea, or shallows (passable, slow) under
  anyone standing there, so nobody is stranded; pirates cross the sea anyway. The objective
  screen says when it turns next (`GameState.tide`, `tideTurn`).
- **Living maps** (2.6, presentation only: `presentation/battle/mapEffects.ts`): water,
  sea and shallows play 4-frame strips (`assets/tiles/<id>_anim.png`); a chapter's
  `weather` (`snow` or `flurries`: Snowblind Pass, Wolfspine Abbey, Kettlegard; none on a
  Proving Ground) drifts flakes over the map; sand streams across while `storm.blowing`;
  smoke rises from razed villages. A tide's `terrain-changed` tiles change in waves by
  distance from the open water (`tideWaves`), at most 1.2 s in all.
- **Thin ice** (3.6, a terrain with `cracksTo`, the Ice Road): any unit can cross it, but
  the tile it moves off breaks into `cracksTo` (lake water) right after the move, so every
  step leaves a hole behind (`crackIce` in the reducer). Tiles crossed in passing hold.
- **Living terrain** (4.2, `engine/terrainFx.ts`), all of it shown on the map, none of it
  random:
  - *Fire*, on maps where it is on (`state.fire`: a chapter's `fire`, with `start` objects
    already burning; generated forest and river maps). A hit with an `ignites` weapon (the
    Fire tome) sets the struck unit's tile alight if its terrain has `ignitesTo` (forest →
    `fire`). At the start of each turn every fire lit the turn before spreads to the
    burnable tiles beside it, and older fires burn out (`burnsOutTo`: ash). Fire can't be
    entered; a unit standing in it at the start of its phase loses 5 HP, never its last.
    The objective window says "fire spreads"; smoke rises from it. The tactician keeps
    units off burning tiles and the ones about to catch.
  - *Break*: a unit with an axe it can wield breaks a tile beside it whose terrain has
    `breaksTo` (an `old_bridge` into the river, a `cracked_wall` into ruins), for one use of
    the axe. Ends its turn. The AI doesn't break things.
  - *Day and night* (a chapter's `daylight`: `every` turns of one, then of the other,
    starting with `from`; a third of generated maps): at night the map is fogged as on a
    fog map, slightly dimmed even where the army sees, and dark magic has +2 Mt (named
    "Night" in the forecast). The objective window says when it changes.
  - Console: `fire [x y]` lights a forest, `night [on|off]` changes the time of day.
- **Class terrain costs** (`terrainCosts` on a class) override the move type's cost for
  specific terrain: nomads ride over sand at plains cost while other horses wade (3).
- **Fog of war** (`"fog": true` on a chapter, a night map): the player only sees tiles
  within vision range (default 3, class `vision` overrides — thieves 6) of their own and
  allied units; unseen tiles are darkened and enemies on them are hidden (also from the
  info window, range inspection and danger zone), and their moves are not shown. The AI
  sees everything. Simplification: a tile held by a hidden enemy is simply unreachable in
  the player's movement range (the GBA games stop the unit on contact instead).

### 5.5d Supports (bonds)

- Pairs are content (`content/supports.json`): two units, a conversation for each rank (C, B,
  A) and a shared ending. The campaign keeps each pair's `points` and `rank` (`bonds`, by key
  `"<a>+<b>"`; `src/content/supports.ts`).
- A battle carries the pairs with both units deployed (`GameState.bonds`, with the rank as a
  `level` 0–3). The engine (`src/engine/bonds.ts`) adds a point when the player phase ends with
  the pair side by side, and when either fights with the other next to it.
- **Bonus:** for each partner within 3 tiles, `level × 5` hit and avoid. It is part of
  `forecast`, so the forecast, the AI and the fight agree; the forecast colours a raised hit
  rate pink.
- After a victory a pair keeps its points up to its next rank's total (C 8, B 20, A 36), so it
  rises at most one rank per chapter. A ready conversation is watched in preparations
  (*Supports*), which raises the rank and saves the campaign at once.
- A unit can reach A with one partner only. A pair at A who both survive get one ending page
  (their own endings are left out), with their fights and kills counted together.

### 5.5e Gold and the shop

- The campaign has `gold` (a new one starts with `START_GOLD`, 1,200). A battle carries it
  (`GameState.gold`): a village with `gold` adds to it (`gold-gained` event), and winning adds
  the chapter's `gold` reward (`finishChapter`).
- **Shops on the map** (2.5): a chapter's `mapShops` (`{ at, items }`, `at` a map object on a
  `shop` tile) become `GameState.shops`. A player unit on one may `buy` (`item-bought` event):
  the item goes to the unit or the convoy, the purse pays the price, and the unit's move is
  fixed (like Trade: it can still act). Unlimited stock. Brenn, Saltmere and the Glass Desert
  have one; the Frugal rule leaves them out. The simulation doesn't shop.
- Items have a `price` (when new); without one they can't be bought or sold (Mentor Crests,
  tonics, the Serpent Coil, the ballista's bolts). The shop pays half the price, in
  proportion to the uses left (`src/content/shop.ts`).
- Each chapter's `shop` lists what its preparations sell; the loader checks every entry has
  a price. Bought items go to a unit or the convoy.
- The **Armory** (`ARMORY`) is free and unlimited, but only basic weapons and the Heal
  staff: its job is that weapon wear never leaves the army unarmed. Healing items cost gold.
- Tuning (1.3): chapter convoys lost their generic Salves and most Elixirs, replaced by the
  rewards. With the simulation's player shopping like a careful human (two healing items per
  deployed unit, weapons it can swing at full speed), 16-campaign runs finish as often as 1.2's.
  Without the starting gold, chapter 2 became a wall (one Salve for the whole army).
- **The Forge** (3.4, `content/forge.ts`), under Shop in the preparations screen: gold buys
  a weapon one step, +1 Mt, +5 Hit or +5 Crit, up to `FORGE_STEPS` (5). Step n costs n ×
  (200 + a fifth of the weapon's price), rounded to 10 (2,000 for a weapon without a price).
  The bonus lives on the item stack (`forge`), so it travels with the weapon through trades,
  battles and the convoy; `weaponInSlot` and `equippedWeapon` apply it, and the name gains
  "+n". Forging keeps the uses. A forged weapon can't be sold; Frugal shuts the forge with
  the shop. The simulation doesn't forge.

### 5.5f Skills and promotion choices

- Each class has at most one skill (`skill` in classes.json; `content/skills.json`). A skill
  is data: `hit`, `avoid`, `crit`, `damage`, `def`, `res`, optionally only `when` attacking,
  attacked, wounded (below half HP) or after a charge (attacking 4+ tiles from where the
  unit stood), or on some `terrain`; an `aura` gives its hit and avoid to allies within range
  instead; and rules: `noDouble`, `noCrit`, `noEffective`, `heal` (staves), `lockpick`
  (sets the class's `picksLocks`). Nothing is random.
- `engine/skills.ts` (`combatMods`) adds them up for one side of a fight; `forecast` uses
  them, so the forecast, the AI and the fight agree, and names the skills that took effect.
  The stat screen shows a unit's skill and folds unconditional ones into its numbers.
- **Skills belong to the player's army** in Classic and Casual. Enemies and green allies of
  the same class have none: the chapters are balanced without them (with enemy skills, 4 of
  16 simulated campaigns finished instead of 12; Bulwark bosses and Seafarer pirates
  dominated). On **Hard** (2.5), promoted enemies and bosses get theirs (`UnitState.skilled`,
  set in `createBattle`; `skillOf` honours it): 8 (coast) and 12 (mountains) of 16 simulated
  Hard campaigns restarting on deaths still finish, against 9 and 14 without.
- **Boss traits** (any mode; `trait` on a chapter's enemy, `UnitState.trait`): *Rally*, an
  aura of +10 hit and avoid for the boss's allies within 3 tiles (in `combatMods`, so the
  forecast names it), and *Regenerate*, `REGENERATE_PERCENT` (20) of max HP back at the start
  of its phase. Veyra, Corvane and Hakon rally; Draven and Malachar regenerate.
- `promotesTo` lists one or two classes. With two, the Mentor Crest's Use asks which
  (`use-item` carries `promoteTo`), describing each class's weapons, Mov and skill. Nine
  promoted classes were added in 1.4 for the second options (Great Knight, Drake Knight,
  Ranger, Mage Knight, Templar, Blademaster, Nightblade, Warlock, Reaver).
- The simulation spreads its choices over the army by unit id, so both branches are played.

### 5.5g World map and skirmishes

- Each chapter has a place on the world map (`world`: screen pixels). The world map
  (`presentation/worldMapScene.ts`, drawn in code) shows the chapters won, the road between
  them, the next chapter and the open skirmishes; it comes after each chapter's summary and on
  Continue (once a chapter is won).
- `finishChapter` opens new skirmishes in place of any not fought (`content/skirmish.ts`): two
  (Hard: one) at different places won, each fixed when it opens: place, seed (from the battle's
  RNG) and enemy level (the army's average level, promoted units counting 15 more, minus 2;
  Hard minus 1).
- `skirmishBattle` builds it on the chapter's map: a seeded pick of the chapter's generic
  enemies and reinforcements (no bosses, named or recruitable units; each spawn tile once),
  at most one more than the army deploys, all aggressive; rout; no villages, chests, talks or
  fog. The prepared campaign carries `skirmish` (also in suspend saves).
- `finishSkirmish`: the same roster rules as a chapter (deaths, Casual returns, records without
  a chapter, bonds), the reward (200 + 100 per place in the campaign), the skirmish closed;
  the next chapter is unchanged. A lost skirmish returns to the world map.
- Tuning: with 3 extra enemies one level down, 23% of the simulated player's skirmishes cost
  a life (2–4 deaths per campaign). With the current numbers about 15% do, while fighting them
  all lifts the army well above the enemies' levels.

### 5.5h The divided road

- A chapter may fork: `branches` lists chapters the army may march to instead of `next`
  (chapter 6: `next` ch7, the coast road; `branches` hl7, the mountain road). Each road
  rejoins the others after as many chapters (the loader checks every chapter has the same
  number on every route; `content.routes` lists the routes, the first following `next`).
- There is no route flag in the save: the world map offers every road from the last chapter
  won (`marchOptions`); choosing one sets the campaign's `chapterId`. Until a road's first
  chapter is won the choice can still change; afterwards the road is simply where `next`
  leads. A save from before the fork, past chapter 6, goes on along the coast road.
- `road` on a chapter is the world map's line for it at a fork.
- Dialogue lines take `"after": "<chapter>"`: shown only if the army has won that chapter.
  Chapters 11–12 tell each road's version this way. A character who joins only on the other
  road counts as missing (their lines go to a fallback, or are skipped); a test plays every
  route with only Aren left.
- Each route is simulated and balance-checked on its own (`SIM_ROUTE`, `balance.sim.ts`).
- **Side chapters** (`"side": { "after": "ch4", "unlock": … }`) are optional detours. Once
  `after` is won the world map offers them too (green), if `unlock` holds: `{ "alive": id }`
  (a character alive in the army) or `{ "villagesSaved": chapter }` (no village burned there;
  chapter results record `razed`). A side chapter leads where `after` does and is numbered
  after it ("4x"); skipping it closes it. Recruits there count as joining after `after`.
  The sim plays them with `SIM_SIDES=1` (those that open) or `SIM_SIDES=all` (every one),
  and the balance check makes sure each can be won.

### 5.5i The Trials

An endless climb for a finished campaign (3.5, `content/trials.ts`), offered in its menu next
to Replay and New Game+.

- **The squad:** up to `TRIALS_SQUAD` (6) units chosen in a preparations screen, Aren always
  among them. They are copies: the run keeps its own roster, convoy and purse
  (`TRIALS_GOLD` to start) in `campaign.trials.run`, and nothing comes back to the army.
- **Floors:** each is a Proving Ground (a generated map, `floorSkirmish`) against ordinary
  enemies of the chapters won, `LEVELS_BELOW` under the squad's level on floor 1 and a
  level higher on every floor after it; `floorCrowd` adds an enemy every 5 floors. Every
  5th floor's preparations have a shop (`TRIALS_SHOP`); every 10th floor's first enemy is a
  Warden, a boss with Rally or Regenerate and extra stats. A floor pays `floorReward`.
- **Between floors** the squad keeps levels, items and losses (Classic: the fallen stay
  fallen for the run). The run is saved after each floor and the game goes back to the
  menu, where *The Trials: floor N* goes on.
- **The end:** Aren falling loses the battle and ends the run; *End the Trials run* ends it
  by choice. `trials.best` keeps the highest floor cleared.
- **Today's Trial:** the run's seed is `dailySeed(date)`, so every player meets the same
  maps and enemies that day (their own army, though); `trials.daily` keeps that day's best.
  Nothing is sent anywhere.
- The nightly check climbs ten floors with simulated armies (`npm run sim:trials`).

### 5.5j Side chapters of The Regent's Shadow (3.6)

Four side chapters hang off the Shadow's road (`side.after`, `act: 2`), opened as the first
campaign's are: *The Ice Road* (after Frostmere, if Halla joined: thin ice, defeat the sledge
captain), *The Lost Lanterns* (after the Lantern Wood, if no village burned: escort two
children through a night wood), *Corra's Choice* (after the Bell Tower, if Corra joined:
defend her old cell while she burns the order's records) and *The Old Path* (after the
Serpent's Stair: rogues empty the temple's treasury). Each gives a unique weapon for winning
(`reward`, to the convoy or the lord) and changes one character's ending in the epilogue
(`sideEnding`). The balance check plays them (route 1 goes on into the Shadow).

### 5.6 Permadeath

- A player unit reduced to 0 HP is **dead** for the rest of the campaign: removed from the
  roster. **Decided:** their items (with the uses left) go to the convoy as they fall, as far
  as it has room.
- Death of a **lord** (story-critical unit) is an immediate Game Over.
- Some story units may instead "retreat" (wounded, cannot be fielded again) — content-level flag.
- **Classic** (permadeath), **Casual** (fallen units return after the chapter, with the
  stats they had before it and the items they had when they fell) or **Hard** (permadeath and stronger enemies) is
  chosen at New Game and can't be changed later.
- Hard's generic enemies are `HARD_LEVELS` (2) levels higher, 1 in the first chapters and for
  promoted enemies; a chapter can lower that with `hardLevels` (Varn Keep: 1, where the
  simulated Hard campaigns on the coast road stalled).
- **Proving Grounds** (`content/mapgen.ts`): a seeded generator draws an 18×12 map from a
  recipe (river, forest, ruins, pass, desert), places 8 deploy tiles on the left and 12 enemy
  tiles on the right, and keeps it only if every deploy tile reaches every enemy tile on foot
  within 44 movement (otherwise the next seed). `newSkirmishes` adds one (a `Skirmish` with
  `ground`) by the chapter just won from the third chapter on, Hard included; its enemies are
  a seeded pick of the ordinary enemies of every chapter won. A test generates 60 maps per
  recipe; the simulation must win at least 3 of 4 per recipe with an army that kept up.
- **Challenge rules** (`rules` on the campaign, chosen under the modes at New Game):
  *Ironman*: a lost chapter (not a skirmish or replay) ends the campaign (`loseCampaign`:
  `chapterId` null, `lost` the chapter) and there is no Rewind; *Frugal*: preparations have
  no Shop and no Armory. Quitting mid-battle isn't prevented.
- **After the ending** (`presentation/finishedScene.ts`): a finished campaign (`chapterId`
  null) can replay any chapter it won (`prepareReplay`: the final army, no recruits or convoy
  items, characters already in the army left off the map, no talks; `prepared.replay` marks
  it, also in suspend saves). `finishReplay` keeps the chapter's best rank (`bestRanks`) and
  nothing else. **New Game+** (`newGamePlus`) restarts in the same slot with `plus` + 1, the
  bonds and twice the starting gold; generic enemies are `PLUS_LEVELS` (2) higher per round
  and named ones get `HARD_BONUS` per round, recruitable characters excepted.
- **Extras** (title screen; `presentation/extrasScene.ts`): the support conversations seen in
  any campaign, a sound room, a gallery of the characters met, and the credits. What is
  unlocked (`content/extras.ts`) is the union of the slots in use and a record kept apart from
  them (`extras` in the store, `platform/extras.ts`), which every campaign save adds to and a
  backup carries; deleting a campaign doesn't take anything away.
- **Rewind** (Casual only): the battle scene keeps the state at the start of the last five
  player phases (`REWIND_TURNS`), and the map menu's Rewind puts one back. Because the
  engine is deterministic and the state is plain data, this is just a snapshot; it is kept
  in memory only, so a resumed battle starts with none.

### 5.7 Items and inventory

- 5 inventory slots per unit. The first usable weapon is the equipped one.
- Item kinds: **weapons** (rank requirement E–S), **staffs** — healing (heal = user's
  Mag + power) or **Sleep** (hit chance 30 + (Mag − target Res) × 5 + Skl; a sleeping unit
  skips its next N phases and cannot counter-attack; enemy casters target the most
  dangerous awake unit they have ≥ 40% against), **consumables** (Salve heals 10, Elixir heals fully). Keys, stat
  boosters and promotion items come later.
- **Tonics** (consumables with `boost`) permanently raise one stat, within the class cap.
- **Brave weapons** (`brave: true`) strike twice in a row when the wielder initiates
  combat (four times if it also doubles); counters are single strikes as usual. The
  forecast shows `×2` / `×4`.
- **Items menu** (after moving): Use (consumables, ends the turn), Equip (doesn't), Discard.
- **Trade** with an adjacent ally: pick an item, then a slot on the other side (swap or
  move). **Supply** (the convoy, 100 items): available to the lord and to units adjacent
  to the lord; one press sends or takes an item. Both commit the unit's move: it may
  still act afterwards but not move again (GBA behaviour).
- **Convoy:** for now each chapter defines its starting convoy; it carries over between
  chapters once the campaign is persisted (M5).

### 5.8 Objectives

- **Rout** — defeat all enemies.
- **Seize** — the lord waits on the throne/gate tile.
- **Defeat boss.**
- **Survive** — for N turns.
- **Defeat** — the named target (usually the boss) falls; other enemies may remain.
- **Arrive** — a lord reaches the marked tile (e.g. boarding a ship).
- **Defend** — keep enemies off a marked tile until N turns have passed; lost the moment an
  enemy stands on it. Enemies go for the tile whenever they can reach it.
- **Escort** — `unit` is an ally's spawn; it walks to the rectangle `at` on its own in the
  ally phase (AI `travel`). Won when it arrives, lost if it falls. `others` (3.6) names more
  allies to bring: won once all of them stand on `at`, lost if any falls.
- **Escape** — `at` names a rectangle of exit tiles. A player unit on one can **Escape**: it
  leaves the map (`GameState.escaped`, carried units with it) and stays with the army. Won
  when no player unit is left on the map and the lord got out; lost if the lord falls.

Loss conditions: lord dies; defended tile captured; optional turn limit.

### 5.9 Enemy AI

Profiles (`ai` on a chapter enemy):

1. **aggressive** (default): the best attack from any reachable tile; otherwise move toward
   the nearest tile it could attack from (or simply closer, if allies block the way).
2. **stationary:** never moves (bosses on thrones); attacks only what is already in reach.
3. **zone:** behaves as stationary until a hostile enters its `zone` (a rectangle object in
   the map) or it gets hurt; from then on it is aggressive for good.
4. **thief:** never fights. Empty-handed it opens the nearest chest it can reach (no key
   needed) or heads for one; the item goes to `stolen`, not its inventory. With loot, or once
   no chest is left, it runs for its `exit` (a rectangle object, marked red on the map) and
   escapes with it. Whoever defeats a thief gets the stolen items (or the convoy).
5. **travel:** never fights; walks toward its `exit` tiles (an escorted unit: the
   objective's), as far as it can without stopping where an enemy could reach it next
   phase. If nowhere on the way is safe it waits, unless its own tile isn't safe either.
6. **guard** (3.2): stays within 2 tiles (`GUARD_REACH`) of the enemy whose spawn is its
   `guard` (usually the boss): it attacks only from there, and otherwise goes back to its
   ward's side. Once the ward has fallen it is aggressive.

Behaviour on top of the profiles:

- **Target scoring:** expected damage, a strong preference for likely kills, a bonus for
  already wounded targets (focus fire), discounted by expected counter-damage and by the
  chance the counter kills the attacker; small bonus for targeting the lord; ties go to
  unit order. If every option scores below zero (a likely suicide), the unit holds position.
  On Hard every enemy is `cautious`: the chance of dying to the counter weighs twice as
  much, so it holds rather than throw itself away.
- **Squads** (3.2): enemies with the same `group` advance together. While none of them is
  hurt, a member that has nothing to attack doesn't end its move more than 2 tiles
  (`SQUAD_LEAD`) nearer the player than the group's rearmost advancing member, so riders
  wait for their foot soldiers. Once one is hurt, the squad fights at full speed. Starting
  enemies within 3 tiles of each other whose Mov differs by 2 or more form squads.
- **Salves** (3.2): a unit at half HP or less with a Salve or an Elixir, that can't likely
  finish anyone this turn, moves to its safest tile and drinks it (a stationary one drinks
  where it stands). Bosses from chapter 4 on carry a Salve, except those who regenerate.
- **Retreating:** a unit at 35% HP or less that can't likely finish anyone this turn falls
  back to the reachable tile where it would take the least damage, near an allied healer.
- **Healers:** a unit with a usable staff heals the ally missing the most HP (at least 30%
  or 8 HP) from the reachable tile farthest from hostiles. Unarmed units stay with allies,
  on the safest tiles nearby.
- Danger estimates (src/engine/danger.ts) are shared with the campaign simulation's
  careful player.

### 5.9c Puzzles (4.3)

**Extras → Puzzles** offers small battles with no luck: *Today* (one of 60 daily puzzles in
turn, by the player's own date) and a numbered list of 16, half "Win this turn", half "Win in
two turns". A puzzle (`content/puzzles.ts`, `puzzleBattle(seed, turns, ease)`) is a 12×8 map
with three of the army's characters (level 8, fixed weapons) against as many enemies (or one
more), many already hurt. Its state has `sure` (every strike that can land does, nothing is
critical: the forecast is exact) and `limit` (lost once the last turn is over, or as soon as
anyone of the army falls). Puzzle units have no growths, so nothing levels up by chance.

- **Foresight** (`engine/foresight.ts`): with sure hits and a deterministic AI, playing the
  enemy phase out on a copy of the state shows exactly what it will do. The map shows it
  (dashed lines to where each enemy will stop, arrows to whom it will strike with the damage,
  a cross on whoever falls) for the move being planned or the attack being aimed, not just
  for the battle as it stands.
- **Solver** (`engine/solver.ts`): `solveThisTurn` searches every order of attacks (fights
  from alike tiles tried once or twice, positions already seen skipped); `playLine` replays a
  line of player actions with the AI playing the phases between.
- **Picking** (`npm run puzzles`, `src/sim/puzzles.sim.ts`): for each seed, one-turn puzzles
  are tuned from tougher enemies toward weaker (`ease`) until the solver finds a win, then
  kept only if random attacks seldom win; two-turn puzzles are kept if they can't be won in
  one turn and some of 160 random first turns lead to a second turn the solver wins. The way
  found is stored in `content/puzzles.json`, and `puzzles.test.ts` replays every one, so a
  rule or AI change can't quietly make a puzzle impossible (rerun `npm run puzzles` then).
- In a puzzle Advice is off and the map menu has **Restart** and **Quit** (back to the list);
  on Game Over, A tries again and B goes back to the list. Puzzles can't be suspended.
  Solved puzzles are kept in the Extras record (`puzzles`).

### 5.9b The tactician (4.1)

The careful player the campaign simulation plays with lives in `src/engine/tactician.ts`:
`advise(data, state, unitId, memory)` returns an action for one player unit and a reason
(`AdviceReason`: seize, attack with its kill chance, drink, retreat, advance, hold …). The
simulation plays every player unit with it; the battle scene offers it as **Advice** in the
map menu: the suggested path and target are drawn on the map with the reason in words, A does
it, B goes back and L shows the next ready unit's. In fog of war the advice only knows the
enemies the player can see (if a hidden one blocks the move, the advice is to wait). Advice
changes nothing by itself and isn't counted as a cheat: the player still chooses.

AI is deterministic given state (ties broken by unit order), so its turns are replayable.

## 6. Content

All game content is data, not code, stored as JSON in `/content` and validated with Zod at
load time (unknown ids, missing fields and out-of-range values fail fast with a clear error).

### 6.1 Content files

Schemas live in `src/content/schema.ts`; cross-references are checked in `src/content/load.ts`.
All problems are collected and reported together, each prefixed with file and path, e.g.
`content/chapters/ch2.json: enemies[3]: unknown item 'banana'`.

| File | Contents |
|---|---|
| `content/terrain.json` | `id, name, avoid, def, moveCost{foot, armor, horse, flier}` (`null` = impassable) |
| `content/classes.json` | `id, name, letter` (placeholder glyph)`, moveType, mov, weaponTypes` (incl. `"staff"`)`, baseStats, growths, caps` |
| `content/items.json` | By `kind` — weapon (`sword`…`dark`): `might, hit, crit, weight, range[min,max], uses, rank, wexp, effective?`; `"staff"`: `heal, range, uses, rank, wexp, exp`; `"consumable"`: `heal, uses` |
| (chapters) `gold`, `shop` | Reward for winning, and the preparations shop's stock (item ids with a `price`) |
| `content/skills.json` | Class skills: `id, name, text` and effects (§5.5f) |
| `content/supports.json` | Support pairs: `units` (two unit ids), `C`, `B`, `A` (dialogue lines), `ending` |
| `content/units.json` | Playable characters: `id, name, classId, level, stats, growths, items, ranks` (e.g. `{"sword": "D"}`)`, isLord?` |
| `content/chapters/*.json` | One file per chapter (below) |

```jsonc
// content/chapters/ch2.json
{
  "id": "ch2", "title": "The Old Fort",
  "map": "ch2",                                   // maps/ch2.json
  "next": "ch3",                                  // optional; omitted on the last chapter
  "objective": { "type": "seize", "at": "throne" }, // or rout / {"type":"survive","turns":8} / {"type":"defeat","target":"boss"} / {"type":"defend","at":"granary","turns":7} / {"type":"escape","at":"exit"}
  "party": ["aren", "bryn", "ilse", "tove"],      // placed on deploy slots in order
  "convoy": ["elixir", "steel_lance"],            // items added to the convoy at chapter start
  "enemies": [
    { "spawn": "boss", "name": "Hald", "classId": "knight", "level": 6,
      "items": ["javelin"], "ai": "stationary", "boss": true, "bonus": { "hp": 5, "str": 2 } }
  ]
}
```

- **Generic enemies** get the class's base stats plus *average* growth per level above 1
  (rounded), plus an optional `bonus` for bosses. Named player units use their own stats.
- **Campaign order** follows `next`; the first chapter is the one no other chapter points to.
- `par`: the turns a good player needs (first set from `npm run sim`'s averages; survive and
  defend chapters at most their turn count). The chapter's rank compares the turns taken with it.
- Generic enemies get exactly the weapon ranks their items require.
- An enemy can instead be a **named character**: `{ "spawn": "rook", "unit": "rook" }` uses
  that character's stats and items (needed for Talk recruits).
- `allies`: computer-controlled green units on the player's side (same format as
  enemies), acting in their own Ally Phase after the enemy phase; losing them has no penalty.
- More chapter fields: `reinforcements` (enemies plus `turn`), `villages`
  (`{ at, item?, lines }`), `mapShops` (`{ at, items }`), `chests` (`{ at, item }`), `trait`
  on an enemy (`rally`, `regenerate`), `talks`
  (`{ from, to, lines, recruit }`), `ai: "zone"` + `zone` and `ai: "thief"` + `exit` on
  enemies, and `branches` / `road` for a fork in the road (§5.5h).
- Classes: `tier`, `promotesTo`, `promotionGains`, `picksLocks` (thieves open doors and
  chests without keys), `razesVillages` (enemy brigands and pirates burn villages).
- Move types: `foot`, `armor`, `horse`, `flier`, and `pirate` (like foot, but crosses
  rivers and the sea at cost 2). Consumables have exactly one of
  `heal`, `opens` (keys) or `promotes` (Mentor Crest). Terrain may have `lock` + `opensTo`.
- **Later additions** (as their milestones arrive): promotion, reinforcements, events,
  dialogue ids.

### 6.2 Maps (Tiled)

- Authored in [Tiled](https://www.mapeditor.org/) as JSON (`maps/<name>.json`), 16×16
  orthogonal, finite, CSV tile data. Open the map file in Tiled and edit away.
- **Tileset:** `maps/terrain-tileset.json` + `maps/terrain.png` (placeholder image). Each
  tile has a string property `terrain` naming a terrain id. To add a terrain type: add it to
  `content/terrain.json`, add a tile to the tileset with that property, extend the image.
- **Exactly one tile layer** holds the terrain.
- **Object layers** hold named markers (point or rectangle objects; the tile under the
  object's top-left corner counts):
  - type `deploy` — player start slots, filled in name order (`deploy1`, `deploy2`, …);
  - type `spawn` — enemy positions, referenced by name from the chapter;
  - anything else a chapter refers to by name, e.g. a seize point.
- Enemy stats and AI live in the chapter JSON, keeping maps about geometry only.
- **Map plans** (`tools/maps/plan.mjs`, `npm run map`): a map can also be written as text,
  rows of terrain characters and a list of objects, and built into a Tiled map; `plan` turns
  any map back into one. Every map survives the round trip (`mapPlans.test.ts`).

### 6.2b Hints

A chapter may carry `"hints": [{ "on": "start" | "move" | "target" | "enemy-phase", "text": "…" }]`:
each is shown once per battle (start of the first player phase, first move, first target
choice, first enemy phase) in a panel placed away from the cursor, and any input dismisses
it. Chapter 1 teaches the basics; later chapters introduce their new objective or rule.

### 6.3 Dialogue

Each chapter has `intro` (before the battle) and `outro` (after a victory) lines:

```json
"intro": [
  { "speaker": "Bryn", "side": "right", "text": "The brigands still hold the bridge, Aren." },
  { "speaker": "Aren", "side": "left",  "text": "Then we take it back." }
]
```

- `speaker` is the displayed name; names of the player's units get an ally-coloured
  placeholder portrait (initials), anyone else an enemy colour.
- The scene types text out; A finishes the line or advances, Start skips the scene.
- A chapter's `backdrop` (one of `BACKDROPS` in `schema.ts`) is the painted scene behind its
  intro and outro (`assets/backdrops/<id>.png`, 240×100, bottom-aligned with the text box).
  Supports and conversations in battle keep the plain background.
- `"face"`: the speaker's expression on that line, `smile`, `angry`, `worried` or
  `surprised` (absent: neutral), from the portrait's face strip. The key story lines are
  tagged; a test checks every tagged speaker has a strip.
- `"if": "<unit id>"` shows a line only while that character is alive in the army, and
  `"unless": "<unit id>"` only while they are not (never recruited, or fallen). This is
  how a story beat changes with permadeath and optional recruits (chapter 12's reveal
  comes from Caius if he was talked into joining, otherwise from Liv reading his letters).
- **Permadeath in dialogue:** a line spoken by a playable character who could be in the
  army by then but isn't (fallen, or never recruited) is skipped, or spoken by the first
  character in its `"fallback": ["bryn", "sela", "aren"]` who is still in the army (never
  the speaker of the line right before or after). Story-carrying lines have a fallback
  chain ending with Aren; personal lines have none. Characters who haven't joined yet
  speak freely, as non-player characters. A test checks every chapter with only Aren left.
- Richer branching (flags, choices) can later move to a scripting format such as Ink.

## 7. Campaign flow

```
Title → New Game (pick slot) / Continue (pick slot) / Resume Chapter (suspend)
  → Chapter intro dialogue
  → Preparations (pick units; items with the convoy and between units)
  → Battle (player/enemy phases until win or loss)
       loss → Game Over → retry the chapter from its start
       Suspend (map menu) → save mid-battle → title
  → Chapter outro dialogue
  → Summary ("progress saved", who fell) — the campaign is saved automatically
  → World map: the next chapter (one of two roads after chapter 6), or a skirmish
    (→ preparations → battle → summary → world map)
  → next chapter, or after the last one the epilogue: one page per surviving character
    (their `ending` in units.json), then "The End" naming the fallen
  → Continue on a finished slot: The Regent's Shadow / The Trials / Today's Trial /
    Replay a chapter / New Game+
Extras → Before the Throne (once any slot has finished a campaign) → New Game in a slot
Extras → The Serpent Seal (the same) → New Game in a slot
Extras → Puzzles → Today / a numbered puzzle → back to the list
```

**The Regent's Shadow (3.0).** Chapters with `"act": 2` form a second road
(`content.sequel`: its first chapter and routes; the loader keeps the acts apart and checks
nobody joins twice across both). `startSequel` turns a finished campaign into one at the
sequel's first chapter (`sequel: true`, purse + `SEQUEL_GOLD`, skirmishes closed); from
there it is an ordinary campaign: world map, Proving Grounds, suspend, Ironman. Its chapters
are numbered on from the first campaign's last (`chapterNumber`). When its last chapter is
won the campaign is finished again (`sequelFinished`), and the epilogue uses each unit's
`sequelEnding` (falling back to `ending`). Its lines use `fallback`, `if` and `unless` like
the first campaign's, and a test plays it with Aren alone.

**Before the Throne (4.0).** Chapters with `"act": 0` form the prequel (`content.prequel`),
a campaign of its own: `newPrequel` starts it in a save slot (`prequel: true`) at its first
chapter, which recruits its own lord (Ansa) and army (the Northwatch); nobody from the
first campaign is in it. Its six chapters are numbered from 1, the world map shows only its
own road, and its last chapter ends it with the epilogue of its own cast (their `ending`).
Modes and challenge rules work as usual; a finished prequel offers the Trials and Replay,
but not New Game+ or The Regent's Shadow. It opens in Extras once any slot holds a finished
campaign (the first, the Shadow, or the prequel itself). The balance check plays it too.

**The Serpent Seal (5.0).** Chapters with `"act": 3` form a campaign of its own
(`content.seal`), started by `newSeal` (`seal: true`), exactly like the prequel: its own
army, chapters numbered from 1, its own road on the world map, the Trials and Replay when
finished but not New Game+ or the Shadow, and it opens in Extras on the same condition. Its
lord is Caius, who isn't one in the first campaign: the first chapter's `lord` field makes
that recruit the lord in this campaign only (the loader checks the field names one of the
chapter's recruits). Its epilogue uses each unit's `sealEnding` (falling back to `ending`).
It runs alongside the first campaign's war and ends where chapter 12 begins, so Aren's army
only appears in dialogue: the soldiers fought are generic. Each chapter leans on a piece of
living terrain (fire, old bridges, night, cracked walls). The balance check plays it too.

**Campaign state** (`src/content/campaign.ts`) is plain data: the chapter to play next,
the **roster** (every recruited unit with level, EXP, stats, growths, items, weapon ranks
and `alive`/`dead` status), the convoy, and the chapters completed.

- Units join through a chapter's `recruits` list. Each unit is recruited exactly once.
- **Deployment:** chosen in the preparations screen (lords always deploy); by default
  living units, lords first, then roster order, up to the map's deploy slots.
- **After a victory:** survivors keep their growth and items; deployed units missing at the
  end have **fallen permanently** (their items went to the convoy); the convoy carries over.
  Units start every chapter at full HP.
- **Records and ranks** (`src/content/records.ts`): the battle's `tally` (engine: fights and
  kills of each player unit, counted in the attack) is added to each deployed unit's
  `records` (with one more chapter), and the campaign's `history` gets the chapter's turns
  and fallen count. The rank is derived from these and the chapter's `par`: S within par with
  nobody fallen, one rank lower per fallen unit and for going over par, two for going over
  1.5 × par, down to D.

## 8. Persistence

### 8.1 Storage

```ts
interface SaveStore {            // raw key → JSON value storage
  load(key: string): Promise<unknown>;
  save(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}
```

- `IndexedDbStore` (via `idb-keyval`) in the browser — saves live in that browser's
  storage for the site; `MemoryStore` in tests.
- `TauriFileStore` in the desktop build — one pretty-printed JSON file per key in the app
  data folder (Windows: `%APPDATA%\io.github.nerggnet.tactics\saves\`; Linux:
  `~/.local/share/io.github.nerggnet.tactics/saves/`),
  via three small Rust commands in `src-tauri/src/lib.rs` (`load_save`, `write_save`,
  `delete_save`). Writes go to a temp file and are renamed, so a crash never leaves a
  half-written save; keys are restricted to `[a-z0-9_]`.
- `Saves` (`src/platform/saves.ts`) sits on top: slot summaries, campaign saves, the suspend
  save — always validated against the current content.

### 8.2 Save types

| Key | When | Contents |
|---|---|---|
| `slot1`–`slot3` (**campaign**) | New game, and automatically after each victory | `{ version, kind, savedAt, campaign }` |
| `suspend` (one) | Map menu → Suspend | `{ version, kind, savedAt, slot, campaign, prepared, battle }` — the campaign as it was at chapter start plus a full `GameState` snapshot (RNG state included, so the battle continues exactly). Deleted when resumed, to keep permadeath meaningful. |

Development runs started with `?chapter=` are not saved and cannot suspend.

### 8.3 Versioning and validation

Every save has `version` (currently 2; v1 → v2 adds the battle's reinforcements and map
events and the suspend save's `prepared` campaign). Smaller additions are optional fields
instead, so older saves load unchanged: e.g. 1.1's unit `records`, the campaign's `history`
and the battle's `tally`, 1.2's `bonds` (campaign and battle), and 1.3's `gold` (campaign,
battle and villages). Loading runs migrations `v1 → v2 → … → current`
(`MIGRATIONS` in `src/platform/saveFormat.ts`), then validates the whole file with Zod and
checks that every chapter, class, item and terrain it mentions still exists. A save from a
newer game version or a damaged/incompatible save is shown as "unreadable" instead of
crashing. Never change the saved shape without bumping the version and adding a migration.

## 9. Testing strategy

- **Engine unit tests:** movement ranges against hand-made tiny maps; combat formulas
  against known GBA cases; doubling, triangle, breaking weapons; level-up with a fixed seed.
- **Scenario tests:** load a small chapter, apply a scripted action list, assert the final
  state (golden tests). Replays from bug reports become regression tests.
- **AI tests:** given a position, assert the chosen action; simulate full enemy phases.
- **Content tests:** all JSON content passes schema validation and all cross-references resolve.
- **Campaign simulation and balance:** `npm run sim` plays the whole campaign with the
  AI on both sides; a nightly workflow (`.github/workflows/nightly.yml`) runs 16 campaigns on
  each road in Classic and Hard, with and without side chapters, and keeps the reports;
  `npm run balance` (in CI) checks that Classic and Hard have no dead
  ends over several seeds.
- **End-to-end tests** (Playwright, `e2e/`): the built game in a real browser, on a
  desktop and a phone screen — a turn with the keyboard, touch controls and tapping,
  fights and the battle screen, promotion, options, backups, offline play, the ending.
  They run in CI before every deploy.
- Look and feel are still checked by hand.

## 10. Milestones

Each milestone ends with something runnable.

### M1 — Walking skeleton ✅
- Add PixiJS. Fixed 240×160 canvas, integer scaling.
- Hardcoded small map (e.g. 15×10) and 3 player + 3 enemy units, placeholder graphics.
- Cursor movement, select unit, show movement range, move along path, Wait.
- Units grey out after acting; End Turn returns them to ready.
- Engine: `GameState`, `apply`, movement (Dijkstra with terrain costs), tests.

### M2 — Combat ✅
- Attack ranges, target selection, combat forecast window.
- Hit/crit/damage/doubling/weapon triangle, 2RN, seeded RNG.
- Unit death and removal; enemy phase with aggressive AI.
- Rout objective → victory / game-over screen.

### M3 — Content pipeline ✅
- Zod schemas; classes, units, items, terrain from JSON.
- Maps from Tiled; chapter definitions; seize and survive objectives.
- Unit info, terrain info, and full stat screens.

### M4 — Progression ✅
- EXP and level-ups (with level-up window), weapon ranks.
- Inventory management, Items menu, Trade, convoy.
- Staffs and healing.

### M5 — Campaign & persistence ✅
- Chapter sequence, dialogue scenes, title screen.
- Campaign saves and suspend saves (IndexedDB in the browser).
- Permadeath carried across chapters.
- Tauri desktop shell; `TauriFileStore`; first desktop build (macOS `.app` + `.dmg`).

### M6 — Depth ✅
- AI profiles (stationary, zone-triggered, target scoring, healers).
- Reinforcements, scripted events (talk, visit, villages, doors, chests).
- Preparations screen (pick units, items with convoy and between units); rescue/drop; promotion.

### M7 — Polish ✅
- Art pipeline: PNGs in `assets/` replace placeholder tiles, map sprites (with idle
  animation frames) and portraits — see [ART.md](ART.md).
- Sound: synthesized effects and three chiptune loops (`src/presentation/audio.ts`,
  `songs.ts`), each replaceable by files in `assets/sfx` and `assets/music`.
- Options: animation speed (Normal/Fast/Instant), music and sound volume, key rebinding
  (swaps on conflict); saved next to the saves. Hold B to fast-forward animations and
  enemy turns.
- Packaging: GitHub Actions builds the desktop apps on version tags into a release.

### M8 — Release ✅
- Pixel art for every terrain, class and character (`tools/pixelart`).
- A 13-chapter campaign with an epilogue; Classic, Casual and Hard modes.
- The web version on GitHub Pages: installable, works offline, updates itself;
  on-screen touch controls for phones.
- Battle screens with battle sprites, and the promotion ceremony.
- Desktop releases for Windows (a setup .exe; an .msi too until 3.0.1) and Linux (AppImage), signed for the
  built-in updater, which offers new versions on the title screen.
- Not done: code signing (Windows SmartScreen warns), macOS builds (paused; they need paid signing).

### 2.0 — The road between battles ✅
- Shipped as releases 1.1 to 2.0: records
  and chapter ranks, Casual rewind; supports (20 pairs); gold and the shop; branching
  promotions and class skills; the world map and skirmishes; the fork after chapter 6 with
  the mountain road, four side chapters and the escape, escort, thief, tide and sandstorm
  rules; music for each road; the Extras menu.
- A whole-campaign end-to-end test (`e2e/campaign.spec.ts`) plays both roads from New Game
  to The End.
- Not done: shops on maps, a separate camp screen, enemy skills (the
  first and last came in 2.5).

### 3.0 — After the Throne ✅
- Shipped as releases 2.1 to 3.0: battle
  scenes at full resolution with an animation per weapon (2.1); map tools, a trustworthy
  simulation and a nightly deep check (2.2); chapter select and New Game+ (2.3); generated
  maps, Proving Grounds and the Ironman and Frugal rules (2.4); enemy skills on Hard, boss
  traits and map shops (2.5); living maps (2.6); portrait expressions and dialogue backdrops
  (2.7); a colour-blind mode and a strings table (2.8); and The Regent's Shadow, an
  eight-chapter follow-up campaign (3.0).
- Not done: a translation (waiting for a language to be chosen) and code signing.

### 4.0 — Fewer clicks, more road ✅
- Shipped as releases 3.1 to 4.0: Wait after
  Attack, marked enemy ranges, turn and par on screen, a battle log and target memory (3.1);
  squads, guards, Salves and caution on Hard (3.2); three songs for the Shadow and weather
  ambience (3.3); the Forge (3.4); the Trials and Today's Trial (3.5); four side chapters for
  the Shadow, with thin ice and two-child escorts (3.6); and Before the Throne, a six-chapter
  prequel with its own army (4.0).
- Not done: new support conversations for the Shadow's side chapters, and the prequel's
  events echoing in a later New Game.

### 5.0 — The other side ✅
- Planned as releases 4.1 to 5.0:
  - **4.1 The Tactician** ✅: Advice in the map menu, from the simulation's careful player,
    with its reason in words.
  - **4.2 Living terrain** ✅: fire that spreads through forests, old bridges and cracked
    walls an axe can break, and day and night; on generated maps for now.
  - **4.3 Puzzles** ✅: short battles with no luck, where every enemy shows its next move;
    each one solved by the solver before it is offered.
  - **5.0 The other side** ✅: The Serpent Seal, a six-chapter campaign of Varnhold's side
    of the war (act 3), led by Prince Caius, each chapter built on the living terrain.

## 11. Open decisions

Proposed defaults are in **bold**; revisit before the milestone that needs them.

| # | Question | Options | Needed by |
|---|---|---|---|
| 1 | Hit RNG | ~~Open~~ **Decided: 2RN true hit** | M2 |
| 2 | Casual mode | ~~Open~~ **Decided: Classic, Casual and Hard, chosen at New Game** | M5 |
| 3 | Resolution | ~~Open~~ **Decided: 240×160, 16 px tiles (GBA)** | M1 |
| 4 | Fog of war | ~~Open~~ **Decided: per chapter** (`fog`), first used in chapter 8 | M6 |
| 5 | Str/Mag | ~~Open~~ **Decided: separate stats** | M2 |
| 6 | Dead unit's items | ~~Open~~ **Decided: to the convoy, as far as it has room** (Casual: they stay with the unit) | M5 |
| 7 | Weapon durability | ~~Open~~ **Decided: yes, one use per strike attempt** | M2 |
| 8 | Title / app id | ~~Open~~ **Decided: "Velden: The Serpent's Throne"** (short: Velden; "Tactics" until 0.39), app id `io.github.nerggnet.tactics` (unchanged: it names the save folder; the repository and web address keep `tactics` too) | M5 |
| 9 | Story & setting | ~~Open~~ **Decided: a 13-chapter first campaign** (`content/chapters`) | M5 |
