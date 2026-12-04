// Dialogue backdrops (2.7): a painted scene of the place, 240×100, behind a chapter's intro and
// outro (assets/backdrops/<id>.png). Each scene is built from a few shared layers: a banded
// sky, ridges of hills or mountains, trees, water, walls and towers, or an interior.

import { Canvas, rng } from "./canvas.mjs";

export const BW = 240;
export const BH = 100;

function poly(c, pts, color) {
  const ys = pts.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x++) c.set(x, y, color);
  }
}

// --- palettes -------------------------------------------------------------------------------

/** Sky bands from the top down, by time of day. */
const SKIES = {
  day: ["#5a8ee0", "#6a9ce6", "#7cacec", "#90bcf0", "#a8ccf2", "#c4dcf4"],
  dusk: ["#2a2a5a", "#4a3a6a", "#7a4a6a", "#b0606a", "#e08a62", "#f4b46a"],
  night: ["#080c22", "#0c1230", "#10183a", "#162044", "#1c284e", "#243058"],
  hot: ["#6aa0e0", "#86b4e8", "#a4c6ec", "#c4d6e4", "#e2dcc6", "#f0dcb0"],
  grey: ["#7a8494", "#868e9c", "#929aa6", "#9ea4ae", "#aab0b8", "#b8bcc4"],
};

function sky(c, kind, bottom = BH) {
  const bands = SKIES[kind];
  const h = bottom / bands.length;
  bands.forEach((col, i) => {
    const y0 = Math.round(i * h);
    c.rect(0, y0, BW, Math.round((i + 1) * h) - y0, col);
    // A dithered seam into the next band.
    if (i + 1 < bands.length) for (let x = 0; x < BW; x += 2) c.set(x + ((i % 2) ^ 0), Math.round((i + 1) * h) - 1, bands[i + 1]);
  });
}

function stars(c, seed, n, maxY) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) c.set(Math.floor(r() * BW), Math.floor(r() * maxY), r() < 0.2 ? "#f4f0c8" : "#8890b8");
}

function clouds(c, seed, n, maxY, color = "#f4f6fa", shade = "#d8e0ec") {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = r() * BW;
    const y = 6 + r() * (maxY - 6);
    const w = 14 + r() * 22;
    c.ellipse(x, y, w / 2, 3, shade);
    c.ellipse(x - w / 5, y - 2, w / 4, 3, color).ellipse(x + w / 6, y - 3, w / 5, 3.5, color);
  }
}

/** A ridge line across the picture: heights from summed waves, filled to the bottom. */
function ridge(c, seed, base, amp, color, { sharp = false, snow = null, light = null } = {}) {
  const r = rng(seed);
  const waves = Array.from({ length: 4 }, (_, i) => ({ f: (0.01 + r() * 0.03) * (i + 1), p: r() * 7, a: amp / (i + 1.4) }));
  const height = (x) => {
    let h = 0;
    for (const w of waves) h += sharp ? Math.abs(Math.sin(x * w.f + w.p)) * w.a * 1.3 : Math.sin(x * w.f + w.p) * w.a;
    return base - h;
  };
  const tops = [];
  for (let x = 0; x < BW; x++) {
    const top = Math.round(height(x));
    tops.push(top);
    for (let y = Math.max(0, top); y < BH; y++) c.set(x, y, color);
    if (light && x > 0 && tops[x - 1] > top) c.set(x, top, light);
  }
  // Snow caps the peaks only, thicker toward the summit.
  if (snow) for (let x = 0; x < BW; x++) {
    const above = base - amp * 0.85 - tops[x];
    if (above > 0) for (let y = tops[x]; y < tops[x] + Math.min(8, 2 + above / 2) + ((x * 7) % 2); y++) c.set(x, y, snow);
  }
  return tops;
}

