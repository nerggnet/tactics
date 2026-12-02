# Contributing to Velden: The Serpent's Throne

Thanks for your interest! Bug reports, ideas and pull requests are all welcome.

## Reporting a bug

Open an issue with:

- what you did, what you expected and what happened;
- where you played: the web version (which browser and device) or the desktop app (Windows or
  Linux, and the version shown on the title screen);
- if the game showed "Something went wrong", the message and the line under it;
- for a battle that went oddly, the URL parameter `?seed=123` makes every random roll
  reproducible, which makes a bug much easier to chase.

Ideas and balance feedback are welcome as issues too.

## Setting up

You need Node.js 24 and npm.

```sh
npm install
npm run dev          # the game at http://localhost:5173
```

The desktop app (optional) also needs a Rust toolchain (`rustup`); see the README.

## Before you open a pull request

Run the same checks as CI:

```sh
npm run typecheck    # TypeScript, including the e2e tests
npm test             # engine, content and presentation tests (Vitest)
npm run balance      # simulated campaigns: no chapter may become unwinnable
npm run e2e          # the built game in a real browser (Playwright)
```

For `npm run e2e`, run `npx playwright install chromium` once. The same checks run on every pull
request.

Keep a pull request to one change, and describe what it changes for the player.

## How the code is organised

The full picture is in [docs/DESIGN.md](docs/DESIGN.md). The rules that matter most:

- **The engine is pure.** `src/engine/` has no Pixi and no DOM. The game state is plain data,
  and it changes only through `apply(data, state, action) → { state, events }`. Every random
  roll comes from the seeded RNG in the state. Engine changes come with tests in
  `src/engine/*.test.ts`.
- **The presentation renders the state and plays the events** (`src/presentation/`): scenes,
  menus and animations. It turns input into actions and never changes the game state itself.
- **Content is data.** Classes, items, units and chapters are JSON in `content/`, and maps
  are [Tiled](https://www.mapeditor.org/) files in `maps/`. Both are validated by the Zod
  schemas in `src/content/schema.ts`. See the README's "Editing content".
- **Art is generated.** `npm run art` rebuilds `assets/` from `tools/pixelart/`. Change the
  generator rather than editing the PNGs (see [docs/ART.md](docs/ART.md)).
- **Saves must keep loading.** If you change what a save holds, bump `SAVE_VERSION` in
  `src/platform/saveFormat.ts` and add a migration. New fields should be optional where
  possible. Saves from released versions are kept as test fixtures
  (`src/platform/fixtures/`), and `npm test` fails if any of them stops loading.

## Style

- TypeScript in strict mode. Prefer small modules with a comment at the top saying what
  they're for.
- Comments explain *why*. Text the player sees is short, plain English.
- Commit messages: a short imperative subject ("Casual mode: fallen units return with their
  items"), then a body that explains the change.

## License

By contributing, you agree that your contributions are licensed under the project's
[MIT License](LICENSE).
