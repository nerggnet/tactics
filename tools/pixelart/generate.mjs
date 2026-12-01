// Generates the game's pixel art into assets/ (run with `npm run art`).
//   assets/tiles/<terrainId>.png            terrain tiles
//   assets/units/<classId>_<faction>.png    2-frame idle strips per class and faction
//   assets/battle/<classId>_<faction>.png   battle-screen poses (ready, wind-up, strike)
//   assets/portraits/<name>.png             portraits by unit id or speaker name
import { tiles } from "./tiles.mjs";
import { battleSprites, unitSprites } from "./units.mjs";
import { portraits } from "./portraits.mjs";

const root = new URL("../../assets/", import.meta.url).pathname;
let n = 0;
for (const [id, c] of Object.entries(tiles())) (c.save(`${root}tiles/${id}.png`), n++);
for (const [id, c] of Object.entries(unitSprites())) (c.save(`${root}units/${id}.png`), n++);
for (const [id, c] of Object.entries(battleSprites())) (c.save(`${root}battle/${id}.png`), n++);
for (const [id, c] of Object.entries(portraits())) (c.save(`${root}portraits/${id}.png`), n++);
// The Tiled tileset image: one tile per terrain, in the tileset's order.
import { readFileSync } from "node:fs";
import { Canvas } from "./canvas.mjs";
const tileset = JSON.parse(readFileSync(new URL("../../maps/terrain-tileset.json", import.meta.url)));
const t = tiles();
const strip = new Canvas(16 * tileset.tiles.length, 16);
tileset.tiles.forEach((tile, i) => strip.draw(t[tile.properties[0].value], i * 16, 0));
strip.save(new URL("../../maps/terrain.png", import.meta.url).pathname);
n++;
console.log(`Wrote ${n} images to ${root}`);
