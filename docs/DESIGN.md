# Tactics — Design Document

*Working title. Status: draft, planning phase. Last updated 2026-12-01.*

## 1. Vision

A single-player, turn-based tactics RPG in the style of the GBA-era Fire Emblem games:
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

- Mobile/touch, multiplayer, online features, cloud saves.
- Advance Wars-style production/economy.
- Final art and audio — placeholders until the game is proven fun.

## 2. Platform & technology

| Concern | Choice | Notes |
|---|---|---|
| Language | TypeScript (strict) | `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` enabled. |
| Rendering | PixiJS v8 | Added in Milestone 1. Used only by the presentation layer. |
| Build / dev | Vite | Day-to-day development runs in a browser tab. |
| Tests | Vitest | Engine is tested headlessly; no rendering in tests. |
| Content validation | Zod | Added in Milestone 3. Schemas validate all JSON content at load. |
| Map editor | [Tiled](https://www.mapeditor.org/) | Maps exported as JSON into `/maps`. |
| Pixel art (later) | Aseprite | |
| Desktop shell | Tauri v2 | Added when save files are implemented. Requires a Rust toolchain (`rustup`), not yet installed. |
| Target platform | Desktop (macOS first; Windows/Linux via Tauri) | |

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
    rng.ts          seeded PRNG, 1RN/2RN rolls
    leveling.ts     EXP, growth rolls
    objectives.ts   win/lose evaluation
    ai.ts           enemy behaviors (aggressive, stationary)
  /content        loaders + Zod schemas
  /presentation   Pixi app, scenes, cursor, menus, windows, sprite registry
  /platform       SaveStore implementations, settings
/content          JSON: classes, units, items, terrain, chapters, dialogue
/maps             Tiled maps (JSON export)
/docs             this document and others
/src-tauri        desktop shell (later)
```

## 4. Presentation

- **Internal resolution:** 240×160 (GBA), 16×16 px tiles → 15×10 tiles visible.
  Maps larger than the screen scroll with the cursor. *(Open decision — see §11.)*
- **Scaling:** integer scale only, nearest-neighbour filtering, letterboxed in the window.
- **Placeholder graphics** (until real art exists), drawn procedurally through the sprite registry:
  - Units: 14×14 coloured box with the class letter. Blue = player, red = enemy,
    green = allied NPC. Greyed out after acting. 1-px HP bar along the bottom.
  - Terrain: flat colours with simple patterns (plains, forest, mountain, water, wall, fort,
    village, gate, throne).
  - Portraits: coloured square with the character's initials.
- **Overlays:** blue movement range, red attack range, green staff range, toggleable
  enemy threat zone (all enemies or selected ones).
- **Windows:** unit info (on hover), terrain info, combat forecast, action menu,
  full stat screen, dialogue box with portrait and name plate.
- **Animations:** map-sprite movement along the path, map-level attack bumps and damage numbers.
  Full battle-screen animations are a late, optional milestone. All animations obey a
  speed setting (normal / fast / off).

### Controls

Keyboard and gamepad first; mouse support is a bonus.

| GBA | Keyboard | Function |
|---|---|---|
| D-pad | Arrow keys | Move cursor / navigate menus |
| A | Z / Enter | Confirm / select |
| B | X / Esc | Cancel / back; hold to speed up |
| L | A | Cycle to next ready unit |
| R | S | Unit stat screen |
| Start | Space | Map menu (end turn, objectives, unit list, suspend, options) |
| Select | Tab | Toggle enemy threat zone |

## 5. Game rules

Rules follow GBA Fire Emblem conventions unless stated otherwise. All numbers here are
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

- Levels 1–20 per class tier. 100 EXP = level up; EXP resets to 0.
- EXP from combat depends on level difference and whether the enemy was defeated
  (GBA formula as a starting point; bosses give a bonus). Staff use gives fixed EXP.
- **Level up:** each stat rolls independently against the unit's growth rate (%),
  capped by class caps. Growth rolls use the same seeded RNG.
- **Promotion** (tier 1 → tier 2 with a promotion item at level 10+) is a later milestone.

### 5.6 Permadeath

- A player unit reduced to 0 HP is **dead** for the rest of the campaign: removed from the
  roster, their items are lost (GBA) or sent to the convoy *(tune later)*.
- Death of a **lord** (story-critical unit) is an immediate Game Over.
- Some story units may instead "retreat" (wounded, cannot be fielded again) — content-level flag.
- **Casual mode** (fallen units return after the chapter) is an optional difficulty setting.
  *(Open decision — see §11.)*

### 5.7 Items and inventory

- 5 inventory slots per unit. The first usable weapon is the equipped one.
- Weapons have rank requirements (E–S) per weapon type; ranks grow with use.
- Consumables: Vulnerary (heal 10), Elixir (full heal), door/chest keys, stat boosters,
  promotion items.
- **Convoy:** shared storage, accessible by the lord (adjacent units can access via
  the lord) and in the preparations screen.

### 5.8 Objectives

- **Rout** — defeat all enemies.
- **Seize** — the lord waits on the throne/gate tile.
- **Defeat boss.**
- **Survive** — for N turns.
- **Defend** — no enemy reaches a tile for N turns.

Loss conditions: lord dies; defended tile captured; optional turn limit.

### 5.9 Enemy AI

Built incrementally:

1. **Aggressive:** attack the best target in reach this turn, otherwise move toward
   the nearest player unit.
2. **Stationary / guard:** never move (bosses on thrones) or only attack in range.
3. **Zone-triggered:** idle until a player unit enters a region, then aggressive.
4. **Target scoring:** prefer kills, high damage, low counter-damage, weak units, and
   healers/lords; weighting tuned per AI profile.
5. **Healers** heal wounded allies; **thieves** go for chests and escape points.

AI is deterministic given state (ties broken by unit order), so its turns are replayable.

## 6. Content

All game content is data, not code, stored as JSON in `/content` and validated with Zod at
load time (unknown ids, missing fields and out-of-range values fail fast with a clear error).

### 6.1 Data model (sketch)

```ts
type ClassDef = {
  id: string; name: string; letter: string;          // letter = placeholder glyph
  tier: 1 | 2; moveType: MoveType; mov: number;
  weaponTypes: WeaponType[]; baseStats: Stats; caps: Stats;
  promotesTo?: string[];
};

type UnitDef = {                                      // static template
  id: string; name: string; classId: string; level: number;
  baseStats: Stats; growths: Stats;                   // growths in %
  weaponRanks: Partial<Record<WeaponType, Rank>>;
  inventory: string[]; isLord?: boolean; portraitId?: string;
};

type UnitInstance = {                                 // live, in the save file
  defId: string; classId: string; level: number; exp: number;
  stats: Stats; hp: number; weaponRanks: Partial<Record<WeaponType, number>>;
  inventory: { itemId: string; uses: number }[];
  status: "alive" | "dead" | "retreated";
};

type ItemDef = {
  id: string; name: string; kind: WeaponType | "consumable" | "key" | "booster";
  might?: number; hit?: number; crit?: number; weight?: number;
  range?: [min: number, max: number]; uses: number; rank?: Rank;
  effective?: MoveType[];                             // e.g. bows vs fliers
};

type TerrainDef = {
  id: string; name: string; avoid: number; def: number; heal?: number;
  moveCost: Record<MoveType, number | null>;          // null = impassable
};

type ChapterDef = {
  id: string; title: string; mapFile: string;
  objective: Objective; turnLimit?: number;
  playerSlots: { x: number; y: number }[];            // deployment tiles
  forcedUnits: string[];
  enemies: EnemyPlacement[]; reinforcements: Reinforcement[];
  events: ChapterEvent[];                             // talk, visit, turn-start, area triggers
  preDialogue?: string; postDialogue?: string;        // dialogue script ids
};
```

### 6.2 Maps

- Authored in Tiled, 16×16 tile grid, exported as JSON.
- **Terrain layer:** tile ids map to `TerrainDef` ids via a tileset property.
- **Object layer:** player deployment slots, enemy spawns, event regions (named rectangles).
  Enemy stats/AI live in the chapter JSON and reference spawn names, keeping the map file
  about geometry only.

### 6.3 Dialogue

Simple JSON scripts to start:

```json
[
  { "speaker": "lord",   "side": "left",  "text": "The bridge is ahead." },
  { "speaker": "knight", "side": "right", "text": "Stay close, my lady." }
]
```

Branching dialogue (flags, conditions) can later move to a scripting format such as Ink if needed.

## 7. Campaign flow

```
Title → New game / Continue / Resume (suspend)
  → Chapter intro dialogue
  → Preparations (pick units, trade, convoy, view map)   [later milestone]
  → Battle (player/enemy phases until win or loss)
       loss → Game Over → back to title / last campaign save
  → Chapter outro dialogue
  → Save prompt (campaign save)
  → next chapter
```

## 8. Persistence

### 8.1 Abstraction

```ts
interface SaveStore {
  list(): Promise<SaveSlotInfo[]>;
  load(slot: SlotId): Promise<SaveFile>;
  save(slot: SlotId, data: SaveFile): Promise<void>;
  remove(slot: SlotId): Promise<void>;
}
```

- `IndexedDbStore` — used when running in the browser (development).
- `TauriFileStore` — JSON files in the OS app-data directory, e.g.
  `~/Library/Application Support/<app-id>/saves/` on macOS. Human-readable for debugging.

### 8.2 Save types

| Type | When | Contents |
|---|---|---|
| **Campaign save** (3 slots) | Between chapters | Roster (`UnitInstance[]`), convoy, chapter index, story flags, RNG seed, settings snapshot, playtime |
| **Suspend save** (1 slot) | Anytime mid-battle via the map menu | The chapter's initial battle state + the action log since it started (or a full snapshot). Deleted when resumed, to keep permadeath meaningful. |

### 8.3 Versioning

Every save file has `{ version: number }`. Loading runs a chain of migration functions
`v1 → v2 → … → current`. Never change the shape of saved data without adding a migration.

## 9. Testing strategy

- **Engine unit tests:** movement ranges against hand-made tiny maps; combat formulas
  against known GBA cases; doubling, triangle, breaking weapons; level-up with a fixed seed.
- **Scenario tests:** load a small chapter, apply a scripted action list, assert the final
  state (golden tests). Replays from bug reports become regression tests.
- **AI tests:** given a position, assert the chosen action; simulate full enemy phases.
- **Content tests:** all JSON content passes schema validation and all cross-references resolve.
- The presentation layer is verified manually.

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

### M3 — Content pipeline
- Zod schemas; classes, units, items, terrain from JSON.
- Maps from Tiled; chapter definitions; seize and survive objectives.
- Unit info, terrain info, and full stat screens.

### M4 — Progression
- EXP and level-ups (with level-up window), weapon ranks.
- Inventory management, Items menu, Trade, convoy.
- Staffs and healing.

### M5 — Campaign & persistence
- Chapter sequence, dialogue scenes, title screen.
- Campaign saves and suspend saves (IndexedDB first).
- Permadeath carried across chapters.
- Add Tauri; `TauriFileStore`; first desktop build.

### M6 — Depth
- AI profiles (stationary, zone-triggered, target scoring, healers).
- Reinforcements, scripted events (talk, visit, villages, doors, chests).
- Preparations screen; rescue/drop; promotion.

### M7 — Polish
- Real art (map sprites, tiles, portraits, UI skin), sound and music.
- Options (animation speed, volume, key rebinding), battle animations (optional).
- Packaging and distribution.

## 11. Open decisions

Proposed defaults are in **bold**; revisit before the milestone that needs them.

| # | Question | Options | Needed by |
|---|---|---|---|
| 1 | Hit RNG | ~~Open~~ **Decided: 2RN true hit** | M2 |
| 2 | Casual mode | **Classic only at first, casual as an option later** / both from start | M5 |
| 3 | Resolution | ~~Open~~ **Decided: 240×160, 16 px tiles (GBA)** | M1 |
| 4 | Fog of war | **Not in v1** / some chapters | M6 |
| 5 | Str/Mag | ~~Open~~ **Decided: separate stats** | M2 |
| 6 | Dead unit's items | **Lost (GBA)** / sent to convoy | M5 |
| 7 | Weapon durability | ~~Open~~ **Decided: yes, one use per strike attempt** | M2 |
| 8 | Working title / app id | `tactics` placeholder | M5 (Tauri app id, save folder) |
| 9 | Story & setting | TBD — tone, cast, number of chapters for a first campaign | M5 |