/** A mountain range: straight-sided peaks between valleys, snow-capped above the snow line. */
function peaks(c, seed, base, amp, color, { shade, snow } = {}) {
  const r = rng(seed);
  const pts = [[-10, base - amp * 0.3]];
  for (let x = -10; x < BW + 40; ) {
    x += 16 + Math.floor(r() * 22);
    pts.push([x, base - amp * (0.55 + r() * 0.45)]);
    x += 12 + Math.floor(r() * 18);
    pts.push([x, base - amp * (0.1 + r() * 0.3)]);
  }
  const snowLine = base - amp * 0.6;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    for (let x = Math.max(0, Math.ceil(x1)); x <= Math.min(BW - 1, Math.floor(x2)); x++) {
      const top = Math.round(y1 + ((x - x1) / (x2 - x1)) * (y2 - y1));
      // Light from the right: slopes facing left are in shade.
      const left = y2 < y1;
      for (let y = Math.max(0, top); y < BH; y++) c.set(x, y, left && shade ? shade : color);
      if (snow && top < snowLine) {
        const depth = Math.round((snowLine - top) * 0.7) + ((x * 5) % 3);
        for (let y = top; y < top + depth; y++) c.set(x, y, left ? "#c8d4e4" : snow);
      }
    }
  }
}

function pine(c, x, y, h, color, dark) {
  for (let i = 0; i < h; i++) {
    const w = Math.floor((i * 0.45) + 1);
    c.rect(x - w, y - h + i, w * 2 + 1, 1, i % 3 === 2 ? dark : color);
  }
  c.rect(x, y, 1, 2, "#3a2818");
}

function roundTree(c, x, y, r, color, dark) {
  c.rect(x, y - 2, 2, 4, "#4a3020");
  c.ellipse(x + 1, y - r - 1, r, r, dark);
  c.ellipse(x, y - r - 2, r - 1, r - 1, color);
}

function water(c, y0, y1, base, light, seed) {
  c.rect(0, y0, BW, y1 - y0, base);
  const r = rng(seed);
  for (let i = 0; i < (y1 - y0) * 6; i++) {
    const y = y0 + Math.floor(r() * (y1 - y0));
    const x = Math.floor(r() * BW);
    c.rect(x, y, 2 + Math.floor(r() * 5), 1, light);
  }
}

function crenellated(c, x, y, w, h, stone, dark, light) {
  c.rect(x, y, w, h, stone);
  for (let i = x; i < x + w; i += 4) c.rect(i, y - 3, 2, 3, stone);
  for (let j = y + 3; j < y + h; j += 4) for (let i = x + ((j / 4) % 2 ? 0 : 3); i < x + w; i += 6) c.rect(i, j, 4, 1, dark);
  c.rect(x, y, w, 1, light);
}

function tower(c, x, y, w, h, stone, dark, light, roof) {
  crenellated(c, x, y, w, h, stone, dark, light);
  c.rect(x + Math.floor(w / 2) - 1, y + 5, 2, 4, "#1a1420");
  if (roof) poly(c, [[x - 1, y - 2], [x + w, y - 2], [x + w / 2, y - 2 - w]], roof);
}

function house(c, x, y, w, wall, roof, roofDark) {
  c.rect(x, y, w, 8, wall);
  poly(c, [[x - 2, y], [x + w + 1, y], [x + w / 2, y - 7]], roof);
  for (let i = 0; i < w + 2; i += 3) c.set(x - 1 + i, y - 1, roofDark);
  c.rect(x + Math.floor(w / 2) - 1, y + 3, 3, 5, "#4a3020");
  c.rect(x + 1, y + 2, 2, 2, "#f0d890");
}

function bricks(c, x0, y0, w, h, base, mortar, light, seed) {
  c.rect(x0, y0, w, h, base);
  const r = rng(seed);
  for (let y = y0; y < y0 + h; y += 5) {
    c.rect(x0, y, w, 1, mortar);
    for (let x = x0 + ((y / 5) % 2 ? 0 : 5); x < x0 + w; x += 10) c.rect(x, y, 1, 5, mortar);
    for (let i = 0; i < w / 6; i++) c.set(x0 + Math.floor(r() * w), y + 1 + Math.floor(r() * 3), light);
  }
}

function banner(c, x, y, h, color, dark, emblem) {
  c.rect(x - 1, y - 1, 10, 1, "#c8a040");
  c.rect(x, y, 8, h, color);
  c.rect(x, y, 1, h, dark);
  poly(c, [[x, y + h], [x + 8, y + h], [x + 4, y + h + 4]], color);
  if (emblem) c.rect(x + 3, y + 4, 2, 4, emblem).rect(x + 2, y + 5, 4, 2, emblem);
}

