# Velden: The Serpent's Throne

A turn-based tactics RPG in the spirit of classic handheld strategy games, written in TypeScript.

- **The Serpent's Throne:** Aren of Velden leads a small army through thirteen chapters, by
  the coast road or over the mountains, with four side chapters along the way, to win back
  the kingdom from the usurper on the throne.
- **The Regent's Shadow:** eight more chapters with the same army a year later, and four side
  chapters of its own.
- **Before the Throne:** a six-chapter prequel set twenty years earlier, with its own army.
- **The Serpent Seal:** the same war seen from Varnhold, six chapters with Prince Caius and
  his own company.
- **The Trials:** an endless climb of generated floors for a finished army, and Today's
  Trial, the same climb for everyone on a given day.
- **Puzzles:** small battles with no luck, where the map shows what the enemy will do.

Between battles: supports, a shop and a forge, branching promotions and class skills, a
world map with skirmishes and Proving Grounds, New Game+ and an Extras menu. The rules and
the architecture are in [docs/DESIGN.md](docs/DESIGN.md); what changed in each version is in
[docs/releases/](docs/releases/).

**Play it:** https://nerggnet.github.io/tactics/ (deployed automatically on every push to `main`)

**Offline:** once the web version has loaded, it keeps itself (art and music included) for
offline play, also from a phone's home screen. New versions download in the background, and
the title screen offers *Update the game* when one is ready.

## Development

```sh
npm install
npm run dev        # start dev server at http://localhost:5173
npm run puzzles    # pick the puzzles again (content/puzzles.json), after rule or AI changes
npm test           # run engine tests
npm run typecheck
npm run build
```

## Desktop app

