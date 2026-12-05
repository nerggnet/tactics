# Velden 4.0 Roadmap: "Fewer Clicks, More Road"

*Status: shipped. Written after 3.0.2 and carried out as releases 3.1 to 4.0 (2026-12-05);
each is a working release that deploys from `main`. Where a step changed on the way, its
section says so.*

## 1. Where 3.0 stands

3.0 gave the game a reason to play on: replays and New Game+, Proving Grounds on generated
maps, Ironman and Frugal, enemy skills and boss traits on Hard, living maps, faces and
backdrops, a colour-blind mode, and The Regent's Shadow, eight chapters after the ending.

What is still thin:

- **Too many button presses.** The commonest moves take care: Wait sat at the bottom of the
  action menu until 3.0.2, target selection always starts on the first enemy, and only one
  enemy's range can be shown at a time.
- **Enemies fight one at a time.** They never use Salves, fast riders arrive alone ahead of
  their foot soldiers, and they attack into counters that kill them. Hard has skills now,
  but not better judgement.
- **The Regent's Shadow borrows its music.** Its eight chapters reuse the first campaign's
  songs, and weather is silent.
- **Little to do after the Shadow.** Once it ends, Proving Grounds are one battle at a time,
  with nothing to climb.
- **Gold piles up.** The Shadow starts with 5,000 gold on top of what was left, and there is
  little worth buying for a promoted army.

## 2. Pillars (unchanged)

Readable tactics: every number visible and the forecast always true; 240×160 pixel art;
short turns; no online features; old saves keep working (`saveFixtures.test.ts`).

## 3. Features

### 3.1 Quicker hands (3.1)

- *(The player phase already ends by itself once every unit has acted, and the weapon
  menu already opens on the weapon last used: attacking equips it.)*
- **Targets remember.** Target selection starts on the enemy last attacked, if it's still
  in reach.
- **Several enemy ranges at once.** A on an enemy toggles its range on and keeps it shown,
  so two or three threats can be compared (together, in the move and attack colours; while
  moving a unit, as the danger zone); B clears them. Select still shows them all.
- **Turn and par** shown in the objective window and as a small counter on the HUD, so an
  S rank can be planned.
- **A battle log** (*Map menu → Log*): the last 30 things that happened (attacks with
  their rolls, level-ups, reinforcements, villages), so a fast enemy phase can be read back.

### 3.2 Smarter enemies (3.2)

Tested with the simulation on every push, like any balance change.

- **Salves.** Enemies who carry one drink it when badly hurt and out of reach of help,
  instead of only falling back.
- **Squads.** Enemies placed together in a chapter move together: riders wait for the foot
  soldiers of their group until the group is within reach of the player (a new `group` id
  on enemies; ungrouped enemies act as now).
- **No suicide charges** (Hard): an enemy that would almost surely die to the counter and
  not kill picks another target or holds, unless it is a boss or has nothing else to do.
- **A `guard` behaviour** for bodyguards: stay within two tiles of a named unit (usually the
  boss) and attack only what comes near.

### 3.3 Sounds of the north (3.3)

- **Three new songs** for The Regent's Shadow: a snowbound map theme for the north, the
  temple under the mountains, and Orvel's battle. Rendered with the existing audio tools
  and added to the sound room.
- **Weather you can hear**: wind in a sandstorm, a hiss under the snow, the tide washing in,
  bells in the Bell Tower. Each is a quiet loop under the music, following the sound volume.

### 3.4 The Forge (3.4)

A use for gold once the army is promoted.