// --- scenes ---------------------------------------------------------------------------------

function bridge() {
  const c = new Canvas(BW, BH);
  sky(c, "day", 70);
  clouds(c, 11, 5, 30);
  ridge(c, 12, 52, 8, "#7a9ac0");
  ridge(c, 13, 62, 6, "#5a8a5a", { light: "#7aa86a" });
  water(c, 72, 100, "#3a70c0", "#8ab8ec", 14);
  // Grass banks.
  poly(c, [[0, 64], [70, 66], [58, 100], [0, 100]], "#4a8a3a");
  poly(c, [[170, 66], [240, 64], [240, 100], [182, 100]], "#4a8a3a");
  // Stone arches.
  c.rect(48, 68, 144, 6, "#a8a094").rect(48, 68, 144, 1, "#d0c8b8").rect(48, 73, 144, 1, "#6a6458");
  for (const x of [60, 100, 140, 176]) {
    c.rect(x, 74, 8, 26, "#8a8478");
    c.rect(x, 74, 2, 26, "#6a6458");
  }
  for (let x = 48; x < 192; x += 5) c.rect(x, 65, 2, 3, "#a8a094");
  for (const [x, y] of [[14, 70], [30, 74], [206, 70], [224, 76]]) roundTree(c, x, y, 6, "#3a8a3a", "#2a6a2a");
  return c;
}

function fort() {
  const c = new Canvas(BW, BH);
  sky(c, "dusk", 78);
  ridge(c, 21, 60, 10, "#4a3a5a");
  ridge(c, 22, 74, 5, "#3a4a3a");
  // The fort on its rise.
  crenellated(c, 70, 44, 100, 34, "#7a7280", "#5a5464", "#9a92a0");
  tower(c, 58, 30, 18, 48, "#7a7280", "#5a5464", "#9a92a0", "#6a2a2a");
  tower(c, 164, 30, 18, 48, "#7a7280", "#5a5464", "#9a92a0", "#6a2a2a");
  c.rect(110, 58, 20, 20, "#2a1c18").rect(110, 58, 20, 2, "#4a3428");
  c.rect(66, 20, 1, 10, "#3a3030").rect(67, 20, 7, 4, "#b03030");
  c.rect(0, 78, BW, 22, "#3a5a32");
  for (let x = 0; x < BW; x += 3) c.set(x, 78, "#4a6a3a");
  return c;
}

function pass() {
  const c = new Canvas(BW, BH);
  sky(c, "day", 60);
  clouds(c, 31, 3, 22);
  peaks(c, 32, 50, 34, "#8a9ab8", { shade: "#7a88a6", snow: "#eef2f8" });
  c.rect(0, 58, BW, 42, "#6a8a4a");
  for (let x = 0; x < BW; x += 3) c.set(x, 58, "#7a9a5a");
  // Cliffs closing in on both sides.
  poly(c, [[0, 10], [40, 20], [70, 60], [84, 100], [0, 100]], "#6a6058");
  poly(c, [[240, 6], [196, 24], [168, 62], [156, 100], [240, 100]], "#6a6058");
  poly(c, [[0, 30], [30, 34], [56, 70], [60, 100], [0, 100]], "#5a5048");
  poly(c, [[240, 28], [210, 40], [186, 74], [180, 100], [240, 100]], "#5a5048");
  // The road through.
  poly(c, [[110, 62], [130, 62], [150, 100], [92, 100]], "#a89060");
  for (const [x, y] of [[20, 52], [36, 62], [204, 56], [222, 66]]) pine(c, x, y, 14, "#2a5a3a", "#1e4a2e");
  return c;
}

function forest() {
  const c = new Canvas(BW, BH);
  sky(c, "dusk", 50);
  const r = rng(41);
  c.rect(0, 60, BW, 40, "#163020");
  for (const [row, color, dark, h] of [[56, "#2a4a4a", "#203c3c", 26], [74, "#2a5a3a", "#1e4a2e", 32], [96, "#1e3e28", "#163020", 40]]) {
    for (let x = -6; x < BW + 6; x += 9 + Math.floor(r() * 6)) pine(c, x, row + Math.floor(r() * 4), h - Math.floor(r() * 8), color, dark);
  }
  // The road between the trees.
  poly(c, [[112, 70], [124, 70], [150, 100], [90, 100]], "#6a5038");
  for (let i = 0; i < 30; i++) c.set(Math.floor(r() * BW), 40 + Math.floor(r() * 60), "#c8e07a");
  return c;
}

