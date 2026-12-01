// Preview sheets for reviewing the generated art (written to the given folder).
import { readFileSync } from "node:fs";
import { Canvas, sheet } from "./canvas.mjs";
import { tiles } from "./tiles.mjs";

const out = process.argv[2] ?? ".";
const t = tiles();
sheet(Object.values(t), { cols: 7, scale: 6 }).save(`${out}/tiles.png`);

// A real map rendered with the tiles, to judge how they sit together.
for (const id of process.argv.slice(3)) {
  const map = JSON.parse(readFileSync(new URL(`../../maps/${id}.json`, import.meta.url)));
  const ts = JSON.parse(readFileSync(new URL(`../../maps/terrain-tileset.json`, import.meta.url)));
  const names = ts.tiles.map((x) => x.properties[0].value);
  const c = new Canvas(map.width * 16, map.height * 16);
  map.layers[0].data.forEach((gid, i) => c.draw(t[names[gid - 1]], (i % map.width) * 16, Math.floor(i / map.width) * 16));
  c.scaled(3).save(`${out}/map-${id}.png`);
}

import { unitSprites, CLASS_IDS } from "./units.mjs";
const u = unitSprites();
for (const f of ["player", "enemy"]) {
  // Each class on a grass tile, both frames side by side.
  sheet(CLASS_IDS.map((id) => {
    const c = new Canvas(32, 16);
    c.draw(t.plains, 0, 0).draw(t.plains, 16, 0).draw(u[`${id}_${f}`]);
    return c;
  }), { cols: 6, scale: 5 }).save(`${out}/units-${f}.png`);
}

import { portraits } from "./portraits.mjs";
const pt = portraits();
const ids = Object.keys(pt);
sheet(ids.slice(0, 19).map((id) => pt[id]), { cols: 7, scale: 4, bg: "#203060" }).save(`${out}/portraits-heroes.png`);
sheet(ids.slice(19).map((id) => pt[id]), { cols: 9, scale: 3, bg: "#203060" }).save(`${out}/portraits-others.png`);
