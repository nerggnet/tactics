// Generates the game's pixel art into assets/ (run with `npm run art`).
//   assets/tiles/<terrainId>.png            terrain tiles
//   assets/tiles/<terrainId>_anim.png       4-frame strips for terrain that moves (water)
//   assets/units/<classId>_<faction>.png    2-frame idle strips per class and faction
//   assets/battle/<classId>.png             battle-screen frames (player colours, facing right)
//   assets/battle/fighters.json             their size, feet and animations, and the faction ramps
//   assets/portraits/<name>.png             portraits by unit id or speaker name
//   assets/portraits/<name>.faces.png       their expressions, a strip (see FACES in portraits.mjs)
//   assets/backdrops/<id>.png               dialogue backdrops, 240×100 (see backdrops.mjs)
//   assets/title/<name>.png                 the title screen: background, logo, subtitle (title.mjs)
import { animatedTiles, tiles } from "./tiles.mjs";
import { unitSprites } from "./units.mjs";
import { FACTION_RAMP, fighterSheet } from "./fighters.mjs";
import { portraitFaces, portraits } from "./portraits.mjs";
import { backdrops } from "./backdrops.mjs";
import { titleArt } from "./title.mjs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../assets/", import.meta.url).pathname;
let n = 0;
for (const [id, c] of Object.entries(tiles())) (c.save(`${root}tiles/${id}.png`), n++);
for (const [id, c] of Object.entries(animatedTiles())) (c.save(`${root}tiles/${id}.png`), n++);
for (const [id, c] of Object.entries(unitSprites())) (c.save(`${root}units/${id}.png`), n++);
const classes = JSON.parse(readFileSync(new URL("../../content/classes.json", import.meta.url)));
const fighters = { factions: FACTION_RAMP, classes: {} };
for (const c of classes) {
  const { sheet, meta } = fighterSheet(c.id, c.weaponTypes);
  sheet.save(`${root}battle/${c.id}.png`);
  fighters.classes[c.id] = meta;
  n++;
}
writeFileSync(`${root}battle/fighters.json`, `${JSON.stringify(fighters)}\n`);
for (const [id, c] of Object.entries(portraits())) (c.save(`${root}portraits/${id}.png`), n++);
for (const [id, c] of Object.entries(portraitFaces())) (c.save(`${root}portraits/${id}.png`), n++);
for (const [id, c] of Object.entries(backdrops())) (c.save(`${root}backdrops/${id}.png`), n++);
mkdirSync(`${root}title`, { recursive: true });
for (const [id, c] of Object.entries(titleArt())) (c.save(`${root}title/${id}.png`), n++);
// The Tiled tileset image: one tile per terrain, in the tileset's order.
import { Canvas } from "./canvas.mjs";
const tileset = JSON.parse(readFileSync(new URL("../../maps/terrain-tileset.json", import.meta.url)));
const t = tiles();
const strip = new Canvas(16 * tileset.tiles.length, 16);
tileset.tiles.forEach((tile, i) => strip.draw(t[tile.properties[0].value], i * 16, 0));
strip.save(new URL("../../maps/terrain.png", import.meta.url).pathname);
n++;
console.log(`Wrote ${n} images to ${root}`);