function village() {
  const c = new Canvas(BW, BH);
  sky(c, "day", 64);
  clouds(c, 51, 4, 28);
  ridge(c, 52, 58, 6, "#7aa070", { light: "#9ac08a" });
  c.rect(0, 70, BW, 30, "#5a9a44");
  // Fields.
  for (let y = 84; y < 100; y += 3) c.rect(0, y, 70, 1, "#c8b060").rect(170, y, 70, 1, "#c8b060");
  for (const [x, y, w] of [[30, 70, 16], [62, 72, 14], [94, 68, 20], [130, 72, 14], [160, 70, 16], [196, 72, 14]]) house(c, x, y, w, "#e8dcc0", "#b84a34", "#8a3424");
  // The granary.
  c.rect(110, 54, 22, 16, "#c8a870").rect(110, 54, 22, 1, "#e0c890");
  poly(c, [[106, 54], [136, 54], [121, 42]], "#8a3424");
  for (const [x, y] of [[8, 76], [222, 76], [80, 82], [150, 84]]) roundTree(c, x, y, 6, "#3a8a3a", "#2a6a2a");
  return c;
}

function palace() {
  const c = new Canvas(BW, BH);
  sky(c, "day", 80);
  clouds(c, 61, 3, 24);
  c.rect(0, 80, BW, 20, "#8a9070");
  // The palace: a wide hall, two towers, a dome.
  crenellated(c, 50, 46, 140, 34, "#e4e0d4", "#c4c0b4", "#f8f4ea");
  c.ellipse(120, 44, 18, 16, "#c8a040").rect(102, 44, 36, 4, "#e4e0d4");
  c.ellipse(120, 41, 15, 13, "#e0b848");
  c.rect(119, 22, 2, 8, "#c8a040");
  tower(c, 36, 26, 18, 54, "#e4e0d4", "#c4c0b4", "#f8f4ea", "#3a5ab0");
  tower(c, 186, 26, 18, 54, "#e4e0d4", "#c4c0b4", "#f8f4ea", "#3a5ab0");
  for (let x = 60; x < 180; x += 14) c.rect(x, 56, 4, 8, "#5a6a9a").rect(x, 56, 4, 2, "#8a9ac8");
  c.rect(110, 62, 20, 18, "#4a3a2a");
  banner(c, 74, 48, 14, "#b02838", "#801c28", "#e0b840");
  banner(c, 158, 48, 14, "#b02838", "#801c28", "#e0b840");
  return c;
}

function coast() {
  const c = new Canvas(BW, BH);
  sky(c, "dusk", 56);
  c.ellipse(170, 54, 10, 10, "#f8d880");
  water(c, 56, 80, "#3a4a7a", "#e8a070", 71);
  // Beach and rocks.
  poly(c, [[0, 74], [240, 80], [240, 100], [0, 100]], "#d8c090");
  poly(c, [[0, 82], [240, 90], [240, 100], [0, 100]], "#c8ac78");
  for (const [x, y, w] of [[20, 76, 10], [196, 84, 14], [120, 90, 8]]) c.ellipse(x, y, w, w / 2, "#5a5058").ellipse(x - 2, y - 2, w / 2, w / 4, "#7a7078");
  // Fishing huts, one smoking.
  house(c, 48, 72, 14, "#a88a6a", "#5a4a3a", "#3a3028");
  house(c, 76, 74, 12, "#a88a6a", "#5a4a3a", "#3a3028");
  for (let i = 0; i < 8; i++) c.ellipse(84 + i * 2, 58 - i * 4, 2 + i / 2, 2 + i / 3, i % 2 ? "#8a7a80" : "#7a6a72");
  return c;
}

