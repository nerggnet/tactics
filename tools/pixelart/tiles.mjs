// Terrain tiles, 16×16, opaque. Grass, water and sand use per-pixel noise (seamless when
// tiled); objects (trees, houses, mountains) are drawn on top as pixel grids.

import { Canvas, rng } from "./canvas.mjs";

const T = 16;

const GRASS = ["#5fae48", "#6cbc50", "#79c858", "#549e40"];
const SAND = ["#e6cc8a", "#ecd598", "#dcc07c", "#f2deaa"];
const FLOOR = { base: "#c4ab84", light: "#d2bb94", dark: "#a88e68", grout: "#8c7456" };

/** Noise fill from a weighted list of colours. */
function speckle(c, seed, colors, weights) {
  const r = rng(seed);
  const total = weights.reduce((a, b) => a + b, 0);
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      let v = r() * total;
      let i = 0;
      while (v > weights[i]) v -= weights[i++];
      c.set(x, y, colors[i]);
    }
  return c;
}

function grass(seed = 1) {
  const c = speckle(new Canvas(T, T), seed, GRASS, [10, 5, 2, 2]);
  // A few grass tufts.
  const r = rng(seed + 99);
  for (let k = 0; k < 3; k++) {
    const x = 1 + Math.floor(r() * 13);
    const y = 2 + Math.floor(r() * 12);
    c.set(x, y, "#3f8a34").set(x + 1, y - 1, "#3f8a34").set(x + 2, y, "#3f8a34");
  }
  return c;
}

function sand(seed = 5) {
  const c = speckle(new Canvas(T, T), seed, SAND, [10, 4, 3, 1]);
  const r = rng(seed + 7);
  for (let k = 0; k < 2; k++) {
    // wind ripples
    const x = Math.floor(r() * 10);
    const y = 2 + Math.floor(r() * 12);
    for (let i = 0; i < 4; i++) c.set(x + i, y + (i === 0 || i === 3 ? 0 : -1 + (i % 2)), "#c8aa6a");
  }
  return c;
}

/**
 * Water. `frame` (0–3) sways the wave crests a pixel at a time, for the animated strips
 * (<id>_anim.png); frame 0 is the still tile. Crests wrap around, so tiles stay seamless.
 */
function water(seed, base, light, dark, frame = 0) {
  const c = speckle(new Canvas(T, T), seed, [base, dark], [12, 2]);
  const shift = [0, 1, 2, 1][frame];
  const w = (x) => (((x + shift) % T) + T) % T;
  // Wave crests: short light dashes on a staggered grid; every other row sways the other way.
  for (const [i, [x, y]] of [[2, 3], [10, 6], [5, 10], [13, 13], [0, 13]].entries()) {
    const d = i % 2 === 0 ? 0 : -2 * shift;
    c.set(w(x + d), y, light).set(w(x + d + 1), y - 1, light).set(w(x + d + 2), y - 1, light).set(w(x + d + 3), y, light);
  }
  return c;
}

/** Thin ice on a lake (3.6): pale and glassy, with cracks that say it won't hold for long. */
function ice() {
  const c = speckle(new Canvas(T, T), 223, ["#cfe6f4", "#bcd9ee", "#e6f3fa", "#a8c8e2"], [8, 5, 3, 1]);
  const crack = "#6a94b8";
  for (const [x, y] of [[2, 3], [3, 4], [4, 4], [5, 5], [6, 5], [7, 6], [5, 6], [4, 7], [10, 9], [11, 10], [12, 10], [11, 11], [13, 11], [9, 12], [8, 13]]) c.set(x, y, crack);
  c.set(12, 3, "#ffffff").set(13, 3, "#ffffff").set(3, 12, "#ffffff");
  return c;
}

