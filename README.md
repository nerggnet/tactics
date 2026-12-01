# Tactics (working title)

A Fire Emblem-style turn-based tactics game in TypeScript. See [docs/DESIGN.md](docs/DESIGN.md).

**Play it:** https://nerggnet.github.io/tactics/ (deployed automatically on every push to `main`)

## Development

```sh
npm install
npm run dev        # start dev server at http://localhost:5173
npm test           # run engine tests
npm run typecheck
npm run build
```

## Desktop app

The same game runs as a native desktop app via [Tauri](https://tauri.app/), with saves
stored as JSON files in `~/Library/Application Support/io.github.nerggnet.tactics/saves/`
(macOS). It needs a Rust toolchain:

```sh
brew install rustup && rustup default stable   # Homebrew's rustup is keg-only:
export PATH="$(brew --prefix rustup)/bin:$PATH" # add this line to your shell profile

npm run desktop         # run in a window with hot reload
npm run desktop:build   # build Tactics.app and a .dmg in src-tauri/target/release/bundle/
```

## Controls

| Key | GBA | Action |
|---|---|---|
| Arrow keys | D-pad | Move cursor / menu selection |
| Z / Enter | A | Select unit, confirm destination, choose menu option, confirm attack target; on an enemy: show its move/attack range |
| X / Esc | B | Cancel / back |
| A | L | Jump to next ready unit |
| Space | Start | Map menu (Objective, Suspend, End Turn) |
| S | R | Stat screen for the unit under the cursor (↑↓ switches unit) |
| Tab | Select | Toggle enemy threat zone (everything enemies can reach and attack) |

When choosing an attack target, the arrow keys cycle between targets and the forecast window shows HP, damage (×2 = doubles; green/red = weapon triangle), hit and crit for both sides.

A standard gamepad also works (A/B, shoulders, Start/Select, D-pad or left stick).

## Playing

The title screen offers **New Game** and **Continue** with three save slots, plus
**Resume Chapter** after a Suspend (map menu). The campaign is saved automatically after
each victory. Fallen units are gone for good. In the browser, saves live in that browser's
storage for the site.

Before each battle, the **preparations** screen lets you choose who deploys and move
items between units and the convoy.

Unit commands appear when they apply: Attack, Staff, Talk (recruit some enemies), Visit
(villages), Open (doors and chests, with keys), Rescue/Drop (carry an ally), Item (use,
equip, discard; a Master Seal promotes at level 10+), Trade, Supply (convoy), Seize, Wait.

In dialogue, A advances and Start skips the scene.

URL parameters for development: `?chapter=ch2` jumps straight into a chapter (nothing is
saved); `?seed=123` makes every battle's random rolls reproducible.

## Editing content

Game data is JSON in `content/` (terrain, classes, items, units, chapters) and maps are
[Tiled](https://www.mapeditor.org/) files in `maps/`. Everything is validated at startup and
by `npm test`; mistakes are reported with file and path. See
[docs/DESIGN.md §6](docs/DESIGN.md#6-content) for the formats.

To add a chapter: draw a map in Tiled using `maps/terrain-tileset.json` (add `deploy` and
`spawn` objects), save it as `maps/<name>.json`, add `content/chapters/<id>.json`, and point
the previous chapter's `next` at it.