The same game runs as a native desktop app for **Windows** and **Linux** via
[Tauri](https://tauri.app/), with saves stored as JSON files in the app's data folder:
`%APPDATA%\io.github.nerggnet.tactics\saves\` on Windows,
`~/.local/share/io.github.nerggnet.tactics/saves/` on Linux.

**Downloads:** [the latest release](https://github.com/nerggnet/tactics/releases/latest) has
a Windows installer (`Velden_x.y.z_x64-setup.exe`) and a Linux **AppImage** that runs on any
distribution (`chmod +x Velden-x86_64.AppImage && ./Velden-x86_64.AppImage`), with GStreamer
bundled for sound; the AppImage is always at
https://github.com/nerggnet/tactics/releases/latest/download/Velden-x86_64.AppImage (up to
0.39 the game was called "Tactics" and the file `Tactics-x86_64.AppImage`). Pushing a
version tag (`git tag vX.Y.Z && git push origin vX.Y.Z`) builds both on GitHub Actions and
publishes them as a release (`scripts/publish-release.sh`).

**Updates:** the app checks the latest GitHub release when it starts and, if there's a
newer version, offers *Update to x.y.z* on the title screen (download, install, restart);
the AppImage updates itself in place. The update files are signed with the updater key: the
private half is the repository secret `TAURI_SIGNING_PRIVATE_KEY` (kept outside the repo, in
`~/.tauri/tactics-updater.key`; without it no installed app can be updated again), the
public half is in `src-tauri/tauri.conf.json`.

The builds are **not code-signed** (that needs a paid certificate). They work, but on
Windows the first launch needs one extra step: *More info → Run anyway* in the
SmartScreen dialog.

**Building it yourself** needs Node.js 24 and a Rust toolchain from
[rustup](https://rustup.rs/), plus:

- **Windows:** the [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
  ("Desktop development with C++"). WebView2 is already part of Windows 10 and 11.
- **Linux** (Debian or Ubuntu; the release is built on Ubuntu 24.04):
  ```sh
  sudo apt install build-essential curl file libwebkit2gtk-4.1-dev \
    libappindicator3-dev librsvg2-dev patchelf xdg-utils
  ```

```sh
npm install
npm run desktop         # run in a window with hot reload
TAURI_SIGNING_PRIVATE_KEY=~/.tauri/tactics-updater.key \
  npm run desktop:build # the installer or AppImage, in src-tauri/target/release/bundle/
```

Without the updater key, build without the update files (in bash; on Windows, Git Bash):
`npm run desktop:build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'`.

## Controls

These are mGBA's default keys; change them under Options → Controls.

| Key | GBA | Action |
|---|---|---|
| Arrow keys | D-pad | Move cursor / menu selection |
| X | A | Select unit, confirm destination, choose menu option, confirm attack target; on an enemy: mark its move/attack range (several at once; B clears them) |
| Z / Esc | B | Cancel / back |
| A | L | Jump to next ready unit |
| Enter | Start | Map menu (Objective, Log, Advice, Rewind in Casual, Suspend, Options, End Turn) |
| S | R | Stat screen for the unit under the cursor (↑↓ switches unit) |
| Backspace | Select | Toggle enemy threat zone (everything enemies can reach and attack) |

When choosing an attack target, the arrow keys cycle between targets and the forecast window shows HP, damage (×2 = doubles; green/red = weapon triangle), hit and crit for both sides.

A standard gamepad also works (A/B, shoulders, Start/Select, D-pad or left stick).

**Phones and tablets:** on a touch screen the browser version shows on-screen controls — a
D-pad, A/B, L/R and Start/Select. In portrait the game sits above them; in landscape they
run down both sides. Slide your thumb across the D-pad to change direction, and hold B to
fast-forward as usual.

**Tap to move** (touch or mouse): tap a tile to move the cursor there, and tap it again to
select (like A) — so tap a unit twice to pick it up, tap a destination to see the path and
tap it again to move. In target selection, tap an enemy to see the forecast and tap again
to attack. Tap a menu option to choose it, or outside the menu to cancel. Drag the map to
scroll; in dialogue, a tap advances the text.

The other screens take taps too: the title menu and save slots (tap a saved slot twice to
overwrite it), preparations (tap a unit to deploy or bench it; tap an item to send it to
the convoy or another unit), Trade/Supply on the map, and Options (tap a value to cycle
it, or a spot on a volume bar to set the level). Tapping outside a list goes back. *Options → Touch controls* switches them between Auto (shown on
touch screens), On and Off. Saves are kept in the browser; see *Backups* below.

## Backups

**Backup & Restore** on the title screen exports every save (the three slots, a suspended
chapter and the settings) as one file, `tactics-saves-<date>.json`, and imports one back,
replacing the current saves after a confirmation. Every save in the file is checked first,
so a damaged or foreign file changes nothing. On phones the export opens the share sheet
(Save to Files, AirDrop, mail …); desktop browsers download it; the desktop app writes it
to your Downloads folder. Use it to keep your progress safe or to move it to another device.

A battle in progress is also saved automatically whenever the game goes into the
background (switching apps, locking the phone, closing the tab), so a phone closing the
tab doesn't lose it: **Resume Chapter** on the title screen picks it up again.

In the browser the game asks to keep its storage after the first save (persistent
storage); the Backup screen shows whether the browser agreed. Safari may otherwise clear a
site's data after a week without a visit — adding the game to the Home Screen (it is
installable and then runs fullscreen) avoids that.

## Console

Switch on *Options → Developer console* (it is off by default), then press **`:`** (on a
keyboard) to open the developer console, a command line at the bottom of the screen. Enter runs a command, Esc closes it, ↑/↓ recall earlier commands and Tab
completes command names, and after `give` the unit and item (by id or name: `give aren
mentor` + Tab gives `master_seal`). `help` lists everything; units are named by name or id (prefixes work)
and default to the unit under the cursor.

| Command | |
|---|---|
| `units [player\|enemy\|ally]`, `stats [unit]`, `objective` | Inspect the battle: units, stats/items/growths, objective, turn and RNG |
| `heal [unit\|all\|enemies]`, `refresh [unit\|all]` | Full HP; let units act again |
| `level [unit] [n]`, `set [unit] <stat> <n>`, `give [unit] <item>` | Level up (rolling growths), set a stat (or `sleep` turns), give an item |
| `items [kind\|text]` | List the items `give` takes, with their ids: all, one kind (`items swords`, `items staves`, `items weapons`) or matching text (`items silver`) |
| `move [unit] <x> <y>`, `kill <unit\|enemies\|boss>`, `win`, `fog [on\|off]` | Teleport, remove units, win now, toggle fog of war |
| `fire [x y]`, `night [on\|off]` | Set a forest alight (under the cursor), make it night or day |
| `instantlevel [on\|off]` | Every action that gives EXP (fighting, healing, staffs) gives at least a full level, from now on in the campaign (until switched off) |
| `restart` | Back to the chapter's preparations |
| `chapter [id\|n]`, `epilogue [fallen…]`, `speed <normal\|fast\|instant>` | Jump to a chapter or the ending (not saved); animation speed |