/** Tidal shallows: sea washing over sand, the sandbars still showing. */
function shallows(frame = 0) {
  const c = water(221, "#4a8ac8", "#c4e0f8", "#3a74b0", frame);
  for (const [x, y, w] of [[1, 1, 4], [9, 4, 5], [3, 8, 3], [11, 11, 4], [0, 14, 3], [6, 12, 2]]) {
    for (let i = 0; i < w; i++) c.set(x + i, y, "#cdb47a").set(x + i, y + 1, "#b89c62");
  }
  return c;
}

/** Animated terrain: a strip of 4 frames per tile, played in a loop on the battle map. */
export function animatedTiles() {
  const strip = (make) => {
    const out = new Canvas(T * 4, T);
    for (let f = 0; f < 4; f++) out.draw(make(f), f * T, 0);
    return out;
  };
  return {
    water_anim: strip((f) => water(201, "#3a78d0", "#9cc4f0", "#2e62b0", f)),
    sea_anim: strip((f) => water(211, "#2a5aa8", "#7aa8e0", "#204a90", f)),
    shallows_anim: strip((f) => shallows(f)),
    lake_anim: strip((f) => water(229, "#2c6aa8", "#b4d8f0", "#1e4e86", f)),
    fire_anim: strip((f) => fire(f)),
  };
}

function floor(seed = 3) {
  const c = speckle(new Canvas(T, T), seed, [FLOOR.base, FLOOR.light, FLOOR.dark], [10, 3, 2]);
  // 8×8 flagstones with grout lines on the top and left (so tiles join seamlessly).
  for (let i = 0; i < T; i++) {
    c.set(i, 0, FLOOR.grout).set(i, 8, FLOOR.grout);
    c.set(0, i, FLOOR.grout);
    c.set(i < 8 ? 8 : 4, i, FLOOR.grout);
  }
  for (let i = 1; i < 8; i++) c.set(i, 1, FLOOR.light).set(i, 9, FLOOR.light);
  return c;
}

/** Stone wall: brick courses with mortar and a light top edge. */
function wall() {
  const c = speckle(new Canvas(T, T), 11, ["#77778a", "#6c6c80", "#828296"], [8, 4, 3]);
  for (let y = 0; y < T; y += 4) {
    for (let x = 0; x < T; x++) c.set(x, y + 3, "#4a4a5c");
    const off = (y / 4) % 2 === 0 ? 0 : 4;
    for (let x = off; x < T; x += 8) for (let j = 0; j < 3; j++) c.set(x, y + j, "#4a4a5c");
    for (let x = 0; x < T; x++) if (!c.get(x, y).every((v, i) => v === [74, 74, 92, 255][i])) c.set(x, y, "#9a9aae");
  }
  return c;
}

const TREE = [
  "....aaaa....",
  "..aabbbbaa..",
  ".abbccbbbba.",
  "abbccbbbbbba",
  "abbcbbbbbbba",
  "abbbbbbbbbda",
  ".abbbbbbdda.",
  "..aadddda...",
  "....aeea....",
  ".....ee.....",
];
const TREE_PAL = { a: "#1e4a22", b: "#2f7a34", c: "#4fa048", d: "#245e28", e: "#6a4020" };

function forest() {
  const c = grass(21);
  c.grid(5, 0, TREE, TREE_PAL);
  c.grid(-2, 6, TREE, TREE_PAL);
  c.grid(7, 6, TREE, TREE_PAL);
  return c;
}

const MOUNTAIN = [
  "........kk......",
  ".......kllk.....",
  "......kllmmk....",
  ".....klllmmmk...",
  "....kllllmmmmk..",
  "...klllllmmmmmk.",
  "..kllnllllmmmmmk",
  ".klllnnllllmmmmk",
  "kllllllnnllmmmmk",
  "kkkkkkkkkkkkkkkk",
];
function mountain() {
  const c = grass(31);
  c.grid(0, 5, MOUNTAIN, { k: "#4a3828", l: "#b08a5a", m: "#8a6a44", n: "#9a7a4e" });
  c.grid(-6, 9, MOUNTAIN.slice(4), { k: "#4a3828", l: "#a07c50", m: "#7c5e3c", n: "#8a6c44" });
  return c;
}

