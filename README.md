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
(macOS).

**Downloads:** pushing a version tag (`git tag v0.7.0 && git push origin v0.7.0`) builds
a universal macOS app (Apple Silicon and Intel), Windows and Linux versions on GitHub Actions and attaches
them to a **draft** release under *Releases* — publish it there to share it.

The builds are **not code-signed** (that needs a paid Apple Developer account, and a
certificate for Windows). They work, but the first launch needs one extra step:
macOS — right-click the app → *Open* (or *System Settings → Privacy & Security → Open
Anyway*); Windows — *More info → Run anyway* in the SmartScreen dialog.

Building it yourself needs a Rust toolchain:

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

In dialogue, A advances and Start skips the scene. **Hold B** to fast-forward animations
and enemy turns.

**Options** (title screen or map menu): animation speed (Normal / Fast / Instant), music
and sound volume, and key bindings. Settings are saved with your games.

## Art and audio

The game uses placeholder graphics and synthesized chiptune sound. To use your own, drop
PNGs (tiles, map sprites, portraits) and sound/music files into [`assets/`](assets/) —
see [docs/ART.md](docs/ART.md) for names and sizes.

URL parameters for development: `?chapter=ch2` jumps straight into a chapter (nothing is
saved); `?seed=123` makes every battle's random rolls reproducible; `?epilogue` plays the
final outro and the epilogue with every character recruited (`?epilogue=bryn,caius` has
those characters fall, to see the alternative lines).

## Editing content

Game data is JSON in `content/` (terrain, classes, items, units, chapters) and maps are
[Tiled](https://www.mapeditor.org/) files in `maps/`. Everything is validated at startup and
by `npm test`; mistakes are reported with file and path. See
[docs/DESIGN.md §6](docs/DESIGN.md#6-content) for the formats.

To add a chapter: draw a map in Tiled using `maps/terrain-tileset.json` (add `deploy` and
`spawn` objects), save it as `maps/<name>.json`, add `content/chapters/<id>.json`, and point
the previous chapter's `next` at it.
