# Velden 3.0 Roadmap: "After the Throne"

*Status: proposal, written after 2.0.0 and the 2.1 battle screens (2026-12-04). Releases 2.2 to
3.0 below; each is a working release that deploys from `main`.*

## 1. Where 2.0 stands

2.0 filled in what happens between battles: supports, gold and a shop, promotion choices and
skills, a world map, two roads and four side chapters, and Extras. 2.1 redrew the battle
screen at full resolution, with an animation for every weapon.

What is still thin:

- **Little reason to play on.** Once the ending has played, a campaign is over. Only the
  other road and Hard are left.
- **Every battle is hand-made.** Skirmishes reuse maps already won; nothing is ever new.
- **The map is still.** Tides, sandstorms and snow show only as toasts and tints. Water
  doesn't move, and dialogue plays on a plain background with portraits that never change
  expression.
- **Hard is just more numbers.** Enemies are a level or two higher; they don't fight
  differently.
- **Some players are left out.** There is no colour-blind support.

## 2. Pillars (unchanged)

Readable tactics: every number visible and the forecast always true; 240×160 pixel art;
short turns; no online features; old saves keep working (`saveFixtures.test.ts`).

## 3. Features

### 3.1 Housekeeping (2.2)

- **Map tools in the repository.** `tools/maps/` builds Tiled maps from an ASCII plan and a
  list of objects (the script the 1.6–1.8 maps were drawn with), and renders previews. New
  maps (3.0 needs eight) start from it.
- **A simulation that can be trusted run by run.** No state shared between simulated
  battles; a test checks a campaign gives the same result whatever ran before it.
- **Faster updates.** The game code and the Pixi library ship as separate files, so an
  update downloads only the game.
- **A nightly deep check.** A scheduled workflow runs the 16-campaign simulation on both
  roads and modes and keeps the report, so drifts in difficulty show up without slowing
  every push.

### 3.2 Again! (2.3)

- **Chapter select** for a finished campaign: Continue on a completed slot offers *Replay a
  chapter*. Any chapter that campaign won can be fought again with the army as it ended:
  for practice and for a better rank (each chapter keeps its best). Nothing else changes,
  and deaths in a replay don't count.
- **New Game+**: a finished campaign can start again from chapter 1. Support ranks carry
  over, the purse starts twice as full, and every enemy is two levels higher for each round
  of New Game+ (on top of the mode). The units themselves start fresh.

### 3.3 Proving grounds (2.4)

- **Generated maps.** A seeded generator builds battle maps from recipes (river crossing,
  forest clearing, ruined fort, mountain pass, desert oasis). After chapter 3 the world map
  offers a *Proving Ground*: a skirmish on a new map each time it opens. A test checks every
  generated map is connected and fair (deploy area, enemy area, paths between them).
- **Challenge rules** at New Game, on top of the mode:
  - *Ironman*: no suspend, no restarting a lost battle (a lost battle ends the campaign).
  - *Frugal*: no shop and no free armory: only what the army finds.

### 3.4 Hard edges (2.5)

- **Enemy skills on Hard.** Enemy classes use their skills on Hard only (Classic and Casual
  stay as they are). The simulation decides how far to go: promoted enemies and bosses
  first.
- **Bosses with a trait**, shown on their stat screen and in the forecast: *Rally* (allies
  within 3 tiles get +10 hit and avoid) and *Regenerate* (heals a fifth of its HP at the
  start of its phase). A handful of bosses get one.
- **Shops on the map.** A shop tile in some chapters: a unit standing on it can buy from
  the chapter's stock mid-battle.

### 3.5 Living maps (2.6)

- **Moving water.** Rivers and the sea shimmer (animated tiles).
- **Weather overlays.** Snow drifts down in Snowblind Pass, sand blows while a sandstorm
  rages, and a rising tide washes in rather than popping.
- **Smoke** rises from burned villages.

### 3.6 Faces (2.7)

- **Portrait expressions.** Every character and boss gets neutral, smiling, angry, worried
  and surprised faces, generated with the portraits. A dialogue line can set `face`; the key
  lines of the story are tagged.
- **Dialogue backdrops.** Chapter intros and outros play over a painted scene of the place
  (bridge, fort, pass, forest, village, palace, coast, harbour, deck, desert, keep, throne
  room, mountains, mine), generated like the tiles.

### 3.7 Everyone (2.8)

- **Colour-blind friendly options.** A setting that swaps the move, attack and danger
  overlays and the HP and faction colours for a palette that survives the common forms of
  colour blindness, with patterns on the overlays.
- **Translation-ready text.** Menu and system text moves into a strings table; the
  text-fit tests check each language. (A translation itself waits until a language is
  chosen.)

### 3.8 The Regent's Shadow (3.0)

A short campaign set a year after the ending, played with the army that survived it.