function peak() {
  const c = grass(41);
  c.grid(0, 2, [
    "........kk......",
    ".......kwwk.....",
    "......kwwwgk....",
    ".....kwwwggmk...",
    "....kllwwgmmmk..",
    "...klllllmmmmmk.",
    "..kllllllmmmmmmk",
    ".klllllllmmmmmmk",
    "kllnllllllmmmmmk",
    "kllnnlllllmmmmmk",
    "klllnnlllllmmmmk",
    "klllllllllllmmmk",
    "kkkkkkkkkkkkkkkk",
  ], { k: "#3a3036", l: "#8a8090", m: "#625a6a", n: "#74697c", w: "#f4f4fa", g: "#c4c4d4" });
  return c;
}

function bridge() {
  const c = water(51, "#3a78d0", "#9cc4f0", "#2e62b0");
  // Deck running left–right: planks, with rails on top and bottom.
  for (let y = 2; y < 14; y++) for (let x = 0; x < T; x++) c.set(x, y, x % 4 === 3 ? "#7a4e26" : y % 5 === 0 ? "#a8743c" : "#b88448");
  for (let x = 0; x < T; x++) {
    c.set(x, 1, "#5a3818").set(x, 2, "#8a5a2a").set(x, 13, "#8a5a2a").set(x, 14, "#5a3818");
  }
  for (const x of [1, 9]) c.set(x, 0, "#5a3818").set(x, 15, "#5a3818");
  return c;
}

const FORT = [
  "kk.kk..kk.kk",
  "kwkwk..kwkwk",
  "kwwwkkkkwwwk",
  "kwwwwwwwwwwk",
  "kwdwwwwwwdwk",
  "kwwwwwwwwwwk",
  "kwwwwkkwwwwk",
  "kwwwkggkwwwk",
  "kwwwkggkwwwk",
  "kkkkkkkkkkkk",
];
function fort() {
  const c = grass(61);
  c.grid(2, 4, FORT, { k: "#3c3c4a", w: "#a4a4b4", d: "#5a5a6c", g: "#5a3a1a" });
  c.set(4, 1, "#3c3c4a").set(4, 2, "#3c3c4a").set(4, 3, "#3c3c4a").set(5, 1, "#e04040").set(6, 1, "#e04040").set(5, 2, "#e04040");
  return c;
}

const HOUSE = [
  "....kkkk....",
  "...krrrrk...",
  "..krrrrrrk..",
  ".krrrRrrrrk.",
  "krrrRRrrrrrk",
  "kkkkkkkkkkkk",
  ".kwwwwwwwwk.",
  ".kwbbwwddwk.",
  ".kwbbwwddwk.",
  ".kwwwwwddwk.",
  ".kkkkkkkkkk.",
];
function village() {
  const c = grass(71);
  c.grid(2, 3, HOUSE, { k: "#40281c", r: "#c84a34", R: "#e46a48", w: "#efe0c0", b: "#6aa0d8", d: "#7a4a24" });
  // path
  c.set(10, 14, "#b89a6a").set(10, 15, "#b89a6a").set(11, 15, "#b89a6a");
  return c;
}

// A merchant's stall: a striped awning over a counter, a coin sign by the door.
function shop() {
  const c = grass(73);
  c.grid(2, 2, [
    ".kkkkkkkkkk.",
    "kbwbwbwbwbwk",
    "kbwbwbwbwbwk",
    "kkkkkkkkkkkk",
    ".kcccccccck.",
    ".kc.ddd..ck.",
    ".kc.ddd..ck.",
    ".kttttttttk.",
    ".kTTTTTTTTk.",
    ".kccccccc.k.",
    ".kkkkkkkkkk.",
  ], { k: "#40281c", b: "#3a6ac8", w: "#efe0c0", c: "#a8784a", d: "#5a3418", t: "#c89a5a", T: "#8a5a30" });
  // goods on the counter
  c.set(5, 9, "#e04040").set(7, 9, "#f0d040").set(9, 9, "#60c060");
  // coin sign
  c.set(13, 6, "#40281c").set(13, 7, "#f0d040").set(14, 7, "#f0d040").set(13, 8, "#c8a020").set(14, 8, "#c8a020");
  c.set(10, 14, "#b89a6a").set(10, 15, "#b89a6a");
  return c;
}

