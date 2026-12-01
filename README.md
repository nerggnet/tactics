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

## Controls

| Key | GBA | Action |
|---|---|---|
| Arrow keys | D-pad | Move cursor / menu selection |
| Z / Enter | A | Select unit, confirm destination, choose menu option; on an enemy: show its range |
| X / Esc | B | Cancel / back |
| A | L | Jump to next ready unit |
| Space | Start | Map menu (End Turn) |
| Tab | Select | Toggle enemy threat zone |

A standard gamepad also works (A/B, shoulders, Start/Select, D-pad or left stick).