function harbour() {
  const c = new Canvas(BW, BH);
  sky(c, "night", 60);
  stars(c, 81, 60, 40);
  c.ellipse(40, 18, 7, 7, "#f0ecd0").ellipse(42, 16, 6, 6, "#0c1230");
  water(c, 64, 100, "#141c3a", "#3a4a7a", 82);
  // Warehouses along the quay.
  for (const [x, w, h] of [[0, 40, 26], [40, 34, 20], [150, 44, 24], [194, 46, 30]]) {
    c.rect(x, 64 - h, w, h, "#2a2a3a");
    poly(c, [[x, 64 - h], [x + w, 64 - h], [x + w / 2, 58 - h]], "#3a2a2a");
    for (let i = x + 4; i < x + w - 3; i += 8) c.rect(i, 64 - h + 6, 3, 3, "#f0c860");
  }
  c.rect(0, 64, 100, 4, "#4a3a2a").rect(140, 64, 100, 4, "#4a3a2a");
  // Ships at anchor.
  for (const [x, s] of [[110, 1], [76, 0.7]]) {
    poly(c, [[x - 20 * s, 72], [x + 20 * s, 72], [x + 14 * s, 80], [x - 14 * s, 80]], "#3a2418");
    c.rect(x, 72 - 34 * s, 2, 34 * s, "#4a3020");
    poly(c, [[x + 2, 72 - 32 * s], [x + 2, 72 - 12 * s], [x + 16 * s, 72 - 14 * s]], "#a8a8b8");
    c.set(x + 1, 72 - 36 * s, "#f0c860");
  }
  return c;
}

function deck() {
  const c = new Canvas(BW, BH);
  sky(c, "day", 54);
  clouds(c, 91, 4, 26);
  water(c, 54, 70, "#2a5aa8", "#9cc4f0", 92);
  // A ship with no colours on the horizon.
  poly(c, [[170, 52], [196, 52], [192, 56], [174, 56]], "#3a2a2a");
  c.rect(182, 34, 1, 18, "#3a2a2a");
  poly(c, [[183, 36], [183, 50], [192, 48]], "#d8d0c0");
  // Our deck: rail, planks, mast and rigging.
  c.rect(0, 64, BW, 4, "#7a4a24").rect(0, 64, BW, 1, "#a86a34");
  for (let x = 4; x < BW; x += 12) c.rect(x, 60, 2, 4, "#7a4a24");
  c.rect(0, 60, BW, 1, "#a86a34");
  c.rect(0, 68, BW, 32, "#9a6a3a");
  for (let y = 72; y < 100; y += 5) c.rect(0, y, BW, 1, "#7a4a24");
  for (let y = 68; y < 100; y += 5) for (let x = (y * 7) % 30; x < BW; x += 30) c.rect(x, y, 1, 5, "#7a4a24");
  c.rect(40, 0, 5, 100, "#6a3a1a").rect(40, 0, 1, 100, "#8a5a2a");
  for (let i = 0; i < 6; i++) c.set(46 + i * 6, 6 + i * 9, "#3a2a1a");
  poly(c, [[45, 2], [45, 44], [80, 40], [76, 4]], "#ece4d0");
  poly(c, [[45, 2], [45, 44], [52, 43], [50, 3]], "#d8d0bc");
  return c;
}

function desert() {
  const c = new Canvas(BW, BH);
  sky(c, "hot", 58);
  c.ellipse(196, 16, 9, 9, "#fff4c8");
  ridge(c, 101, 60, 6, "#d8b878", { light: "#ecd498" });
  ridge(c, 102, 74, 8, "#c8a060", { light: "#e0bc78" });
  ridge(c, 103, 90, 7, "#b88c50", { light: "#d0a468" });
  // The camp: tents and a banner.
  for (const [x, y, w, col] of [[86, 74, 18, "#e8dcc0"], [110, 70, 22, "#c84a34"], [138, 75, 16, "#e8dcc0"]]) {
    poly(c, [[x, y], [x + w, y], [x + w / 2, y - w / 2]], col);
    c.rect(x + w / 2 - 1, y - 5, 3, 5, "#4a3020");
  }
  c.rect(121, 46, 1, 16, "#4a3020").rect(122, 46, 8, 5, "#3a3a4a");
  // A palm by the oasis.
  c.ellipse(40, 84, 14, 3, "#4a90c8");
  c.rect(30, 62, 2, 20, "#7a5228");
  for (const [dx, dy] of [[-8, 2], [8, 2], [-5, -2], [5, -2]]) poly(c, [[31, 62], [31 + dx, 62 + dy], [31 + dx / 2, 60 + dy / 2]], "#2a7a30");
  return c;
}