Cheats change the battle in progress. Any command that changes it (not `units`, `stats`
or `objective`) marks the battle, and when the chapter is won the campaign is marked for
good: the save slot shows "· cheats used", and so do the chapter summary and the ending.

## Playing

A new game starts with a choice of mode: **Classic** (fallen units are lost for good),
**Casual** (fallen units leave the battle but rejoin after the chapter, with their items and
the stats they had before it; if Aren falls, the battle is still lost) or **Hard** (Classic
against tougher enemies: one level higher in chapters 1–3 and for promoted enemies, two levels
higher otherwise, and stronger named commanders; promoted enemies and bosses also fight with
their class skills, and every enemy weighs the counter more carefully before it attacks). The save slot shows "Casual" or "Hard"; the
mode can't be changed later. In Casual mode, **Rewind** in the map menu takes the battle back
to the start of one of the last five turns (while it's running: a resumed battle starts without
them). `SIM_MODE=hard npm run sim` simulates Hard mode; the CI balance
check also plays four Hard campaigns and fails if any chapter becomes a dead end.

The title screen offers **New Game** and **Continue** with three save slots, plus
**Resume Chapter** after a Suspend (map menu). The campaign is saved automatically after
each victory. In Classic and Hard, fallen units are gone for good, and their items go to the
convoy. In the browser, saves live in that browser's storage for the site.

Before each battle, the **preparations** screen lets you choose who deploys and move
items between units and the convoy.

Unit commands appear when they apply, the likeliest first: Seize, Escape or Talk (recruit
some enemies), then Attack, Staff and Wait, then Visit (villages), Shop (shops on the map),
Open (doors and chests, with keys), Rescue/Drop (carry an ally), Item (use, equip, discard;
a Mentor Crest promotes at level 10+), Trade and Supply (convoy).

**Battle scenes:** fights play on a close-up battle screen, drawn pixel for pixel: both
fighters in scenery that matches the terrain (forest, mountains, desert, sea, castle halls),
each with an animation for the weapon in hand (swords dash in and slash, lances thrust, axes
leap and chop, bows draw, javelins and hand axes are thrown, tomes cast fire, light or
darkness), a longer one for a critical hit, and dodges and flinches; the hit, damage and
crit numbers and HP bars are below; EXP and level-ups show on it too. Hold B to speed
it up, or press A or Start to skip to the end. *Options → Battle scenes* chooses **On**,
**Your attacks** (enemy attacks play on the map, which keeps enemy phases short) or **Off**
(everything on the map, as with Animation speed: Instant).

**Options → Text size: Large** enlarges dialogue, messages, tips and the help pages
(handy on phones). Enemies are told apart by more than colour: they face left and have a
dashed line under them (allies a dotted one). **Options → Colours: Colour-blind** swaps red
and green for blue, vermillion, orange, yellow and purple (the factions, the move, attack and
danger overlays, HP bars), and marks the overlays with patterns: attack range striped, the
enemies' reach dotted, staff range crossed.

New to the game? **How to Play** on the title screen explains the goal, the controls,
a turn, combat and the preparations in seven short pages, and the first chapters show tips
the first time something new comes up (selecting and moving, the forecast, the enemy phase,
and each new kind of objective).

**World map and skirmishes:** after each chapter's summary (and on *Continue*) a map of
Velden and Varnhold shows the road so far. Choose the next chapter (pulsing yellow) or a
**skirmish** (red): winning a chapter opens two at places already won (one on Hard). A
skirmish is fought on that chapter's map against a seeded pick of its ordinary enemies (no
bosses), two levels below the army (one on Hard), at most one more than you deploy; rout them
for EXP and a gold reward. Deaths count as in chapters; losing one costs nothing else (back to
the map). Skirmishes add to supports and records, but not to ranks. `SIM_SKIRMISH=1 npm run
sim` lets the simulated player fight them all.

**Two roads:** after chapter 6 the world map shows a fork. The **coast road** (chapters
7–10: raiders, Saltmere, Port Hale, the Gray Sea) sails to Varnhold; the **mountain road**
follows Veyra's steward over the Wolfspine: *Wolfspine Abbey* (thieves after the abbey's
chests), *Snowblind Pass* (snow hides everything past your units' sight), *The Deepway* (an
escape: get everyone out of a collapsing mine) and *Highgate*. Each road has its own
recruits (Runa, Eskil and Torvald on the mountain road), and both join again at chapter 11,
where the story remembers which way you came. Until the first chapter of a road is won you
can still change your mind. `SIM_ROUTE=2 npm run sim` simulates the mountain road.