function throne() {
  const c = floor(81);
  c.grid(3, 1, [
    "...kkkkkk...",
    "..kggggggk..",
    "..kgrrrrgk..",
    "..kgrrrrgk..",
    "..kgrrrrgk..",
    "kkkgrrrrgkkk",
    "kggggggggggk",
    "kgrrrrrrrrgk",
    "kggggggggggk",
    "kgk......kgk",
    "kgk......kgk",
    "kkk......kkk",
  ], { k: "#4a3010", g: "#e0b040", r: "#b02838" });
  // carpet underneath
  for (let y = 12; y < T; y++) for (let x = 5; x < 11; x++) c.set(x, y, x === 5 || x === 10 ? "#d0a040" : "#a02030");
  return c;
}

function pillar() {
  const c = floor(91);
  c.grid(3, 0, [
    "kkkkkkkkkk",
    "kwwwwwwwwk",
    ".kwlwwwdk.",
    ".kwlwwwdk.",
    ".kwlwwwdk.",
    ".kwlwwwdk.",
    ".kwlwwwdk.",
    ".kwlwwwdk.",
    ".kwlwwwdk.",
    ".kwlwwwdk.",
    ".kwlwwwdk.",
    ".kwlwwwdk.",
    "kwwwwwwwwk",
    "kkkkkkkkkk",
  ], { k: "#4a4a58", w: "#c8c8d4", l: "#ececf4", d: "#9898a8" });
  for (let x = 2; x < 14; x++) c.set(x, 14, "#8c7456");
  return c;
}

function gate() {
  const c = wall();
  c.grid(1, 1, [
    "kkkkkkkkkkkkkk",
    "kwwwwwkkwwwwwk",
    "kwbwwwkkwwwbwk",
    "kwwwwwkkwwwwwk",
    "kmmmmmkkmmmmmk",
    "kwwwwwkkwwwwwk",
    "kwwwwwkkwwwwwk",
    "kwwwwgkkgwwwwk",
    "kwwwwwkkwwwwwk",
    "kmmmmmkkmmmmmk",
    "kwwwwwkkwwwwwk",
    "kwbwwwkkwwwbwk",
    "kwwwwwkkwwwwwk",
    "kkkkkkkkkkkkkk",
  ], { k: "#3a2410", w: "#8a5a2c", b: "#c8c8d0", m: "#56565e", g: "#e0b040" });
  return c;
}

function door() {
  const c = wall();
  c.grid(2, 0, [
    "...kkkkkk...",
    ".kkwwwwwwkk.",
    "kwwwwwwwwwwk",
    "kwmmmmmmmmwk",
    "kwwwwwwwwwwk",
    "kwwwwwwwwwwk",
    "kwwwwwwwwgwk",
    "kwwwwwwwwgwk",
    "kwwwwwwwwwwk",
    "kwmmmmmmmmwk",
    "kwwwwwwwwwwk",
    "kwwwwwwwwwwk",
    "kwmmmmmmmmwk",
    "kwwwwwwwwwwk",
    "kwwwwwwwwwwk",
    "kkkkkkkkkkkk",
  ], { k: "#2a1808", w: "#7a4a22", m: "#4e4e58", g: "#e8c040" });
  return c;
}

