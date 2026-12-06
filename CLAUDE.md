# CLAUDE.md

**Velden: The Serpent's Throne** (short: Velden; "Tactics" until 0.39) is an original
turn-based tactics RPG in the style of GBA-era tactics games. It is built
with TypeScript, PixiJS 8 and Vite, and ships on the web (GitHub Pages, also on phones) and
as a Tauri v2 desktop app for Windows and Linux. Read [docs/DESIGN.md](docs/DESIGN.md) for
the rules and architecture, the [README](README.md) for features and commands, and
[CONTRIBUTING.md](CONTRIBUTING.md) for conventions.

## Commands

```sh
npm run dev            # dev server, http://localhost:5173
npm run typecheck      # tsc for src and e2e
npm test               # Vitest: engine, content, presentation logic
npm run balance        # simulated campaigns: every road, the Shadow, Hard, the prequel, the Seal (CI fails on dead ends)
npm run sim            # full-campaign simulation report (SIM_MODE=hard for Hard)
npm run sim:trials     # the simulation climbs ten floors of the Trials (Classic and Hard)
npm run fixtures       # write this version's saves to src/platform/fixtures/ (releases)
npm run puzzles        # pick the puzzles again (content/puzzles.json) if puzzles.test.ts fails
npm run e2e            # Playwright against the production build (about 1.5 min)
npx playwright test e2e/fight.spec.ts   # a single e2e file
npm run art            # regenerate assets/ from tools/pixelart
npm run audio          # render all music and sound effects into assets/ (needs lame)
npm run map -- plan maps/ch1.json         # a map as an editable text plan
npm run map -- build plan.txt maps/ch1.json   # a plan back into a Tiled map
node tools/audio/render.mjs <names>     # render only these sounds
```

Rust/Tauri: put the toolchain on PATH first:
`PATH="$HOME/.rustup/toolchains/stable-aarch64-apple-darwin/bin:$PATH"`.

## Architecture rules

- `src/engine/` is pure: no Pixi, no DOM. `apply(data, state, action) → { state, events }`
  is the only way state changes. It is deterministic: randomness comes from `state.rng`.
- `src/presentation/` renders state and plays events as animations (`Anim` lists). It never
  changes the game state except through `apply`. The battle scene is `battleScene.ts`, with
  helpers in `presentation/battle/`: modes, HUD, unit actions, item menus, enemy turn,
  playback and the battle screen.
- `src/content/` holds the Zod schemas and loaders for `content/*.json` and `maps/*.json`
  (Tiled), plus battle setup and the campaign (`campaign.ts`: Classic, Casual and Hard; the
  first campaign, The Regent's Shadow, the prequel and The Serpent Seal), skirmishes and generated maps
  (`skirmish.ts`, `mapgen.ts`), the Forge (`forge.ts`), the Trials (`trials.ts`) and puzzles
  (`puzzles.ts`; the ones on offer are `content/puzzles.json`, picked by `npm run puzzles`).
- Chapters belong to a campaign by `act`: none for the first, `2` for The Regent's Shadow,
  `0` for Before the Throne, `3` for The Serpent Seal. A final chapter has `gold: 0`, and par
  must fit the turn limit.
- `src/platform/` holds saves (versioned and validated), updates and storage. When the
  shape of a save changes, bump `SAVE_VERSION` and add a migration, or add optional fields.
  Settings (`presentation/settings.ts`) give newer fields defaults. Saves written by
  released versions live in `src/platform/fixtures/<version>/`, and
  `saveFixtures.test.ts` checks they still load and play. Never edit those files. When a
  release changes the save format, add that version's saves as a new folder: after the
  version bump, `npm run fixtures` writes them (`src/sim/fixtures.sim.ts`).

## Testing notes

- Engine changes get unit tests next to the module. Balance-affecting changes (stats,
  enemies, chapters, Hard mode) must still pass `npm run balance`.
- The e2e tests drive the game with mGBA's default keys: X = A, Z = B, Enter = Start,
  arrows. They read state through the `?e2e` hook (`window.__tactics.info()`, built from
  `debugInfo()` in `game.ts` and `battleScene.ts`). `?e2e` also allows long frames, so CI
  doesn't run in slow motion.
- Option rows are found by their index in `optionsScene.ts` `MAIN_ROWS`. If you reorder
  them, update the e2e tests that press ArrowDown to reach a row.
- Before calling a change done, run `npm run typecheck`, `npm test` and the relevant e2e
  specs, and run `npm run balance` for gameplay changes.

## Releases

When asked to "bump the version, tag and publish a release":

1. Write `docs/releases/vX.Y.Z.md`: player-facing notes, in the style of earlier ones.
2. Bump the version in `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`
   and the `tactics` entry in `src-tauri/Cargo.lock`, then run `npm install --package-lock-only`.
   If saves hold anything new since the last fixtures, run `npm run fixtures` too, and add
   the new folder to the list in `src/platform/saveFixtures.test.ts`.
3. Commit "Release X.Y.Z" and push it. Wait for its CI run on `main` to pass (a later push
   cancels it, so push nothing in between), then tag `vX.Y.Z` and push the tag. Only tag versions that are published.
4. `release.yml` builds Windows (setup .exe) and Linux (AppImage). Then
   `scripts/publish-release.sh` renames the AppImage to `Velden-x86_64.AppImage`, checks
   the files and `latest.json`, and publishes. Watch the run; `release-retry.yml`
   re-runs failed jobs.

macOS builds are paused, because they need paid signing. Updater artifacts are signed with
the `TAURI_SIGNING_PRIVATE_KEY` secret. The private key lives outside the repo
(`~/.tauri/`). Never commit it.

## Conventions

- The name players see is "Velden: The Serpent's Throne". Internal ids stay `tactics`:
  the app id `io.github.nerggnet.tactics` (it names the save folder), the IndexedDB store,
  the backup format, the repository and the web address. Don't rename them.

- Commit messages: a short imperative subject, and a body explaining why.
- Keep README, docs/DESIGN.md and docs/ART.md in step with features players can see.
- In-game text is short, plain English. Characters, places, art and music are original:
  don't borrow names or assets from existing games.
- Pushing to `main` deploys the web version: CI runs unit tests, balance, build and e2e first.