**Side chapters:** some victories open an optional side chapter, green on the world map,
if something went right: *The Charcoal Road* (after chapter 4, if Wren joined) is an
**escort**: Hanne's cart walks to the road on her own, waiting wherever enemies could reach
her, and is lost if she falls. *Low Tide* (after chapter 7, if no village burned there) is
fought across **tidal flats** that flood every four turns (the objective screen says when).
*Kettlegard* (after Snowblind Pass, if Eskil joined) saves Eskil's village and brings his
sister Signe. *The Singing Dunes* (after chapter 11, if Rashid joined) defends his people's
well through **sandstorms**: every few turns the wind rises and you see only the tiles next to
your units. Skip one and it is gone; the next chapter waits either way. The Regent's Shadow
has four of its own (3.6): *The Ice Road* (after Frostmere, if Halla joined) crosses a frozen
lake whose **thin ice** breaks behind every unit that moves off it; *The Lost Lanterns*
(after the Lantern Wood, if no village burned) escorts two lost children through the night
wood; *Corra's Choice* (after the Bell Tower, if Corra joined) holds her old cell while she
burns the order's records; and *The Old Path* (after the Serpent's Stair) stops rogues from
emptying the temple's treasury. Each gives a weapon found nowhere else, and changes an
ending in the epilogue.
`SIM_SIDES=1` (or `all`) has the simulated player play them.

**Faces and places:** portraits change expression with the story (they smile, scowl, worry
and gape on the lines that call for it), and every chapter's intro and outro plays over a
painted scene of the place: the bridge, the fort, the pass, the palace, a ship's deck, the
mine, the throne room and more.

**Living maps:** you can hear the weather under the music (wind in a sandstorm, surf where a
tide comes and goes, snow in the mountains, bells in the monastery), and The Regent's
Shadow has three songs of its own. Rivers and the sea ripple, snow falls in the mountains (thickest in
Snowblind Pass), sand streams across the map while a sandstorm blows, a tide washes in from
the sea a row at a time and drains back the same way, and smoke rises from villages raiders
have burned.

**Enemies that think:** enemies who start together with different speeds march as a
squad: their riders wait for the foot soldiers instead of arriving alone (until one of them
is hurt). Some stand guard: they keep close to their commander and fight only what comes
near. A hurt enemy with a Salve drinks it (bosses from chapter 4 on carry one) unless it can
finish someone first, and a badly hurt one falls back toward its healers.

**Thieves and escapes:** enemy thieves make for chests, open them without keys and run for
their red-marked exit; defeat one before it gets away to take back what it stole. In an
escape chapter, move each unit onto a marked exit tile and choose **Escape**; it is won once
everyone is out, your lord among them.

**Gold and the shop:** a new campaign starts with 1,200 gold; every chapter won pays a reward
(shown in the summary), and some villages give gold. The preparations screen's **Shop** sells
that chapter's stock, which grows through the campaign (Salves, steel and later silver
weapons, staves, keys, Elixirs), to a unit or the convoy, and buys back anything with a price
for half of it, less for worn items (A twice to sell). The **Armory** stays free, for basic
weapons and the Heal staff, so the army is never left unarmed. Mentor Crests and tonics can't
be bought or sold. **Forge** (under Shop) spends gold to make a weapon stronger: +1 Mt,
+5 Hit or +5 Crit a step, up to five steps, each dearer than the last; the weapon shows its
steps ("Steel Lance+3"), keeps its uses, and can no longer be sold. Brenn, Saltmere and the Glass Desert also have a **shop on the map**: a unit
standing on it chooses **Shop** to buy from its stock in the middle of the battle (as often as
the purse allows; it can still act afterwards, but no longer move). Frugal shuts these too.

**Supports:** some pairs of characters grow closer when they fight side by side: a point each
time they end a player phase next to each other, and each time one of them fights with the
other alongside. With enough points, their next conversation (C, B, then A) appears under
*Supports* in the preparations screen. After a battle a pair keeps only enough points for its
next rank, so it rises at most one rank per chapter. Each rank gives +5 hit and +5 avoid
while the partner is within 3 tiles; the forecast shows a raised hit rate in pink. A unit can
reach A with one partner only, and a pair at A who both survive share a page in the ending.
There are 20 pairs, some of them only on one road.