function chest(open) {
  const c = floor(101);
  const rows = open
    ? [
        ".kkkkkkkkkk.",
        "kwwwwwwwwwwk",
        "kwbbbbbbbbwk",
        "kkkkkkkkkkkk",
        "kwwwwwwwwwwk",
        "kggggggggggk",
        "kwwwwwwwwwwk",
        "kwwwwwwwwwwk",
        "kkkkkkkkkkkk",
      ]
    : [
        "............",
        ".kkkkkkkkkk.",
        "kwwwwwwwwwwk",
        "kwwwwwwwwwwk",
        "kggggkkggggk",
        "kwwwkggkwwwk",
        "kwwwwkkwwwwk",
        "kwwwwwwwwwwk",
        "kkkkkkkkkkkk",
      ];
  c.grid(2, 4, rows, { k: "#3a2410", w: "#a8642c", g: "#e8c040", b: "#1a1010" });
  return c;
}

function ruins() {
  const c = speckle(new Canvas(T, T), 111, ["#8a8466", "#7a7458", "#6a6450", "#9a9474"], [6, 4, 2, 2]);
  c.grid(1, 3, [
    "....kk........",
    "...kwwk.......",
    "...kwwk...kk..",
    "..kwwwk..kwwk.",
    "..kwddk..kwwk.",
    "kkkwwwkkkkwdk.",
    "kwwwwdwwwwwwk.",
    "kddkkkkkkkkk..",
  ], { k: "#3a3430", w: "#a8a29a", d: "#7a746c" });
  // soot
  for (const [x, y] of [[3, 13], [4, 13], [9, 12], [12, 14], [6, 14]]) c.set(x, y, "#3a3430");
  return c;
}

function ballista() {
  const c = floor(121);
  c.grid(1, 2, [
    "......kk......",
    ".....kmmk.....",
    "k...kwwwwk...k",
    "kk.kwwmmwwk.kk",
    ".kkwwkkkkwwkk.",
    "..kwk.ss.kwk..",
    "kkkkkkkkkkkkkk",
    "kwwwwwwwwwwwwk",
    "kkkkkkwwkkkkkk",
    ".....kwwk.....",
    "....kwwwwk....",
    "....kkkkkk....",
  ], { k: "#3a2410", w: "#9a6430", m: "#b8b8c4", s: "#e8e0c0" });
  return c;
}

function oasis() {
  const c = sand(131);
  c.ellipse(8, 10, 6.4, 4, "#2e6ab8").ellipse(8, 10, 5.4, 3, "#3a84d8");
  c.set(5, 9, "#a8d4f8").set(6, 9, "#a8d4f8").set(9, 11, "#a8d4f8").set(10, 11, "#a8d4f8");
  // palm tree
  c.grid(0, 0, [
    ".gg.gg..",
    "gGGgGGg.",
    "g.gGg.g.",
    "..gbg...",
    "...b....",
    "...b....",
    "...b....",
  ], { g: "#2a7a30", G: "#4aac44", b: "#7a5228" });
  c.grid(10, 10, [".gg.gg", "gGGgGGg", "..gbg.", "...b..", "...b.."], { g: "#2a7a30", G: "#4aac44", b: "#7a5228" });
  return c;
}

// Living terrain (4.2) --------------------------------------------------------

/** Charred ground: grey ash with a few black stumps and embers going cold. */
function ash(seed = 241) {
  const c = speckle(new Canvas(T, T), seed, ["#6e6a64", "#7c7870", "#5a5650", "#8a857c"], [8, 5, 3, 2]);
  for (const [x, y] of [[4, 4], [11, 9], [3, 12]]) c.set(x, y, "#2a2624").set(x + 1, y, "#2a2624").set(x, y - 1, "#2a2624").set(x, y - 2, "#3a3430");
  c.set(12, 3, "#c0582a").set(7, 13, "#a0482a");
  return c;
}

