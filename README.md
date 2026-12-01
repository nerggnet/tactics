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
| Z / Enter | A | Select unit, confirm destination, choose menu option, confirm attack target; on an enemy: show its move/attack range |
| X / Esc | B | Cancel / back |
| A | L | Jump to next ready unit |
| Space | Start | Map menu (End Turn) |
| Tab | Select | Toggle enemy threat zone (everything enemies can reach and attack) |

When choosing an attack target, the arrow keys cycle between targets and the forecast window shows HP, damage (×2 = doubles; green/red = weapon triangle), hit and crit for both sides.

A standard gamepad also works (A/B, shoulders, Start/Select, D-pad or left stick).

Add `?seed=123` to the URL to make a battle's random rolls reproducible.