- **Start**: from a finished campaign (*Continue → The Regent's Shadow*), so the army,
  its levels, supports and items carry over, and whoever fell stays fallen.
- **Story**: Malachar's grey-robed followers did not all go quietly. The serpent cult
  stirs in the north of Varnhold, and the new kings of both kingdoms ask Aren to help.
  Eight chapters, with two new recruits, from the Wolfspine to a temple under the
  mountains.
- **Every system in use**: generated maps for side battles, enemy traits, map shops,
  weather, faces and backdrops.
- **Its own ending**, and the epilogue updates for everyone who fought in it.

### 3.9 The Regent's Shadow in detail

**How it plays.** *Continue* on a finished campaign offers *The Regent's Shadow* above Replay
and New Game+. The campaign goes on (`startSequel`): the army as it ended, a purse topped up
with the kings' gold (5,000), skirmishes closed. Its chapters are `act: 2` in their files: a
road of their own (`content.sequel`), numbered on from the last chapter (14 to 21), with
Proving Grounds after each victory as before. Winning the last one plays its own ending; the
epilogue then uses each survivor's `sequelEnding`. Replays and New Game+ work as for any
finished campaign.

**Story.** A year after Malachar fell. King Edmar of Varnhold (or, if his son lived, Caius at
his side) writes to Aren: grey-robed pilgrims are crossing the north, villages empty, and the
bells of an old temple under the mountains ring at night. Malachar learned his sleep-craft
from someone: Orvel the Pale, the Hierophant of the serpent, who means to wake the thing the
crowned serpent was first drawn from, and put both kingdoms to sleep with it.

| # | Chapter | Place | Objective | What is new there |
|---|---|---|---|---|
| 14 | The Pilgrim Road | Wolfspine's north slope | Rout | Flurries; grey pilgrims who are not pilgrims |
| 15 | Frostmere | A town on a frozen lake | Seize | Snow; a map shop; **Halla** (Ranger) joins |
| 16 | The Lantern Wood | A forest at night | Survive 8 turns | Fog; villagers to reach before the cult does |
| 17 | Greywater Ford | A river crossing | Defeat the captain | Captain Ressa *rallies* her riders |
| 18 | The Bell Tower | A walled monastery | Seize | **Corra** (Warlock) can be talked over by Aren; a map shop |
| 19 | The Serpent's Stair | A pass climbing to the temple | Escort | Snow; Abbot Fenn climbs to the gate on his own |
| 20 | The Sunken Cloister | Halls under the mountain | Defeat the keeper | Darkness (fog); Sister Mourne *regenerates* |
| 21 | The Temple Below | The serpent's temple | Defeat Orvel | Orvel *regenerates*, his wardens *rally* |

**Recruits.** *Halla*, a huntress of Frostmere who has tracked the pilgrims all winter
(Ranger: bow and sword). *Corra*, a grey-robed sorceress who joined the order to learn
healing and found sleep instead (Warlock: dark and anima magic).

**Balance.** Enemies start where chapter 13 left off (promoted around level 6) and climb to
promoted level 14 by the end; Hard adds its usual levels and enemy skills. The simulation
plays on into the sequel (`SIM_SEQUEL=1`), and `npm run balance` checks it has no dead ends.

## 4. Release roadmap

| Release | Contents |
|---|---|
| **2.1 Battle scenes** ✅ | Fighters at full resolution, an animation for every weapon, criticals, dodges, scenery. |
| **2.2 Housekeeping** ✅ | Map tools (`npm run map`); every simulated battle starts from scratch; the libraries in their own chunk (Pixi's renderers still lazy); nightly deep check. |
| **2.3 Again!** ✅ | Chapter select for finished campaigns (best ranks); New Game+. |
| **2.4 Proving grounds** ✅ | Generated maps (5 recipes, fairness-tested) and the Proving Ground; Ironman and Frugal rules. |
| **2.5 Hard edges** ✅ | Enemy skills on Hard; boss traits (Rally, Regenerate); map shops. |
| **2.6 Living maps** ✅ | Animated water; snow, sand and tide effects; smoke. |
| **2.7 Faces** ✅ | Portrait expressions; dialogue backdrops. |
| **2.8 Everyone** ✅ | Colour-blind palette; strings table. |
| **3.0 The Regent's Shadow** ✅ | The follow-up campaign: 8 chapters, 2 recruits, its own ending. |

## 5. Decisions left to the owner

- **Code signing** (Windows SmartScreen, macOS builds) costs money: out of scope here.
- **Which language** to translate into first, once text is translation-ready.

## 6. Risks

- **Balance with more modes.** New Game+, challenge rules and enemy skills multiply the
  combinations. The simulation checks Classic and Hard on both roads; New Game+ and the
  rules get spot checks in the nightly run rather than every push.
- **Generated maps can be unfair.** Every generator recipe is tested for connectivity and
  distances, and the simulation must win a sample of them.
- **Writing is the bottleneck again** for 3.0: eight chapters of story that must survive
  permadeath (fallback speakers), for an army that differs in every save.
- **Old saves.** New Game+, best ranks and the follow-up campaign are optional fields; the
  fixtures keep every released save loading.
