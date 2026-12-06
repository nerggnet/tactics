// The title screen (5.1): a painted scene and the game's name in gold lettering.
//   assets/title/background.png   240×160: dusk over the palace of Varnhold, a stone serpent
//                                 coiled round its tallest tower, a lone figure with Velden's
//                                 banner watching from a cliff
//   assets/title/logo.png         "VELDEN" in serif capitals, a serpent curling beneath
//   assets/title/subtitle.png     "THE SERPENT'S THRONE" in small capitals, with ornaments
// What moves (stars, mist, embers, the serpent's eye, a gleam across the letters) is drawn by
// the title scene itself (src/presentation/titleArt.ts), at the places named in TITLE_SPOTS.

import { Canvas, rng } from "./canvas.mjs";

const W = 240;
const H = 160;

/** Where the scene's moving parts go (mirrored in src/presentation/titleArt.ts). */
export const TITLE_SPOTS = { eye: [173, 62], moon: [204, 78], horizon: 122, windows: [[149, 98], [167, 92], [208, 96], [224, 90], [216, 104], [156, 106]] };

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

/** Blends two #rrggbb colours (t = 0: a, 1: b). */
function mix(a, b, t) {
  const p = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const ch = (i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, "0");
  return `#${ch(0)}${ch(1)}${ch(2)}`;
}

/** A vertical gradient through `stops` from y0 to y1, ordered-dithered between bands. */
function gradient(c, x0, y0, w, y1, stops) {
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = y0; y < y1; y++) {
    const t = ((y - y0) / Math.max(1, y1 - y0 - 1)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(t));
    const f = t - i;
    for (let x = x0; x < x0 + w; x++) {
      const step = Math.round(f * 4) / 4;
      const d = BAYER[(y % 4) * 4 + (x % 4)] / 16;
      c.set(x, y, mix(stops[i], stops[i + 1], step + (f - step > d - 0.5 ? 0.25 : 0) > 1 ? 1 : step));
    }
  }
}

/** A ridge line of hills or mountains across the scene, filled down to the bottom. */
function ridge(c, seed, base, amp, color, { sharp = false, snow = null, light = null, step = 1 } = {}) {
  const r = rng(seed);
  const pts = [];
  let y = base;
  for (let x = -8; x <= W + 8; x += sharp ? 10 + Math.floor(r() * 10) : 6) {
    y = sharp ? base - r() * amp : Math.max(base - amp, Math.min(base + amp / 3, y + (r() - 0.5) * amp * 0.5));
    pts.push([x, Math.round(y)]);
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    for (let x = x1; x <= x2; x += step) {
      const top = Math.round(y1 + ((y2 - y1) * (x - x1)) / Math.max(1, x2 - x1));
      for (let yy = top; yy < H; yy++) c.set(x, yy, color);
      if (light && y2 < y1) c.set(x, top, light);
      if (snow && top < base - amp * 0.55) for (let k = 0; k < 3; k++) c.set(x, top + k, k === 0 ? "#e8ecf8" : snow);
    }
  }
}