**Proving Grounds:** from the third chapter won, every victory also opens a *Proving Ground*
(a gold star on the world map): a skirmish on a map generated for it, a river crossing, a
forest clearing, a ruined fort, a mountain pass or an oasis, against ordinary enemies from the
chapters already won. Each one is new; the generator only keeps fair maps (every deploy tile
can walk to every enemy tile).

**Living terrain (4.2):** on generated maps (Proving Grounds and the Trials) the land itself
takes part. In forests and by rivers, a hit with **Fire** sets a forest alight: each turn the
fire spreads to the forest beside it and then burns out to ash, and anyone standing in it
loses 5 HP at the start of their turn (never the last one). A river may have an **old
bridge** and a ruined fort **cracked walls**: a unit with an axe can **Break** one beside it
(for one use of the axe), to cut a way off or open one. Some maps have **day and night**: at
night the map is fogged and dark magic hits 2 harder. The objective window (Start →
Objective) says when night falls and whether fire spreads.

**Challenge rules:** New Game also offers two rules, toggled under the modes: **Ironman** (a
chapter lost is the campaign lost, and there's no Rewind; skirmishes can still be lost) and
**Frugal** (no shop and no free Armory).

**The Regent's Shadow (3.0):** once the ending has played, Continue on that slot offers *The
Regent's Shadow*, a second campaign of eight chapters set a year later, played with the army
as it ended (levels, items and supports; whoever fell stays fallen) and a purse topped up by
the kings. Grey-robed pilgrims are crossing the north of Varnhold, and the bells of a temple
under the mountains ring at night. From the Wolfspine's north slope to the frozen town of
Frostmere, the Lantern Wood, Greywater Ford, the Bell Tower and the Serpent's Stair, down to
the Temple Below: two new recruits (Halla, a Ranger, and Corra, a Warlock Aren can talk
over), bosses who rally and regenerate, map shops, snow, and its own ending, with an
epilogue that tells what became of everyone who saw it through. `SIM_SEQUEL=1 npm run sim`
simulates it after the first campaign.

**The Trials (3.5):** a finished campaign also offers **The Trials**, an endless climb: take
up to six units of the army as it ended (copies: nothing comes back, and Aren always goes)
up floor after floor of generated maps. Enemies are a level higher every floor and one more
every five floors; every fifth floor has a shop in its preparations, and every tenth a boss
with a trait (a Warden). The squad keeps its levels, items and wounds from floor to floor,
and each floor cleared pays gold into the run's own purse. After each floor the run is
saved and you're back at the menu, where *The Trials: floor N* goes on; the run ends when
Aren falls or you end it, and the best floor is kept. **Today's Trial** is the same climb for
everyone on a given day (its maps and enemies are seeded by the date), with its own best.
`npm run sim:trials` has the simulation climb ten floors.

**Before the Throne (4.0):** once any slot has finished the campaign, **Extras → Before the
Throne** starts the prequel in a save slot of its own: twenty years before Aren's war,
Captain Ansa's Northwatch holds Varnhold's northern border. Six chapters, with a new army of
eight (Ansa, Tobin, Mira, Gunnar, Sefa, Kell, Oda and Brannoc): raiders at a ford, a young
scholar named Malachar escorted to the Bell Tower, the Wolfspine pass, a fevered queen and
the halls under the mountain, and what Malachar found at the pale altar. It has its own
epilogue; modes, Ironman and Frugal work as usual, and a finished prequel offers the Trials
and Replay.

**The Serpent Seal (5.0):** once any slot has finished the campaign, **Extras → The Serpent
Seal** starts Varnhold's side of the war in a save slot of its own: Prince Caius obeys orders
sealed with his father's serpent, and begins to wonder who really writes them. Six chapters
with his company (Maelis, Doran, Hessa and Ilka; Tamsin, Oren and Vash join along the way),
each built on the living terrain: a desert well, a burning wood, the old bridges at Weir, a
harbour at night, an abbey with cracked walls, and a flight from Aren's army to Varn Keep,
where the first campaign's chapter 12 begins. Caius leads (if he falls, the battle is lost);
in the first campaign he is still an ordinary recruit. It has its own epilogue; modes,
Ironman and Frugal work as usual.

**After the ending:** Continue on a finished campaign offers **Replay a chapter**: fight any
chapter it won again with the army as it ended, for a better rank (the list keeps each
chapter's best). Nothing else from a replay is kept, so deaths there don't count, and
characters already in the army aren't on the map. **New Game+** starts the campaign again
from chapter 1 in that slot: support ranks carry over, the purse starts twice as full, and
ordinary enemies are two levels higher for each round of New Game+ (named ones a little
stronger), on top of the mode. The units themselves start fresh.

**Puzzles (4.3):** *Extras → Puzzles* has small battles with no luck: every strike lands and
nothing is critical, so the forecast is exactly what happens. Win this turn, or in two
turns, with three of the army, and nobody may fall. In a two-turn puzzle the map shows what
the enemy will do on its phase: dashed lines to where each enemy will stop, arrows to whom it
will strike (and for how much), and a cross on anyone who would fall. It follows your plan as
you pick a move or aim an attack. *Today* is a new puzzle each day; the numbered list keeps
track of the ones you have won. Every puzzle has been solved by the game before it is offered.
Start → Restart tries it again, and Start → Quit goes back to the list (so does B on the
Game Over screen; A tries again).

**Extras** (title screen): replay any support conversation seen in any campaign, listen to
the soundtrack in the sound room, and browse a gallery of the characters you have met; the
credits are there too, and Before the Throne once a campaign is finished. What you have unlocked is remembered even after a campaign is
deleted, and travels with a backup.

**Ranks and records:** every chapter ends with a rank from S to D: S for winning within the
chapter's par (a number of turns) with nobody fallen, one rank lower for each fallen unit and for
going over par (two for taking more than half as long again); the terrain window and the
objective show the turn against par ("Turn 3/8"). The summary also names who
defeated the most enemies. Each unit keeps records (chapters, fights, enemies defeated),
shown in the preparations screen's unit list and on its page of the ending, which also sums
up the campaign's turns and ranks.

**Classes and skills:** every class of your army has a skill, shown on the stat screen (R)
and named in the forecast when it takes effect; its numbers are already in the forecast.
Skills are always on and never random: flat bonuses (Keen Eye: +10 hit), bonuses in a
situation (Charge: +3 damage attacking after a 4+ tile move; Bulwark: +3 Def and Res when
attacked; Fury below half HP; Woodsman in forests), an aura (Aren's Inspire: allies within 2
tiles get +5 hit and avoid) or a rule (Steadfast: never struck twice; Shroud: never critted;
Scales: no weapon is effective against it; Mercy: staves heal more; Lockpick). Enemies have
skills only on Hard, and only promoted ones and bosses. Some bosses have a **trait**, shown on
their stat screen: *Rally* (allies within 3 tiles get +10 hit and avoid, named in the
forecast) or *Regenerate* (a fifth of its HP back at the start of its phase). Promoting with a Mentor Crest offers two classes for every class but the lord's,
each described with its weapons, Mov and skill: a Cavalier becomes a Paladin or a Great
Knight, a Thief a Rogue (who keeps Lockpick) or a Nightblade (who strikes harder but can't
open locks), and so on.

**Advice** in the map menu asks the tactician (4.1): it suggests a move for the ready unit
under the cursor (or the lord), draws its path and target on the map and says why ("Attack
Brigand: 70% to defeat it. It can't strike back."). A does it, B goes back, L asks about the
next ready unit. It's the same careful player the campaign simulation plays with, and in
fog it knows only what you can see.

**Log** in the map menu lists the last 30 things that happened in the battle (each strike
with its damage, who fell, level-ups, arrivals, villages, the tide), so a fast enemy phase
can be read back; ↑/↓ scroll it. Target selection starts on the enemy last attacked, while
it's in reach.

In dialogue, A advances and Start skips the scene. **Hold B** to fast-forward animations
and enemy turns.

**The title screen** (5.1) is a painted scene: dusk over the palace of Varnhold, a stone
serpent coiled round its tallest tower, and a lone figure with Velden's banner on a cliff,
under the name in gold. Stars twinkle, mist drifts down the valley, embers rise from the
palace windows and the serpent's eye smoulders.

**Options** (title screen or map menu): animation speed (Normal / Fast / Instant), battle
scenes, music and sound volume, touch controls, the developer console, text size, screen size
(whole pixels or fill the window), colours, and key bindings. Settings are saved with your
games.

## Art and audio

The pixel art (tiles, map sprites, portraits) is generated by `npm run art` from
[`tools/pixelart/`](tools/pixelart/), and the music and sound effects are composed and
rendered by `npm run audio` from [`tools/audio/`](tools/audio/), both into
[`assets/`](assets/). Any file can be replaced with your own — see [docs/ART.md](docs/ART.md) for
names and sizes.

URL parameters for development: `?chapter=ch2` jumps straight into a chapter (nothing is
saved); `?seed=123` makes every battle's random rolls reproducible; `?epilogue` plays the
final outro and the epilogue with every character recruited (`?epilogue=bryn,caius` has
those characters fall, to see the alternative lines).

## End-to-end tests

`npm run e2e` builds the game, serves it with `vite preview` and plays it in a real browser
with Playwright (e2e/): startup, battles and battle scenes, the phone layout with on-screen
controls and tap-to-move, the console and cheat marks, backup export/import, autosave and
offline play, the shop and supports, the world map and both roads, Extras, How to Play,
living maps, the ending and New Game+, and whole campaigns from New Game to The End. The tests read the game's state through a small hook that only exists with `?e2e`
in the URL. They run in CI before every deploy; locally, run `npx playwright install
chromium` once, or point `E2E_BROWSER` at an installed Chromium-based browser.

## Campaign simulation

`npm run sim` plays the whole campaign several times (8 by default; `SIM_RUNS=3 npm run
sim`) with the AI on both sides, carrying the army over between chapters — levels,
weapon wear, items, recruits and permanent deaths — and prints a table per chapter: how
often it was won and in how many tries, deaths, army size, the army's level against the
enemies', unarmed units and weapon uses left. It runs twice: *ironman* (deaths accepted)
and *restarting a chapter when someone dies* (up to 5 tries). The player side follows a
"careful human" policy (src/sim/campaignSim.ts): survivable attacks only, wounded units
retreat and heal, the lord stays safe and seizes when it can, defend/survive maps hold the
line, optional recruits are talked over, Mentor Crests are used and unarmed units re-armed
from the convoy. It is a heuristic player — weaker than a good human — so read it for
trends (level curve, attrition, weapon supply), not exact difficulty.

Options, as environment variables: `SIM_RUNS` (campaigns), `SIM_MODE=hard`, `SIM_ROUTE=2`
(the mountain road), `SIM_SIDES=1` (play the side chapters that open; `all`: every one),
`SIM_SKIRMISH=1` (fight every skirmish) and `SIM_SEQUEL=1` (go on into The Regent's Shadow).
`npm run sim:trials` has finished armies climb ten floors of the Trials, Classic and Hard.

`npm run balance` is a quick, deterministic version that CI runs before every deploy: every
road (the first going on into The Regent's Shadow), four Hard campaigns and Before the
Throne. It fails if a chapter is never won, no campaign reaches the ending, the army trails
the enemies by too many levels, or a unit is deployed without a usable weapon. If a
deliberate change trips it, check `npm run sim` and adjust the limits in
src/sim/balance.sim.ts. A nightly workflow runs the full simulation on both roads in
Classic and Hard, with side chapters, and a climb of the Trials.

## Editing content

Game data is JSON in `content/` (terrain, classes, items, units, chapters) and maps are
[Tiled](https://www.mapeditor.org/) files in `maps/`. Everything is validated at startup and
by `npm test`; mistakes are reported with file and path. See
[docs/DESIGN.md §6](docs/DESIGN.md#6-content) for the formats.

To add a chapter: draw a map in Tiled using `maps/terrain-tileset.json` (add `deploy` and
`spawn` objects), save it as `maps/<name>.json`, add `content/chapters/<id>.json`, and point
the previous chapter's `next` at it. A chapter's `act` says which campaign it belongs to (0:
Before the Throne, 2: The Regent's Shadow, none: the first campaign). Maps can also be
written as text: `npm run map -- plan maps/ch1.json` prints a map as an editable plan, and
`npm run map -- build plan.txt maps/ch1.json` turns a plan back into a Tiled map.

## Contributing

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 Niclas Tenggren — the code and the game's content (art, maps, story,
music). The bundled font, DejaVu Sans Mono, has its own free license:
[assets/fonts/LICENSE-DejaVu.txt](assets/fonts/LICENSE-DejaVu.txt).