function keep() {
  const c = new Canvas(BW, BH);
  sky(c, "grey", 70);
  clouds(c, 111, 5, 30, "#c4c8d0", "#9aa0ac");
  ridge(c, 112, 70, 6, "#5a6050");
  // A dark keep on a hill, with a gatehouse.
  poly(c, [[30, 100], [80, 66], [160, 66], [210, 100]], "#4a5044");
  crenellated(c, 80, 36, 80, 32, "#5a5664", "#44404e", "#76727e");
  tower(c, 104, 14, 32, 30, "#5a5664", "#44404e", "#76727e", null);
  tower(c, 70, 28, 14, 40, "#5a5664", "#44404e", "#76727e", "#2a2a3a");
  tower(c, 156, 28, 14, 40, "#5a5664", "#44404e", "#76727e", "#2a2a3a");
  c.rect(112, 52, 16, 16, "#1a1420");
  for (const x of [92, 146]) c.rect(x, 46, 3, 5, "#e0b050");
  banner(c, 118, 22, 10, "#3a6a3a", "#2a4a2a", "#c8c050");
  return c;
}

function throne() {
  const c = new Canvas(BW, BH);
  bricks(c, 0, 0, BW, 80, "#4a4458", "#38344a", "#5a546a", 121);
  // Pillars.
  for (const x of [20, 62, 170, 212]) {
    c.rect(x, 0, 10, 80, "#8a8494").rect(x, 0, 2, 80, "#aaa4b4").rect(x + 8, 0, 2, 80, "#6a6474");
    c.rect(x - 2, 0, 14, 4, "#9a94a4").rect(x - 2, 76, 14, 4, "#9a94a4");
  }
  banner(c, 40, 10, 30, "#6a2a8a", "#4a1a6a", "#d0b040");
  banner(c, 192, 10, 30, "#6a2a8a", "#4a1a6a", "#d0b040");
  // The throne on its dais.
  c.rect(96, 66, 48, 6, "#7a6a5a").rect(90, 72, 60, 8, "#6a5a4a");
  c.rect(108, 30, 24, 36, "#c8a040").rect(112, 34, 16, 26, "#8a2030").rect(104, 50, 32, 4, "#c8a040");
  poly(c, [[108, 30], [132, 30], [120, 20]], "#c8a040");
  c.set(120, 24, "#c83030");
  // Floor and carpet.
  c.rect(0, 80, BW, 20, "#5a5260");
  for (let x = 0; x < BW; x += 12) c.rect(x, 80, 1, 20, "#4a4250");
  poly(c, [[108, 80], [132, 80], [146, 100], [94, 100]], "#9a2030");
  return c;
}

function mountains() {
  const c = new Canvas(BW, BH);
  sky(c, "grey", 60);
  peaks(c, 131, 56, 46, "#9aa4b8", { shade: "#8a94aa", snow: "#f4f6fa" });
  peaks(c, 132, 74, 26, "#7a8498", { shade: "#6a7488", snow: "#e4e8f0" });
  c.rect(0, 80, BW, 20, "#e8ecf4");
  for (let x = 0; x < BW; x += 4) c.set(x, 80, "#c8d0dc");
  const r = rng(133);
  for (let x = 4; x < BW; x += 14 + Math.floor(r() * 10)) pine(c, x, 82 + Math.floor(r() * 10), 16 + Math.floor(r() * 8), "#2a4a3a", "#1e3a2e");
  // An abbey on the slope.
  c.rect(170, 58, 30, 14, "#c8c0b0").rect(170, 58, 30, 1, "#e0d8c8");
  poly(c, [[168, 58], [202, 58], [185, 48]], "#6a4a3a");
  c.rect(194, 40, 6, 18, "#c8c0b0");
  poly(c, [[193, 40], [201, 40], [197, 34]], "#6a4a3a");
  for (let i = 0; i < 70; i++) c.set(Math.floor(r() * BW), Math.floor(r() * BH), "#ffffff");
  return c;
}

