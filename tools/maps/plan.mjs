// Map plans: a battle map written as text, turned into a Tiled map (maps/<name>.json) and back.
//
//   node tools/maps/plan.mjs build plans/<name>.txt [maps/<name>.json]   plan → Tiled map
//   node tools/maps/plan.mjs plan maps/<name>.json                       Tiled map → plan (stdout)
//   node tools/pixelart/preview.mjs <dir> <name>                         render a map to look at
//
// A plan has the terrain as rows of characters, then one object per line:
//
//   // Wolfspine Abbey
//   AA^^f.##########.f^^..
//   A^^ff.#C_I__I_C#..^...
//   ...
//   ---
//   deploy1 deploy 2 13
//   abbey   zone   7 1 8 5        (name, type, x, y, and for a rectangle its width and height)
//
// Every row must be as long as the first; the legend is LEGEND below, matching the tileset
// (maps/terrain-tileset.json). Maps stay plain Tiled files, so they can still be edited in Tiled.

import { readFileSync, writeFileSync } from "node:fs";

/** Plan character → terrain id. */
export const LEGEND = {
  ".": "plains", f: "forest", "^": "mountain", A: "peak", "~": "water", "=": "bridge", "#": "wall", F: "fort",
  v: "village", T: "throne", _: "floor", I: "pillar", G: "gate", D: "door", C: "chest", c: "chest_empty",
  s: "sea", r: "ruins", B: "ballista", d: "sand", o: "oasis", w: "shallows", "$": "shop",
  i: "ice", L: "lake", "*": "fire", ",": "ash", b: "old_bridge", "%": "cracked_wall",
};

const TILESET = JSON.parse(readFileSync(new URL("../../maps/terrain-tileset.json", import.meta.url), "utf8"));
/** Terrain id → tile gid (firstgid 1). */
const GID = Object.fromEntries(TILESET.tiles.map((t) => [t.properties.find((p) => p.name === "terrain").value, t.id + 1]));
const CHAR = Object.fromEntries(Object.entries(LEGEND).map(([ch, id]) => [id, ch]));

/** Parses a plan: { rows, objects: [{ name, type, x, y, w, h }] }. */
export function parsePlan(text) {
  const lines = text.split("\n").map((l) => l.replace(/\s+$/, ""));
  const sep = lines.indexOf("---");
  if (sep < 0) throw new Error("A plan needs a '---' line between the rows and the objects");
  // Comments start with "//" ("#" is a wall).
  const rows = lines.slice(0, sep).filter((l) => l && !l.startsWith("//"));
  const objects = lines
    .slice(sep + 1)
    .filter((l) => l.trim() && !l.trim().startsWith("//"))
    .map((l) => {
      const [name, type, x, y, w = "1", h = "1"] = l.trim().split(/\s+/);
      return { name, type, x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
    });
  return { rows, objects };
}

/** Builds a Tiled map from a plan, checking it as it goes. */
export function buildMap({ rows, objects }) {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  if (!width) throw new Error("The plan has no rows");
  const data = rows.flatMap((row, y) => {
    if (row.length !== width) throw new Error(`Row ${y} is ${row.length} wide, not ${width}`);
    return [...row].map((ch, x) => {
      const id = LEGEND[ch];
      if (!id || !GID[id]) throw new Error(`Unknown terrain '${ch}' at ${x},${y}`);
      return GID[id];
    });
  });
  const names = new Set();
  const objs = objects.map((o, i) => {
    if (names.has(o.name)) throw new Error(`Object '${o.name}' appears twice`);
    names.add(o.name);
    if (!(o.x >= 0 && o.y >= 0 && o.x + o.w <= width && o.y + o.h <= height)) throw new Error(`Object '${o.name}' is off the map`);
    return { id: i + 1, name: o.name, type: o.type, x: o.x * 16, y: o.y * 16, width: o.w * 16, height: o.h * 16, rotation: 0, visible: true };
  });
  return {
    type: "map", version: "1.10", tiledversion: "1.11.2", orientation: "orthogonal", renderorder: "right-down", infinite: false,
    width, height, tilewidth: 16, tileheight: 16, compressionlevel: -1, nextlayerid: 3, nextobjectid: objs.length + 1,
    tilesets: [{ firstgid: 1, source: "terrain-tileset.json" }],
    layers: [
      { id: 1, name: "terrain", type: "tilelayer", width, height, x: 0, y: 0, opacity: 1, visible: true, data },
      { id: 2, name: "objects", type: "objectgroup", draworder: "topdown", x: 0, y: 0, opacity: 1, visible: true, objects: objs },
    ],
  };
}

/** The plan of an existing Tiled map. */
export function planOf(map) {
  const terrainLayer = map.layers.find((l) => l.type === "tilelayer");
  const byGid = Object.fromEntries(Object.entries(GID).map(([id, gid]) => [gid, CHAR[id]]));
  const rows = [];
  for (let y = 0; y < map.height; y++) rows.push(terrainLayer.data.slice(y * map.width, (y + 1) * map.width).map((g) => byGid[g & 0x1fffffff] ?? "?").join(""));
  const objects = map.layers
    .filter((l) => l.type === "objectgroup")
    .flatMap((l) => l.objects)
    .map((o) => ({ name: o.name, type: o.type ?? o.class ?? "", x: Math.floor(o.x / 16), y: Math.floor((o.gid ? o.y - 16 : o.y) / 16), w: Math.max(1, Math.round((o.width ?? 16) / 16)), h: Math.max(1, Math.round((o.height ?? 16) / 16)) }));
  return { rows, objects };
}

export function planText({ rows, objects }) {
  const w = Math.max(...objects.map((o) => o.name.length), 4);
  return [...rows, "---", ...objects.map((o) => `${o.name.padEnd(w)} ${o.type.padEnd(7)} ${o.x} ${o.y}${o.w !== 1 || o.h !== 1 ? ` ${o.w} ${o.h}` : ""}`)].join("\n") + "\n";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, input, output] = process.argv.slice(2);
  if (cmd === "build" && input) {
    const map = buildMap(parsePlan(readFileSync(input, "utf8")));
    const out = output ?? input.replace(/^.*\//, "maps/").replace(/\.txt$/, ".json");
    writeFileSync(out, `${JSON.stringify(map, null, 2)}\n`);
    console.log(`Wrote ${out} (${map.width}×${map.height}, ${map.layers[1].objects.length} objects)`);
  } else if (cmd === "plan" && input) {
    process.stdout.write(planText(planOf(JSON.parse(readFileSync(input, "utf8")))));
  } else {
    console.log("usage: node tools/maps/plan.mjs build <plan.txt> [out.json] | plan <map.json>");
    process.exit(1);
  }
}