/** A burning forest: charred trunks in flames that flicker (frame 0–3). */
function fire(frame = 0) {
  const c = ash(243);
  const r = rng(250 + frame);
  // A tongue of flame: red outside, orange within, a yellow heart low down.
  const flame = (x0, base, h, wide = 3) => {
    for (let y = 0; y <= h; y++) {
      const w = Math.round(wide * (1 - y / (h + 1)) ** 0.8);
      for (let dx = -w; dx <= w; dx++) {
        const edge = Math.abs(dx) === w;
        const core = Math.abs(dx) <= w - 2 && y < h * 0.6;
        c.set(x0 + dx, base - y, core ? "#ffe07a" : edge ? "#d8401a" : "#ff8a24");
      }
    }
  };
  // Glowing ground and charred trunks, then flames whose heights change from frame to frame.
  for (let x = 0; x < T; x++) if (x % 3 !== 1) c.set(x, 15, "#8a3a1e");
  for (const [x, y] of [[4, 15], [11, 15], [8, 9]]) for (let k = 0; k < 4; k++) c.set(x, y - k, "#2a1e18");
  const sway = [0, 1, 0, -1][frame];
  flame(4 + sway, 14, 8 + Math.floor(r() * 3), 3);
  flame(11 - sway, 14, 7 + Math.floor(r() * 3), 3);
  flame(8, 7, 5 + Math.floor(r() * 2), 2);
  flame(1, 6, 3 + Math.floor(r() * 2), 1);
  flame(14, 5, 3 + Math.floor(r() * 2), 1);
  // Sparks.
  for (let k = 0; k < 3; k++) c.set(Math.floor(r() * T), Math.floor(r() * 6), "#ffd060");
  return c;
}

/** An old bridge: grey, rotten planks with gaps where the river shows through. */
function oldBridge() {
  const c = water(53, "#3a78d0", "#9cc4f0", "#2e62b0");
  for (let y = 3; y < 13; y++) for (let x = 0; x < T; x++) {
    if ((x === 6 || x === 7) && y > 5 && y < 11) continue; // a missing plank
    c.set(x, y, x % 4 === 3 ? "#5a4a3a" : y % 5 === 0 ? "#8a7a62" : "#9a8a6e");
  }
  for (let x = 0; x < T; x++) {
    if (x === 12) continue; // a broken rail
    c.set(x, 2, "#6a5a44").set(x, 13, "#6a5a44");
  }
  for (const [x, y] of [[2, 5], [3, 6], [13, 9], [12, 10], [10, 4]]) c.set(x, y, "#4a3c2e");
  return c;
}

/** A cracked wall: stone that has given way once already. */
function crackedWall() {
  const c = wall();
  const crack = "#24242e";
  for (const [x, y] of [[8, 0], [8, 1], [7, 2], [7, 3], [8, 4], [9, 5], [9, 6], [8, 7], [7, 8], [6, 9], [7, 10], [8, 11], [8, 12], [9, 13], [10, 14], [10, 15], [6, 10], [5, 11], [9, 6], [10, 7]]) c.set(x, y, crack);
  for (const [x, y] of [[5, 14], [6, 15], [11, 13], [12, 15], [4, 15]]) c.set(x, y, "#5a5a6c");
  return c;
}

export function tiles() {
  return {
    plains: grass(1),
    forest: forest(),
    mountain: mountain(),
    peak: peak(),
    water: water(201, "#3a78d0", "#9cc4f0", "#2e62b0"),
    bridge: bridge(),
    wall: wall(),
    fort: fort(),
    village: village(),
    throne: throne(),
    floor: floor(3),
    pillar: pillar(),
    gate: gate(),
    door: door(),
    chest: chest(false),
    chest_empty: chest(true),
    sea: water(211, "#2a5aa8", "#7aa8e0", "#204a90"),
    ruins: ruins(),
    ballista: ballista(),
    sand: sand(5),
    oasis: oasis(),
    shallows: shallows(),
    shop: shop(),
    ice: ice(),
    lake: water(229, "#2c6aa8", "#b4d8f0", "#1e4e86"),
    fire: fire(0),
    ash: ash(),
    old_bridge: oldBridge(),
    cracked_wall: crackedWall(),
  };
}