function background() {
  const c = new Canvas(W, H);
  // Dusk: deep night above, the last red of the sun on the horizon.
  gradient(c, 0, 0, W, 126, ["#060820", "#0c1030", "#1a1644", "#341e52", "#5a2656", "#8a3050", "#c04c46", "#e8803e", "#f8b050"]);
  // Stars in the dark half.
  const r = rng(51);
  for (let i = 0; i < 110; i++) {
    const x = Math.floor(r() * W);
    const y = Math.floor(r() * 64);
    c.set(x, y, r() < 0.25 ? "#fff6d0" : r() < 0.5 ? "#a8b0e0" : "#6a70a8");
  }
  // The moon, low and huge, with a halo, behind the palace.
  const [mx, my] = TITLE_SPOTS.moon;
  for (let rr = 36; rr > 22; rr -= 4) c.ellipse(mx, my, rr, rr, mix("#3a2456", "#9a5a76", (36 - rr) / 14));
  c.ellipse(mx, my, 22, 22, "#f4e2b0");
  c.ellipse(mx + 3, my - 2, 19, 19, "#fbf0cc");
  for (const [x, y, s] of [[mx - 8, my + 4, 4], [mx + 6, my + 9, 3], [mx - 2, my - 9, 2.5], [mx + 10, my - 4, 2]]) c.ellipse(x, y, s, s, "#e8d29c");
  // Long clouds across the moon and the sunset.
  for (const [x, y, w, col] of [[10, 70, 70, "#4a2656"], [120, 64, 50, "#5a2c56"], [180, 84, 70, "#8a3a52"], [40, 98, 90, "#a8484a"], [150, 106, 80, "#c8603e"]]) {
    c.rect(x, y, w, 2, col).rect(x + 8, y - 1, w - 20, 1, col).rect(x + 14, y + 2, w - 30, 1, col);
  }
  // The Wolfspine, far off: two ranges, snow on the higher.
  ridge(c, 7, 104, 30, "#3a2a5a", { sharp: true, snow: "#b4a8cc", light: "#5a4478" });
  ridge(c, 11, 116, 14, "#2a2048", { light: "#3e3066" });
  // The crag the palace stands on, and the palace itself, black against the sky.
  const rock = "#1a1430";
  poly(c, [[128, 160], [134, 124], [144, 116], [156, 112], [172, 110], [192, 108], [212, 110], [226, 114], [240, 120], [240, 160]], rock);
  for (let x = 136; x < 238; x += 7) for (let k = 0; k < 4; k++) c.set(x + (k % 2), 120 + k * 6 + (x % 5), "#2a2044");
  const stone = "#140f26";
  const edge = "#3a2c56";
  // Curtain wall with battlements.
  c.rect(142, 102, 98, 10, stone);
  for (let x = 142; x < 240; x += 4) c.rect(x, 100, 2, 2, stone);
  c.rect(142, 102, 98, 1, edge);
  // Towers: [x, top, width], with pointed roofs.
  for (const [x, top, w] of [[146, 90, 9], [164, 84, 9], [204, 86, 10], [220, 80, 10], [234, 92, 6]]) {
    c.rect(x, top, w, 112 - top, stone).rect(x, top, 1, 112 - top, edge);
    poly(c, [[x - 1, top], [x + w / 2, top - 10], [x + w, top]], stone);
    c.set(Math.round(x + w / 2), top - 11, edge);
  }
  // The stone serpent coiled round the great tower, head raised over the battlements: a dark
  // coil with a lighter back and a belly band; the far side of each turn passes behind the tower.
  const scale = ["#0e2a22", "#1e4a3a", "#2e6a4e", "#4a8a62"];
  const coil = (behind) => {
    for (let t = 0; t < 1; t += 0.003) {
      const y = 110 - t * 46;
      const phase = t * Math.PI * 5;
      const x = tx + 6 + Math.sin(phase) * 12;
      if ((Math.cos(phase) < 0) !== behind) continue;
      const thick = 4 - t * 1.6;
      c.ellipse(x, y, thick + 0.8, thick * 0.8 + 0.8, scale[0]);
      c.ellipse(x, y, thick, thick * 0.8, behind ? scale[0] : scale[1]);
      if (behind) continue;
      c.ellipse(x - 0.6, y - 0.8, thick * 0.6, thick * 0.35, scale[2]);
      if (Math.floor(t * 160) % 4 === 0) c.set(Math.round(x), Math.round(y - thick * 0.6), scale[3]);
    }
  };
  const tx = 184;
  coil(true);
  // The great tower, where the throne is: tall and thin, up into the moon.
  c.rect(tx, 54, 12, 58, stone).rect(tx, 54, 1, 58, edge);
  for (let x = tx - 1; x < tx + 13; x += 3) c.rect(x, 51, 2, 3, stone);
  poly(c, [[tx - 2, 51], [tx + 6, 38], [tx + 14, 51]], stone);
  c.set(tx + 6, 37, "#e0b050");
  // Lit windows.
  for (const [x, y] of TITLE_SPOTS.windows) c.rect(x, y, 2, 3, "#f4c45a").set(x, y, "#fff0a0");
  for (const y of [62, 76, 90]) c.rect(tx + 5, y, 2, 3, "#f4c45a");
  coil(false);
  // The head: a wedge facing west, jaws parted, one glowing eye.
  const hx = tx + 4;
  const hy = 66;
  poly(c, [[hx, hy - 1], [hx - 16, hy - 7], [hx - 21, hy - 4], [hx - 15, hy - 2], [hx - 20, hy + 1], [hx - 12, hy + 2], [hx, hy + 5]], scale[0]);
  poly(c, [[hx, hy], [hx - 14, hy - 6], [hx - 18, hy - 4], [hx, hy + 2]], scale[1]);
  poly(c, [[hx - 2, hy], [hx - 13, hy - 5], [hx - 15, hy - 4], [hx - 2, hy + 1]], scale[2]);
  c.rect(hx - 24, hy - 3, 3, 1, "#c03040").set(hx - 25, hy - 4, "#c03040").set(hx - 25, hy - 2, "#c03040");
  const [ex, ey] = TITLE_SPOTS.eye;
  c.rect(ex, ey, 2, 1, "#ff4a3a");
  // The valley below: a river catching the moon, mist on the water.
  c.rect(0, 122, 136, 38, "#1c1838");
  ridge(c, 23, 128, 5, "#16122c");
  for (let y = 132; y < 150; y++) {
    const w = 34 + (y - 132) * 4;
    const x0 = 72 - (y - 132) * 2;
    for (let x = x0; x < x0 + w && x < 140; x++) c.set(x, y, (x + y) % 7 === 0 ? "#6a6aa0" : "#2a3466");
  }
  for (let y = 133; y < 150; y += 2) c.rect(92 + ((y * 7) % 9), y, 6 + (y % 4), 1, "#e8d8a8");
  // The near cliff, where the watcher stands.
  poly(c, [[0, 160], [0, 128], [20, 124], [42, 126], [60, 132], [74, 142], [84, 152], [90, 160]], "#0c0a1a");
  for (const [x, y] of [[10, 130], [28, 129], [48, 134], [62, 142]]) c.rect(x, y, 6, 1, "#241e3e");
  // Pines on the cliff and the far side.
  const pine = (x, y, h) => {
    for (let k = 0; k < h; k++) {
      const w = Math.floor((k / h) * 5) + 1;
      c.rect(x - w, y - h + k, w * 2 + 1, 1, "#080614");
    }
    c.rect(x, y, 1, 3, "#080614");
  };
  pine(5, 128, 16);
  pine(14, 126, 12);
  pine(84, 156, 14);
  pine(132, 158, 16);
  // The watcher: a figure in a cape, looking toward the palace, and Velden's banner.
  const fx = 36;
  const fy = 126;
  const ink = "#06050e";
  c.rect(fx, fy - 14, 3, 3, ink); // head
  c.set(fx + 1, fy - 15, "#2a3a8a").set(fx, fy - 15, "#2a3a8a").set(fx + 2, fy - 15, "#2a3a8a"); // blue hair, catching the light
  poly(c, [[fx - 1, fy - 11], [fx + 4, fy - 11], [fx + 5, fy - 3], [fx - 6, fy], [fx - 4, fy - 6]], ink); // body and cape
  poly(c, [[fx - 4, fy - 6], [fx - 8, fy - 1], [fx - 6, fy]], "#1a2a6a"); // the cape's edge in the wind
  c.rect(fx, fy - 3, 1, 3, ink).rect(fx + 3, fy - 3, 1, 3, ink); // legs
  c.rect(fx + 4, fy - 9, 5, 1, ink).rect(fx + 8, fy - 9, 1, 7, "#8a8aa0"); // sword at rest
  // Banner pole and banner.
  c.rect(fx - 12, fy - 26, 1, 26, "#2a2236");
  c.set(fx - 12, fy - 27, "#e0b050");
  poly(c, [[fx - 11, fy - 25], [fx - 1, fy - 24], [fx - 3, fy - 20], [fx - 1, fy - 16], [fx - 11, fy - 17]], "#2a4ab0");
  c.rect(fx - 9, fy - 22, 3, 3, "#e8e8f0").set(fx - 8, fy - 23, "#e8e8f0");
  for (let y = fy - 25; y < fy - 17; y++) c.set(fx - 11, y, "#1a3080");
  return c;
}