- **Forging** in the preparations screen (Shop → Forge): pay to give a weapon +1 Mt, +5 Hit
  or +5 Crit, up to five steps. A forged weapon can't be sold and keeps its uses. Prices grow
  per step; dearer weapons cost more. *(Shipped with "+n" after the name, such as "Iron
  Sword+2", instead of a name typed in: no text entry was needed.)*
- Saves store forged weapons as an optional `forge` field on the item; the forecast and
  stat screen show the forged numbers. Frugal shuts the forge too.

### 3.5 The Trials (3.5)

An endless climb for a finished campaign (first or Shadow).

- **Continue → The Trials**: pick up to six units from the army as it ended (copies: nothing
  comes back) and fight floor after floor of generated maps. Enemies grow a level every
  floor; every fifth floor has a shop in its preparations, and every tenth has a boss with
  a trait.
- Units lost in the Trials are lost for the run only. The run ends when Aren (always in the
  squad) falls or the player ends it. The best floor is kept per slot. *(Shipped in the
  slot's menu rather than in Extras, whose record is kept apart from the slots.)*
- **Today's Trial**: the same generated maps and enemies for everyone on a given day, seeded
  from the date (offline: nothing is sent anywhere). The squad is the player's own.
- The simulation climbs ten floors on Classic and Hard in the nightly check.

### 3.6 Paths in the Shadow (3.6)

Side chapters for The Regent's Shadow, opened like the first campaign's, if something went
right:

| After | Side chapter | Opens if | What is new |
|---|---|---|---|
| 15 Frostmere | The Ice Road | Halla joined | Thin ice: a tile breaks into water once a unit moves off it |
| 16 The Lantern Wood | The Lost Lanterns | no village burned | Escort two children out at once |
| 18 The Bell Tower | Corra's Choice | Corra joined | Defend her old cell while she burns the order's records |
| 19 The Serpent's Stair | The Old Path | always | A thief chapter: rogues empty the temple's treasury |

Each gives a unique weapon (Frost Bow, Vigil Lance, Pale Codex, Temple Edge) and changes an
ending in the epilogue. *(Shipped without new support conversations: writing four new pairs
was more than this step needed. The Old Path opens always: Abbot Fenn surviving was already
required to win the chapter before it.)*

### 3.7 4.0: Before the Throne

A short prequel of six chapters, set twenty years before the first campaign, with its own
army. *(The owner chose the prequel for 4.0, with a new cast: the young Halvard, Ysolde and
Torvald of the first sketch don't fit the game's text, where they are ordinary members of
Aren's army.)*

- **The Northwatch**, Varnhold's northern border company under Captain Ansa (a lord), with
  Tobin, Mira, Gunnar and Sefa, and Kell, Oda and Brannoc who join on the way.
- **The story**: raiders at a ford; escorting a young scholar, Malachar, to the Bell Tower;
  the Wolfspine pass; halls under the mountain, where Malachar finds a cure for the
  queen's fever; the pale altar, where Orvel gives him the crowned serpent; and the palace,
  held against the grey pilgrims while the king makes Malachar his counsellor.
- **Started from Extras** once a campaign has been finished, in a save slot of its own; its
  own epilogue. *(Not done: its events showing up as new lines in a later New Game.)*

## 4. Release roadmap

| Release | Contents |
|---|---|
| **3.1 Quicker hands** ✅ | Targets remember; several enemy ranges; turn and par on the HUD; battle log. |
| **3.2 Smarter enemies** ✅ | Salves; squads; no suicide charges on Hard; guard behaviour. |
| **3.3 Sounds of the north** ✅ | Three songs for the Shadow; weather ambience. |
| **3.4 The Forge** ✅ | Forged weapons in the preparations screen. |
| **3.5 The Trials** ✅ | Endless generated floors for a finished army; Today's Trial. |
| **3.6 Paths in the Shadow** ✅ | Four conditional side chapters for The Regent's Shadow. |
| **4.0 Before the Throne** ✅ | A six-chapter prequel with its own army. |

## 5. Decisions left to the owner

- ~~**The 4.0 headline.**~~ Decided: the prequel, with a new cast. A chapter editor and a
  translation remain ideas for later.
- **Code signing** (Windows SmartScreen, macOS builds) costs money: still out of scope.

## 6. Risks

- **Smarter enemies shift balance.** Squads and Salves make every chapter a little harder;
  the simulation decides how far each goes, and Classic may get only Salves.
- **The Trials can run forever.** Floors must stay quick to generate and fair; the
  generator's fairness tests cover the new boss floors, and the simulation checks ten.
- **Writing is the bottleneck** for 3.6 and 4.0, as before: side chapters must survive
  permadeath (fallback speakers).
- **Old saves.** Forged weapons, Trials records and the prequel are optional fields; the
  fixtures keep every released save loading.
