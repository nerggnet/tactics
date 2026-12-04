# Velden 2.0 Roadmap: "The Road Between Battles"

*Status: done. Written after 1.0.0 as a proposal and shipped as releases 1.1 to 2.0 (2026-12-04).
The table in §3 records what each release ended up containing; §6 sums up what changed from the plan.*

## 1. Where 1.0 stands

1.0 does the battles well: honest forecasts, threat zones, permadeath, three modes, a balance
simulation in CI, and it runs on desktop and phones. What's thin is everything **between**
battles. Today the player only does this between fights: dialogue, then preparations, then
the next map. Some things players of the genre expect are missing:

- **No relationships between units.** There are 19 named characters, but they never form
  bonds. With permadeath, that's where the emotional weight comes from.
- **No choices that last.** There's no gold or shops, every chapter has a fixed convoy,
  there are no skills, promotions have no branches, and the route is one line.
- **No way to replay a chapter or grind.** You can't redo a map for practice or levels,
  and there's no post-game.
- **A short campaign.** 13 chapters, where GBA games usually have 20 to 30.

**What 2.0 adds:** the player decides who grows close, what to buy, which class each unit
becomes, and which road to take. All of it runs on the existing engine, and none of it
breaks the "readable tactics" pillar ([DESIGN.md §1](DESIGN.md#1-vision)).

## 2. Features, best value first

### 2.1 Bonds (supports)

The biggest gain.

- Pairs earn points by fighting next to each other or ending turns adjacent. Points are
  computed from engine events, so they stay deterministic.
- Points unlock C, B and A conversations, watched in camp (§2.2).
- Bonded units within 3 tiles get small bonuses (hit, avoid, crit). The forecast shows
  them, so nothing is hidden.
- The epilogue gets paired endings for A-rank pairs.
- Reuses the dialogue scene and its `if`/`unless` lines. Plan on about 20 pairs, roughly
  60 short scenes.

### 2.2 Camp and armory

- Gold from villages, chests and some enemy drops; a shop in camp; shop or armory tiles on
  some maps.
- Cut back the free chapter convoys so the money matters.
- The camp screen becomes the hub between chapters: Supports, Shop, Preparations, Records.

### 2.3 Branching promotion and class skills

- Each tier-1 class chooses between two promoted classes: about 13 new classes. The art is
  generated from `tools/pixelart`, so the cost is design work, not drawing.
- Each class gets one passive skill that's always on (for example "+15 avoid in forests"
  or "can't be doubled"). No skills that trigger on a random roll: they would break
  pillar 2, and the forecast has to keep telling the truth.
- The promotion ceremony gets a choice screen.

### 2.4 The divided road

- Split the campaign after chapter 6. The existing chapters 7 to 10 become one route, and
  a new 4-chapter route (for example overland, through mountains) joins back at
  chapter 11.
- 3 or 4 side chapters that unlock on conditions, such as recruiting someone or protecting
  every village.
- The objectives and AI that DESIGN.md lists as "later": escape points, escorting an NPC,
  thieves going for chests, and changing terrain like tides or sandstorms. Each new route
  has 1 or 2 recruits.
- About 8 new maps and roughly 21 to 25 chapters in total.

### 2.5 World map and skirmishes

- A map of Velden that shows your route.
- Optional skirmishes: replayable fights on cleared maps, with enemy sets picked from a
  seed. They're for levels and gold. Hard mode limits them.

### 2.6 Reasons to replay

- Per-unit records (battles, wins, kills) and a rank for each chapter, both shown in the
  epilogue.
- An extras menu with a support viewer, a sound room and a gallery.
- A turn rewind for Casual only. Because `apply` is deterministic, this is cheap: keep a
  snapshot at the start of each player phase.

## 3. Release roadmap

Every step is a working release that deploys from `main`.

| Release | Contents | Engineering notes |
|---|---|---|
| **1.1 Foundations** | Unit records and chapter ranks (in the summary, preparations and the ending). Casual turn rewind. | Optional save fields, not a version bump: old saves must load unchanged (`saveFixtures.test.ts`). Flags, gold and support points arrive with the releases that use them. New fixtures folder. |
| **1.2 Bonds** | Support points and bonuses, conversations under *Supports* in preparations, the first 8 pairs, paired endings. | Support bonuses live inside `combat.ts` so the forecast stays exact. The sim player watches every ready conversation; it doesn't seek out partners, so its pairs rarely pass C (bonds only make the game easier, so balance is unaffected). The camp screen comes with 1.3's shop. |
| **1.3 Armory** | Gold (starting purse, chapter rewards, villages), prices, the shop in preparations, selling, smaller chapter convoys; Salves leave the free Armory. | Sim player buys healing and weapons it can swing at full speed; 16-campaign runs match 1.2. Map shops (shop tiles inside battles) moved to a later release: they need a new tile, art and a battle shop menu. |
| **1.4 Paths** | Branching promotions (two classes for every class but the lord's), 9 new classes with art, a skill for every class of the army. | Skills are data (`content/skills.json`) applied in `forecast`. Enemies have none: with enemy skills the chapters became far harder. The sim spreads its promotion choices over the army. |
| **1.5 World map** | World map scene, skirmishes (two per victory, one on Hard), shown after each chapter and on Continue. | Skirmishes are seeded and fixed when they open. A test fights one on every chapter's map; the sim can fight them all (`SIM_SKIRMISH=1`), which tuned them down to one extra enemy, two levels below the army. |
| **1.6 The fork** | Route choice after chapter 6 on the world map; the mountain road (4 chapters: Wolfspine Abbey, Snowblind Pass, The Deepway, Highgate) rejoining at chapter 11; escape chapters; thieves that steal from chests; 3 recruits (Runa, Eskil, Torvald); a highland music track. | No flags were needed: chapters list `branches`, and the world map offers every road from the last chapter won, so the save holds no route. Lines take `after` for each road's story. The loader checks that both roads number their chapters alike; the sim and balance run every route. A 1.5 save past chapter 6 can still choose. |
| **1.7 Side roads** | Three side chapters that open on conditions: *The Charcoal Road* (if Wren joined; an escort), *Low Tide* (if no village burned in chapter 7; tidal flats), *Kettlegard* (if Eskil joined; recruits Signe). Escort objective, tides, the Shallows tile. | Side chapters hang off the road (`side.after`) and lead back onto it, numbered "4x"; the world map offers them. Chapter results now record burned villages (`razed`, optional). The escorted unit's AI waits rather than step into enemy reach. The sim can play every side chapter (`SIM_SIDES=all`) and the balance check requires each to be winnable. |
| **1.8 The long way** | Sandstorms; a fourth side chapter (*The Singing Dunes*, if Rashid joined: defend a well through them); music for the coast road and the desert; a Hard pass over both roads. | The Hard pass found two simulation bugs rather than content problems: escaped units counted as deaths, and the sim's path cache leaked distances between battles, so results depended on what had been simulated before. With both fixed the roads are close (16 Classic campaigns restarting on deaths: 15 finish on the coast road, 14 on the mountain road; on Hard 9 and 11), and the mountain road's Deepway and Highgate went back to their first strength, which the buggy numbers had made look too hard. |
| **1.9 Writing pass** | 12 more support pairs (20 in all, 60 conversations), several for the new roads' characters; an Extras menu on the title screen (supports seen, sound room, gallery, credits); a Hard pass. | The dialogue-fit test covers all new text, and a new test keeps How to Play's pages on screen (one had overflowed since 1.7; it is now two pages). Extras unlock from a record kept apart from the slots (`extras` in the store, in backups too) plus the slots in use. On Hard, Varn Keep was the wall for coast-road campaigns: a chapter can now ask for fewer extra levels (`hardLevels`), and Varn Keep takes 1. Easing Port Hale the same way gave mixed results (better ironman, worse with restarts), so it was left alone. |
| **2.0** | Polish, an e2e pass over the whole campaign, release notes, fixtures. | `e2e/campaign.spec.ts` plays both roads from New Game to The End (the coast road with Low Tide). The notes cover everything since 1.0, the last published release. DESIGN.md, README and ART.md were kept up to date release by release. |

## 4. Risks

- **Balance with more choices:** once players can shop, grind and choose promotions, the
  "careful player" simulation (`src/sim/campaignSim.ts`) has to make those choices too.
  Otherwise the CI balance check no longer tells us anything. Budget sim work into every
  release above.
- **Writing is the bottleneck,** not code: about 60 support scenes and 8 or more chapters
  of story. Lines must stay short and fit the text box, and dialogue has to survive
  permadeath (fallback speakers).
- **Old saves:** every system has to start sensibly from a 1.0 save, which the fixtures and
  `saveFixtures.test.ts` enforce. The existing chapters becoming one of the two routes is
  what makes that work.
- **Hold the aesthetic:** stay at 240×160, keep turns snappy, keep every number visible.
  No online features.

## 5. If 2.0 must be smaller

Ship 1.1 to 1.4 (records, bonds, armory, branching promotion). That gives most of the
extra fun at about a third of the cost. The new route is the expensive part, mostly in
writing and map design.

## 6. How it went

- **Shipped as planned:** records and ranks, Casual rewind, supports (20 pairs, 60 scenes),
  gold and the shop, branching promotions with class skills, the world map and skirmishes,
  the fork with a 4-chapter road, four side chapters, the new objectives and rules (escape,
  escort, thieves, tides, sandstorms), three new music tracks, and the Extras menu. With the
  side chapters the campaign has 21 chapters, up to 16 of them in one playthrough.
- **Changed on the way:** no route flags were needed: chapters fork with `branches` and the
  world map offers the roads, so saves hold no route. Enemies have no skills, as the
  chapters got much harder with them. Map shops and a separate camp screen were dropped;
  the preparations screen holds supports and the shop.
- **What the simulation taught:** the balance check paid for itself, and twice it was the
  simulation that was wrong, not the game: escaped units counted as deaths, and a cache
  that leaked distances between battles. Numbers from a single run were often noise;
  16-campaign runs on a fixed simulation were what decisions rested on.