// --- Lettering -------------------------------------------------------------------------------

/** VELDEN: serif capitals, drawn at half size and doubled. */
const BIG = {
  V: [
    "XXXX.....XXXX",
    ".XXX......XX.",
    ".XXX......XX.",
    "..XXX....XX..",
    "..XXX....XX..",
    "..XXX....XX..",
    "...XXX..XX...",
    "...XXX..XX...",
    "...XXX..XX...",
    "....XXXXX....",
    "....XXXX.....",
    ".....XXX.....",
    ".....XX......",
  ],
  E: [
    "XXXXXXXXXXX.",
    ".XXX.....XX.",
    ".XXX......X.",
    ".XXX........",
    ".XXX....X...",
    ".XXX...XX...",
    ".XXXXXXXX...",
    ".XXX...XX...",
    ".XXX....X...",
    ".XXX........",
    ".XXX......X.",
    ".XXX.....XX.",
    "XXXXXXXXXXX.",
  ],
  L: [
    "XXXXX.......",
    ".XXX........",
    ".XXX........",
    ".XXX........",
    ".XXX........",
    ".XXX........",
    ".XXX........",
    ".XXX........",
    ".XXX........",
    ".XXX........",
    ".XXX......X.",
    ".XXX.....XX.",
    "XXXXXXXXXXX.",
  ],
  D: [
    "XXXXXXXX.....",
    ".XXX...XXX...",
    ".XXX....XXX..",
    ".XXX.....XXX.",
    ".XXX.....XXX.",
    ".XXX.....XXX.",
    ".XXX.....XXX.",
    ".XXX.....XXX.",
    ".XXX.....XXX.",
    ".XXX.....XXX.",
    ".XXX....XXX..",
    ".XXX...XXX...",
    "XXXXXXXX.....",
  ],
  N: [
    "XXXX....XXXX",
    ".XXX.....XX.",
    ".XXXX....XX.",
    ".XXXXX...XX.",
    ".XX.XXX..XX.",
    ".XX..XXX.XX.",
    ".XX...XXXXX.",
    ".XX....XXXX.",
    ".XX.....XXX.",
    ".XX......XX.",
    ".XX......XX.",
    ".XX......XX.",
    "XXXX.....XX.",
  ],
};

