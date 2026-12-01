# Art and audio guide

The game ships with procedural placeholder graphics and synthesized sound. Every piece can
be replaced by dropping a file into [`assets/`](../assets/) — no code changes, no
registration. Anything you haven't made yet keeps its placeholder, so art can arrive one
file at a time. Restart `npm run dev` after adding the first file to a new folder.

## General

- **Pixel art at 1×.** The screen is 240×160 and scaled up by whole numbers with
  nearest-neighbour filtering; draw at the sizes below, never pre-scaled.
- **PNG with transparency** for sprites and portraits.
- File names are **lower case** and match the ids in `content/*.json`.

## Terrain tiles — `assets/tiles/<terrainId>.png`

16×16, opaque. Terrain ids:

`plains`, `forest`, `mountain`, `peak`, `water`, `bridge`, `wall`, `fort`, `village`,
`throne`, `floor`, `pillar`, `gate`, `door`, `chest`, `chest_empty`, `sea`, `ruins`,
`ballista`, `sand`, `oasis`

(the list in `content/terrain.json` is authoritative). `chest` / `chest_empty` and `door`
/ `floor` are swapped when opened, so draw them as matching pairs.

**Tiled:** maps are edited with the tileset `maps/terrain.png` (one 16×16 tile per terrain,
in the order of `maps/terrain-tileset.json`). That image is only used by the editor; you can
paste your final tiles into it so maps look right in Tiled too.

## Map sprites — `assets/units/<classId>.png`

- One **16×16 frame**, or a **horizontal strip of 16×16 frames** for an idle animation
  (e.g. 32×16 = 2 frames, 64×16 = 4 frames; each frame shows for 0.4 s).
- Keep the bottom ~3 rows free-ish: the HP bar and a faction-coloured base line are drawn
  there, and a small badge appears top-right while carrying a rescued unit.
- Units that have acted are tinted grey automatically.
- **Per faction:** `<classId>_player.png`, `<classId>_enemy.png`, `<classId>_ally.png`
  take precedence over `<classId>.png` — the GBA way is the same sprite with a blue or red
  palette.

Class ids — base: `lord`, `cavalier`, `pegasus`, `archer`, `fighter`, `brigand`,
`soldier`, `knight`, `mage`, `cleric`, `mercenary`, `thief`, `shaman`, `pirate`, `monk`,
`nomad`; promoted: `great_lord`, `paladin`, `falcon_knight`, `sniper`, `warrior`, `hero`,
`bishop`, `general`, `sage`, `rogue`, `druid`, `corsair`, `nomad_trooper`.

## Portraits — `assets/portraits/<unitId>.png`

- Any size; scaled to fit the frame (dialogue frame 50×58, stat screen 32×32). **48×56**
  works well for both.
- Matched by unit id (`aren`, `bryn`, `ilse`, `tove`, `sela`, `dagny`, `rook`) or by the
  speaker's display name in dialogue, lower-cased (so `portraits/varg.png` works for the
  boss "Varg", and e.g. `portraits/villager.png` for a "Villager" line).

## Sound effects — `assets/sfx/<name>.{ogg,mp3,wav}`

| Name | When |
|---|---|
| `cursor` | cursor / menu movement |
| `select` | confirm |
| `cancel` | back |
| `hit`, `crit`, `miss` | a strike lands, crits, misses |
| `death` | a unit falls |
| `heal` | staff or vulnerary healing |
| `levelup` | level up, promotion |
| `phase` | phase banner |
| `item` | item received, unit recruited |
| `victory`, `defeat` | end of a battle |

Keep effects short (under a second) and normalized; the Options volume applies on top.

## Music — `assets/music/<track>.{ogg,mp3,wav}`

| Track | Where |
|---|---|
| `title` | title, menus, dialogue, preparations |
| `player` | player phase |
| `enemy` | enemy phase |

Tracks loop; make the end flow into the start. OGG (or MP3 for widest support) at a
moderate bitrate keeps the download small. The synthesized defaults live in
`src/presentation/songs.ts` if you prefer to write music as note lists.

## Tools

[Aseprite](https://www.aseprite.org/) exports sprite strips directly (File → Export Sprite
Sheet → horizontal strip); [Tiled](https://www.mapeditor.org/) for maps;
[Audacity](https://www.audacityteam.org/) or [jsfxr](https://sfxr.me/) for sounds.