function mine() {
  const c = new Canvas(BW, BH);
  c.fill("#1a1618");
  const r = rng(141);
  // Rough rock walls around a tunnel mouth.
  for (let i = 0; i < 900; i++) c.set(Math.floor(r() * BW), Math.floor(r() * BH), r() < 0.5 ? "#2a2428" : "#241e22");
  c.ellipse(120, 70, 60, 46, "#0c0a0c");
  c.ellipse(120, 74, 44, 36, "#060506");
  // Timber props.
  for (const x of [62, 174]) c.rect(x, 30, 6, 70, "#6a4a2a").rect(x, 30, 2, 70, "#8a6a3a");
  c.rect(58, 26, 126, 6, "#6a4a2a").rect(58, 26, 126, 2, "#8a6a3a");
  // Rails into the dark.
  poly(c, [[112, 74], [128, 74], [170, 100], [70, 100]], "#2a2226");
  for (let y = 76; y < 100; y += 4) c.rect(120 - (y - 70) * 1.4, y, (y - 70) * 2.8, 1, "#5a4030");
  for (const s of [-1, 1]) for (let y = 74; y < 100; y++) c.set(Math.round(120 + s * (4 + (y - 74) * 1.1)), y, "#8a8a94");
  // Lanterns.
  for (const [x, y] of [[50, 50], [190, 50]]) {
    for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) if (i * i + j * j < 64 && (i + j) % 2 === 0) c.set(x + i, y + j, "#3a2a1c");
    c.rect(x - 2, y - 3, 4, 6, "#e0a040").rect(x - 1, y - 2, 2, 4, "#f8e080");
  }
  return c;
}

/** The serpent's temple under the mountain: a cavern hall, a coiled idol, braziers. */
function temple() {
  const c = new Canvas(BW, BH);
  c.fill("#120e16");
  const r = rng(151);
  for (let i = 0; i < 700; i++) c.set(Math.floor(r() * BW), Math.floor(r() * 60), r() < 0.5 ? "#1c1622" : "#18121c");
  // Carved columns fading into the dark.
  for (const [x, w, shade] of [[14, 12, "#3a3244"], [54, 10, "#2e2838"], [176, 10, "#2e2838"], [214, 12, "#3a3244"]]) {
    c.rect(x, 6, w, 74, shade).rect(x, 6, 2, 74, "#4a4256");
    for (let y = 14; y < 80; y += 12) c.rect(x, y, w, 1, "#221c2a");
  }
  // The idol: a great coiled serpent with a crown, lit from below.
  for (let i = 0; i < 4; i++) c.ellipse(120, 70 - i * 13, 34 - i * 7, 7, i % 2 ? "#4a6a5a" : "#3a5a4c");
  for (let i = 0; i < 4; i++) c.ellipse(120, 68 - i * 13, 30 - i * 7, 2, "#5a8070");
  c.ellipse(120, 18, 9, 7, "#3a5a4c").rect(113, 20, 14, 4, "#3a5a4c");
  c.rect(116, 17, 2, 2, "#e8d060").rect(122, 17, 2, 2, "#e8d060");
  c.rect(111, 6, 18, 4, "#c8a040");
  for (const x of [111, 116, 121, 126]) c.rect(x, 2, 2, 4, "#c8a040");
  // Steps and the floor.
  c.rect(0, 80, BW, 20, "#2a2430");
  for (let i = 0; i < 3; i++) c.rect(80 - i * 10, 76 + i * 4, 80 + i * 20, 4, i % 2 ? "#3a3240" : "#443a4a");
  // Braziers.
  for (const x of [76, 164]) {
    for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) if (i * i + j * j < 100 && (i + j) % 2 === 0) c.set(x + i, 60 + j, "#3a2418");
    c.rect(x - 4, 66, 8, 3, "#6a5a4a").rect(x - 1, 69, 2, 11, "#5a4a3a");
    c.ellipse(x, 62, 4, 5, "#e07a2a").ellipse(x, 63, 2, 3, "#f8e070");
  }
  return c;
}

export const BACKDROPS = { bridge, fort, pass, forest, village, palace, coast, harbour, deck, desert, keep, throne, mountains, mine, temple };

export function backdrops() {
  return Object.fromEntries(Object.entries(BACKDROPS).map(([id, draw]) => [id, draw()]));
}