/** Small capitals for the subtitle, 6×8. */
const SMALL = {
  T: ["XXXXXX", "X.XX.X", "..XX..", "..XX..", "..XX..", "..XX..", "..XX..", ".XXXX."],
  H: ["XX..XX", ".X..X.", ".X..X.", ".XXXX.", ".X..X.", ".X..X.", ".X..X.", "XX..XX"],
  E: ["XXXXXX", ".XX..X", ".XX...", ".XXXX.", ".XX...", ".XX...", ".XX..X", "XXXXXX"],
  S: [".XXXXX", "XX...X", "XX....", ".XXXX.", "....XX", "....XX", "X...XX", "XXXXX."],
  R: ["XXXXX.", ".XX.XX", ".XX.XX", ".XXXX.", ".XX.X.", ".XX.XX", ".XX.XX", "XXX.XX"],
  P: ["XXXXX.", ".XX.XX", ".XX.XX", ".XXXX.", ".XX...", ".XX...", ".XX...", "XXXX.."],
  N: ["XX..XX", ".XX.X.", ".XXXX.", ".XXXX.", ".XX.X.", ".XX.X.", ".XX.X.", "XX..X."],
  O: [".XXXX.", "XX..XX", "XX..XX", "XX..XX", "XX..XX", "XX..XX", "XX..XX", ".XXXX."],
  "'": ["..XX..", "..XX..", "..X...", "......", "......", "......", "......", "......"],
  " ": ["......", "......", "......", "......", "......", "......", "......", "......"],
};

/** Fills the set pixels of `mask` (a Canvas of shapes) with a top-to-bottom gold, outlined and shadowed. */
function gilded(mask, { top, mid, bottom, light, line, shadow }) {
  const out = new Canvas(mask.w + 4, mask.h + 4);
  const on = (x, y) => mask.inside(x, y) && mask.opaque(x, y);
  // Shadow, two pixels down and right.
  for (let y = 0; y < mask.h; y++) for (let x = 0; x < mask.w; x++) if (on(x, y)) out.set(x + 3, y + 3, shadow);
  // Outline round every letter.
  for (let y = -1; y <= mask.h; y++)
    for (let x = -1; x <= mask.w; x++) {
      if (on(x, y)) continue;
      if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1) || on(x - 1, y - 1) || on(x + 1, y + 1) || on(x - 1, y + 1) || on(x + 1, y - 1)) out.set(x + 1, y + 1, line);
    }
  // The gold, lit from above: a bright edge where the pixel above is empty.
  for (let y = 0; y < mask.h; y++)
    for (let x = 0; x < mask.w; x++) {
      if (!on(x, y)) continue;
      const t = y / Math.max(1, mask.h - 1);
      let col = t < 0.5 ? mix(top, mid, t * 2) : mix(mid, bottom, (t - 0.5) * 2);
      if (!on(x, y - 1)) col = light;
      else if (!on(x, y + 1)) col = mix(bottom, line, 0.35);
      out.set(x + 1, y + 1, col);
    }
  return out;
}

function stamp(c, glyph, x0, y0, k, color = "#ffffff") {
  glyph.forEach((row, y) => [...row].forEach((ch, x) => ch === "X" && c.rect(x0 + x * k, y0 + y * k, k, k, color)));
}

function logo() {
  const word = "VELDEN";
  const gap = 4;
  const k = 2;
  const width = [...word].reduce((n, ch) => n + BIG[ch][0].length * k + gap, -gap);
  const mask = new Canvas(width, 13 * k + 14);
  let x = 0;
  for (const ch of word) {
    stamp(mask, BIG[ch], x, 0, k);
    x += BIG[ch][0].length * k + gap;
  }
  const letters = gilded(mask.crop(0, 0, width, 13 * k), { top: "#fff4c0", mid: "#f2c440", bottom: "#a8601c", light: "#ffffff", line: "#2a1206", shadow: "#06040c" });
  // A serpent curls under the name, tail on the left, head on the right.
  const snake = new Canvas(width, 12);
  for (let sx = 2; sx < width - 10; sx++) {
    const y = 5 + Math.round(Math.sin(sx / 9) * 3);
    const th = sx < 14 ? 1 : 2;
    snake.rect(sx, y, 1, th, "#ffffff");
  }
  const hx = width - 11;
  const hy = 5 + Math.round(Math.sin(hx / 9) * 3);
  snake.rect(hx, hy - 1, 6, 4, "#ffffff").rect(hx + 6, hy, 2, 2, "#ffffff");
  const coil = gilded(snake, { top: "#8ae0a8", mid: "#3aa070", bottom: "#1a5a3c", light: "#c8f4d4", line: "#08200e", shadow: "#06040c" });
  coil.set(hx + 5, hy + 1, "#ff4a3a");
  coil.rect(hx + 9, hy + 2, 2, 1, "#d03040").set(hx + 11, hy + 1, "#d03040").set(hx + 11, hy + 3, "#d03040");
  const out = new Canvas(width + 4, 13 * k + 4 + 12);
  out.draw(coil, 0, 13 * k - 2);
  out.draw(letters, 0, 0);
  return out;
}

function subtitle() {
  const text = "THE SERPENT'S THRONE";
  const width = text.length * 7 - 1;
  const mask = new Canvas(width, 8);
  [...text].forEach((ch, i) => stamp(mask, SMALL[ch], i * 7, 0, 1));
  const words = gilded(mask, { top: "#ffffff", mid: "#d8dcec", bottom: "#8a90b0", light: "#ffffff", line: "#120c22", shadow: "#06040c" });
  // Ornaments: a line and a diamond on either side.
  const pad = 18;
  const out = new Canvas(words.w + pad * 2, words.h);
  out.draw(words, pad, 0);
  const cy = 4;
  for (const [x0, dir] of [[pad - 4, -1], [pad + words.w + 3, 1]]) {
    for (let i = 0; i < 14; i++) out.set(x0 + dir * (i + 3), cy, i % 2 === 0 ? "#f2c440" : "#a8601c");
    out.set(x0, cy - 2, "#f2c440").set(x0 - 1, cy - 1, "#f2c440").set(x0 + 1, cy - 1, "#f2c440");
    out.set(x0 - 2, cy, "#fff4c0").set(x0 + 2, cy, "#fff4c0").set(x0, cy, "#a8601c");
    out.set(x0 - 1, cy + 1, "#f2c440").set(x0 + 1, cy + 1, "#f2c440").set(x0, cy + 2, "#f2c440");
  }
  return out;
}

export function titleArt() {
  return { background: background(), logo: logo(), subtitle: subtitle() };
}
