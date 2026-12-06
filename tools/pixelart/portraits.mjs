// Portraits, 48×56 busts with a transparent background, built from layers: back hair,
// outfit, neck, head, eyes, brows, mouth, front hair, facial hair and accessories.
// Each character is a short spec; the dialogue box and stat screen scale them to fit.

import { Canvas } from "./canvas.mjs";

const W = 48;
const H = 56;
const OUTLINE = "#1c1424";

const SKIN = {
  fair: ["#f6d2b0", "#dcaa84", "#b88060"],
  light: ["#f0c49a", "#d29c70", "#a8704c"],
  tan: ["#d8a070", "#b47a4c", "#8a5632"],
  brown: ["#a8704a", "#86522e", "#5e361c"],
  pale: ["#e8dcd4", "#c4b2aa", "#9a8680"],
};
const HAIR = {
  blue: ["#4a6ad0", "#2e449a", "#86a4f0"],
  brown: ["#8a5428", "#5a3416", "#b47a44"],
  dark: ["#3a3040", "#221c28", "#5a5068"],
  black: ["#2a2630", "#16121a", "#4a4458"],
  red: ["#c8502c", "#8a3018", "#ec8050"],
  blond: ["#ecc85a", "#b8902c", "#fae49a"],
  platinum: ["#e8e4d8", "#b8b2a4", "#ffffff"],
  grey: ["#a8a8b4", "#76767e", "#d4d4dc"],
  white: ["#ececf2", "#b4b4c0", "#ffffff"],
  auburn: ["#9a4428", "#682a16", "#c86a40"],
  silver: ["#c4ccd8", "#8c94a8", "#eef2f8"],
};
const EYES = { blue: "#3a6ad8", green: "#3a9a4a", brown: "#7a4a24", grey: "#6a7484", amber: "#d89a2a", violet: "#8a4ac8", red: "#c83030", dark: "#3a2a2a" };
const C = {
  blue: ["#3468d4", "#1f3f8f", "#78a6f4"],
  red: ["#c8383a", "#7f1f22", "#f2806e"],
  green: ["#3a9a48", "#22662c", "#7cc87a"],
  purple: ["#7a4aa8", "#4a2a70", "#a880d0"],
  white: ["#f2eee2", "#c4bca8", "#ffffff"],
  brown: ["#8a5430", "#583420", "#b07a4a"],
  black: ["#3a3048", "#262034", "#5a5070"],
  steel: ["#c8ccd8", "#888ea4", "#eef0f6"],
  gold: ["#f0c43c", "#b88a1e", "#fae288"],
  teal: ["#2a8a8a", "#1a5a5c", "#5cbcb8"],
  sand: ["#e0c888", "#b49a5c", "#f4e4b4"],
  grey: ["#7a7a88", "#50505c", "#a4a4b0"],
};

// --- helpers -------------------------------------------------------------------------

function poly(c, pts, color) {
  // Scanline fill of a simple polygon.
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
const mirror = (fn) => {
  fn((x) => x);
  fn((x) => W - 1 - x);
};

// --- layers ---------------------------------------------------------------------------

function outfit(c, s) {
  const [base, dark, light] = C[s.outfit.color];
  const kind = s.outfit.kind;
  // Shoulders: a trapezoid from the neck to the bottom edge.
  poly(c, [[14, 43], [33, 43], [44, 51], [45, 56], [2, 56], [3, 51]], base);
  // Shading on the left shoulder, light on the right.
  poly(c, [[14, 43], [18, 43], [8, 56], [2, 56], [3, 51]], dark);
  poly(c, [[31, 44], [33, 43], [44, 51], [45, 53], [40, 50]], light);
  if (kind === "armor") {
    // Pauldrons and a breastplate.
    const [m, md, ml] = C.steel;
    c.ellipse(8, 50, 7, 5, md).ellipse(8, 49, 6, 4, m).ellipse(39, 50, 7, 5, md).ellipse(39, 49, 6, 4, m);
    c.rect(7, 47, 3, 1, ml).rect(38, 47, 3, 1, ml);
    poly(c, [[16, 46], [31, 46], [33, 56], [14, 56]], m);
    poly(c, [[16, 46], [19, 46], [17, 56], [14, 56]], md);
    c.rect(23, 47, 1, 9, md);
  }
  if (kind === "robe" || kind === "hooded") {
    // A V-neck collar in a second colour.
    const [tb, td] = C[s.outfit.trim ?? "gold"];
    poly(c, [[17, 43], [30, 43], [24, 53]], tb);
    poly(c, [[19, 43], [28, 43], [24, 50]], dark);
    void td;
  }
  if (kind === "tunic") {
    // Collar and a gold clasp.
    c.rect(17, 43, 14, 2, light);
    c.rect(22, 45, 4, 2, C.gold[0]).rect(22, 46, 4, 1, C.gold[1]);
  }
  if (kind === "leather") {
    c.rect(16, 44, 16, 1, dark);
    for (let y = 46; y < 56; y += 3) c.rect(22, y, 4, 1, C.brown[1]);
  }
  if (kind === "bare") {
    // A vest over bare shoulders.
    const sk = SKIN[s.skin];
    poly(c, [[14, 43], [33, 43], [44, 51], [45, 56], [2, 56], [3, 51]], sk[0]);
    poly(c, [[14, 43], [18, 43], [8, 56], [2, 56], [3, 51]], sk[1]);
    poly(c, [[16, 46], [21, 45], [20, 56], [12, 56]], base);
    poly(c, [[27, 45], [32, 46], [36, 56], [28, 56]], base);
  }
  if (kind === "stripes") {
    for (let y = 46; y < 56; y += 3) for (let x = 3; x < 45; x++) if (c.get(x, y)[3]) c.set(x, y, C.white[0]);
  }
  if (s.cape) {
    const [cb, cd] = C[s.cape];
    poly(c, [[3, 51], [12, 45], [9, 56], [2, 56]], cb);
    poly(c, [[44, 51], [35, 45], [38, 56], [45, 56]], cd);
    c.rect(12, 44, 3, 3, C.gold[0]).rect(33, 44, 3, 3, C.gold[0]);
  }
}

function neck(c, s) {
  const [sk, sd] = SKIN[s.skin];
  c.rect(20, 34, 8, 11, sk);
  c.rect(20, 34, 3, 11, sd);
  c.rect(20, 34, 8, 3, sd);
}

function head(c, s) {
  const [sk, sd, sx] = SKIN[s.skin];
  c.ellipse(24, 22, 10.5, 11, sk);
  c.ellipse(24, 28, s.female ? 8 : 8.8, 8.5, sk);
  // Left-side shade (light comes from the right).
  for (let y = 12; y < 38; y++)
    for (let x = 12; x < 18; x++) {
      const p = c.get(x, y);
      if (p[3] && x < 16 - (y > 30 ? (y - 30) / 2 : 0)) c.set(x, y, sd);
    }
  // Ears.
  c.rect(12, 23, 2, 6, sd).rect(35, 23, 2, 6, sk).rect(36, 25, 1, 2, sd);
  // Cheeks.
  if (s.female) c.rect(16, 30, 2, 1, "#e8a092").rect(31, 30, 2, 1, "#e8a092");
  // Nose and mouth.
  c.set(25, 28, sd).set(25, 29, sd).set(24, 30, sd).set(25, 30, sx);
  const lip = s.female ? "#c85a5a" : sx;
  if (s.mouth === "open") c.rect(22, 32, 5, 3, lip).rect(23, 32, 3, 2, "#4a1820").set(22, 32, sk).set(26, 32, sk).set(22, 34, sk).set(26, 34, sk);
  else if (s.mouth === "wavy") for (let i = 0; i < 6; i++) c.set(21 + i, 33 - (i % 2), lip);
  else if (s.mouth === "grin") c.rect(21, 32, 7, 2, lip).rect(22, 32, 5, 1, "#f4f0e8").set(21, 31, lip).set(27, 31, lip);
  else if (s.mouth === "smile") c.rect(22, 33, 5, 1, lip).set(21, 32, lip).set(27, 32, lip);
  else if (s.mouth === "frown") c.rect(22, 33, 5, 1, lip).set(21, 34, lip).set(27, 34, lip);
  else if (s.mouth === "smirk") c.rect(22, 33, 4, 1, lip).set(26, 32, lip);
  else c.rect(22, 33, 5, 1, lip);
  if (s.age === "old") {
    c.set(17, 30, sd).set(31, 30, sd).set(18, 31, sd).set(30, 31, sd).rect(20, 20, 8, 1, sd);
  }
  if (s.scar) c.set(29, 22, sx).set(30, 23, sx).set(30, 24, sx).set(31, 25, sx).set(31, 26, sx);
}

/** Brow shapes: y offsets for the 4 pixels of the left brow, outer to inner (the right one mirrors it). */
const BROWS = {
  plain: [1, 0, 0, 1],
  stern: [0, 0, 1, 1],
  soft: [1, 0, 0, 0],
  angry: [-1, 0, 1, 2],
  worried: [1, 1, 0, -1],
  raised: [0, -1, -1, -1],
};

function eyes(c, s) {
  const iris = EYES[s.eyes];
  const browColor = HAIR[s.hair]?.[1] ?? "#3a2a2a";
  for (const ex of [18, 27]) {
    if (s.eyepatch && ex === 27) continue;
    if (s.closed) {
      c.rect(ex, 26, 4, 1, OUTLINE);
      continue;
    }
    if (s.wide) {
      // Wide open: a row taller, the iris small in the middle.
      c.rect(ex, 24, 4, 1, OUTLINE);
      c.rect(ex, 25, 4, 3, "#ffffff");
      c.rect(ex + 1, 25, 2, 2, iris);
      c.set(ex + 2, 26, "#101018");
    } else {
      c.rect(ex, 25, 4, 1, OUTLINE);
      c.rect(ex, 26, 4, 2, "#ffffff");
      c.rect(ex + 1, 26, 2, 2, iris);
      c.set(ex + 2, 26, "#101018");
      c.set(ex + 1, 26, "#ffffff"); // glint
    }
    if (s.female) c.set(ex === 18 ? ex - 1 : ex + 4, 25, OUTLINE);
    if (s.glow) c.rect(ex + 1, 26, 2, 2, s.glow);
  }
  // Brows: their shape carries most of an expression. Offsets from y 22, outer end to inner end.
  const shape = BROWS[s.brows ?? "plain"];
  for (const [ex, dir] of [[18, 1], [27, -1]]) {
    for (let i = 0; i < 4; i++) c.set(ex + i, 22 + shape[dir > 0 ? i : 3 - i], browColor);
  }
  if (s.brows === "angry") c.set(23, 23, SKIN[s.skin][1]).set(24, 24, SKIN[s.skin][1]); // a crease between them
  if (s.eyepatch) {
    c.rect(27, 24, 5, 5, "#1a1a20");
    for (let x = 13; x < 36; x++) c.set(x, 22 - Math.round((x - 13) / 7), "#1a1a20");
  }
}

function backHair(c, s) {
  const [hb, hd] = HAIR[s.hair];
  if (["long", "braids", "veil"].includes(s.style)) {
    c.ellipse(24, 26, 14, 18, hd);
    poly(c, [[9, 26], [14, 26], [15, 50], [7, 52]], hd);
    poly(c, [[34, 26], [39, 26], [41, 52], [33, 50]], hd);
    if (s.style === "long") poly(c, [[34, 28], [37, 28], [38, 48], [34, 46]], hb);
  }
  if (s.style === "ponytail") {
    // Tied at the back of the head, hanging down behind the right shoulder.
    poly(c, [[30, 10], [37, 12], [40, 22], [40, 38], [37, 44], [34, 40], [35, 24]], hd);
    poly(c, [[33, 12], [37, 14], [39, 24], [38, 36], [36, 30]], hb);
    c.rect(33, 13, 4, 3, C.red[0]);
  }
}

function frontHair(c, s) {
  const [hb, hd, hl] = HAIR[s.hair];
  const style = s.style;
  if (style === "bald") {
    c.rect(12, 20, 3, 6, hd).rect(34, 20, 3, 6, hd);
    return;
  }
  if (style === "hood" || style === "veil") {
    const [ob, od] = C[s.hood ?? s.outfit.color];
    // Hood: a cowl around the face with an opening.
    const hood = new Canvas(W, H);
    hood.ellipse(24, 22, 14, 15, ob);
    poly(hood, [[10, 24], [38, 24], [42, 44], [6, 44]], ob);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (x - 24) / 10;
      const dy = (y - 26) / 12;
      if (dx * dx + dy * dy < 1 && y > 16) hood.set(x, y, null);
    }
    for (let y = 8; y < 44; y++) for (let x = 10; x < 18; x++) if (hood.get(x, y)[3]) hood.set(x, y, od);
    c.draw(hood);
    if (style === "veil") {
      // Hair showing under a veil.
      c.rect(15, 16, 18, 3, hb);
    } else if (s.hair) {
      c.rect(16, 15, 16, 3, hb).rect(16, 17, 4, 2, hd);
    }
    return;
  }
  // Cap of hair over the top of the head.
  const cap = new Canvas(W, H);
  cap.ellipse(24, 19, 12, 10, hb);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // Remove below a fringe line (jagged for most styles).
    const fringe = 18 + (style === "spiky" ? [0, 2, 1, 3][x % 4] : style === "neat" ? (x > 26 ? 2 : 0) : [0, 1, 2, 1][x % 4]);
    if (y > fringe && !(x < 15 || x > 33)) cap.set(x, y, null);
    if (y > 27) cap.set(x, y, null);
  }
  // Shade the left and add a highlight.
  for (let y = 0; y < 30; y++) for (let x = 0; x < 18; x++) if (cap.get(x, y)[3]) cap.set(x, y, hd);
  cap.rect(26, 11, 5, 1, hl).rect(25, 12, 3, 1, hl);
  if (style === "spiky") {
    for (const [x, y] of [[14, 9], [19, 6], [24, 5], [29, 6], [34, 9]]) poly(cap, [[x - 3, y + 6], [x, y], [x + 3, y + 6]], hb);
  }
  if (style === "long" || style === "braids") {
    // Side locks framing the face.
    cap.rect(12, 18, 3, 16, hb).rect(33, 18, 3, 16, hb).rect(12, 18, 2, 16, hd);
  }
  if (style === "braids") {
    for (const bx of [11, 34]) for (let y = 34; y < 50; y += 3) cap.rect(bx, y, 3, 2, hb).rect(bx, y + 2, 3, 1, hd);
  }
  if (style === "bun") cap.ellipse(24, 8, 5, 4, hb).rect(21, 6, 3, 1, hl);
  if (style === "messy") for (const [x, y] of [[13, 12], [33, 13], [20, 8], [29, 9]]) cap.rect(x, y, 2, 2, hb);
  c.draw(cap);
}

function facialHair(c, s) {
  if (!s.beard) return;
  const [hb, hd] = HAIR[s.beardColor ?? s.hair];
  if (s.beard === "full") {
    poly(c, [[14, 26], [16, 33], [20, 38], [28, 38], [32, 33], [34, 26], [35, 31], [30, 41], [18, 41], [13, 31]], hb);
    c.rect(20, 31, 9, 2, hb).rect(22, 33, 5, 1, "#5a3030");
    poly(c, [[14, 26], [16, 33], [18, 41], [13, 31]], hd);
  } else if (s.beard === "goatee") {
    c.rect(21, 31, 7, 1, hb).rect(22, 35, 5, 3, hb).rect(23, 38, 3, 1, hb);
  } else if (s.beard === "stubble") {
    for (let y = 31; y < 38; y++) for (let x = 16; x < 33; x++) if ((x + y) % 2 === 0 && c.get(x, y)[3] && !(y === 33 && x > 20 && x < 28)) c.set(x, y, SKIN[s.skin][1]);
  } else if (s.beard === "mustache") {
    c.rect(20, 31, 9, 2, hb).set(19, 32, hb).set(29, 32, hb);
  }
}

function accessories(c, s) {
  for (const a of s.extra ?? []) {
    if (a === "circlet") c.rect(13, 17, 23, 2, C.gold[0]).rect(13, 18, 23, 1, C.gold[1]).rect(23, 16, 3, 3, "#3a8ad8");
    if (a === "crown") {
      c.rect(14, 9, 21, 5, C.gold[0]).rect(14, 13, 21, 1, C.gold[1]);
      for (const x of [14, 19, 24, 29, 33]) c.rect(x, 6, 2, 3, C.gold[0]);
      c.rect(23, 10, 3, 2, "#c83038");
    }
    if (a === "headband") c.rect(13, 16, 23, 2, C[s.bandColor ?? "red"][0]).rect(11, 17, 3, 5, C[s.bandColor ?? "red"][1]);
    if (a === "bandana") {
      const [b, d] = C[s.bandColor ?? "red"];
      c.ellipse(24, 15, 12, 6, b);
      c.rect(12, 15, 24, 4, b).rect(12, 18, 24, 1, d);
      poly(c, [[10, 18], [14, 17], [9, 26]], d);
    }
    if (a === "turban") {
      c.ellipse(24, 13, 13, 8, C.white[0]);
      c.rect(11, 14, 26, 5, C.white[0]);
      for (let x = 12; x < 36; x += 5) c.rect(x, 12, 3, 1, C.white[1]).rect(x + 2, 15, 3, 1, C.white[1]);
      c.rect(22, 12, 4, 4, C.red[0]);
    }
    if (a === "helmet") {
      const [m, md, ml] = C.steel;
      c.ellipse(24, 14, 12.5, 8.5, m);
      c.rect(11, 14, 26, 6, m).rect(11, 19, 26, 2, md).rect(11, 14, 8, 6, md);
      c.rect(11, 20, 3, 9, md).rect(34, 20, 3, 9, m);
      c.rect(23, 19, 2, 6, md);
      c.rect(24, 8, 7, 2, ml);
      if (s.plume) poly(c, [[22, 8], [26, 8], [30, 0], [26, 2]], C[s.plume][0]);
    }
    if (a === "wizard_hat") {
      const [b, d] = C[s.hatColor ?? s.outfit.color];
      poly(c, [[8, 18], [40, 18], [36, 14], [12, 14]], b);
      poly(c, [[14, 15], [34, 15], [30, 2], [36, -4], [24, 2]], b);
      c.rect(8, 17, 32, 2, d).rect(14, 13, 20, 2, C.gold[0]);
    }
    if (a === "mitre") {
      poly(c, [[15, 16], [33, 16], [30, 2], [24, -2], [18, 2]], C.white[0]);
      c.rect(23, 0, 3, 16, C.gold[0]).rect(15, 14, 19, 2, C.gold[0]);
    }
    if (a === "captain_hat") {
      const [b, d] = C[s.hatColor ?? "black"];
      poly(c, [[6, 17], [42, 17], [38, 10], [30, 6], [18, 6], [10, 10]], b);
      c.rect(6, 16, 36, 2, d).rect(22, 9, 4, 4, C.gold[0]);
    }
    if (a === "earring") c.rect(12, 29, 2, 2, C.gold[0]);
    if (a === "circlet_dark") c.rect(13, 17, 23, 2, "#4a3a60").rect(23, 16, 3, 3, "#c83030");
    if (a === "scarf") poly(c, [[14, 40], [34, 40], [36, 46], [12, 46]], C[s.scarf ?? "red"][0]);
  }
}

/**
 * Expressions (2.7): each one adjusts a character's own look. Neutral is the character as
 * designed; the others change the brows, eyes and mouth (a full beard still hides the mouth).
 */
export const FACES = ["neutral", "smile", "angry", "worried", "surprised"];
function withFace(s, face) {
  if (face === "smile") return { ...s, mouth: s.mouth === "smile" ? "grin" : "smile", brows: "soft" };
  if (face === "angry") return { ...s, mouth: "frown", brows: "angry" };
  if (face === "worried") return { ...s, mouth: "wavy", brows: "worried" };
  if (face === "surprised") return { ...s, mouth: "open", brows: "raised", wide: !s.closed };
  return s;
}

function portrait(s) {
  const c = new Canvas(W, H);
  backHair(c, s);
  outfit(c, s);
  neck(c, s);
  head(c, s);
  eyes(c, s);
  frontHair(c, s);
  facialHair(c, s);
  accessories(c, s);
  c.outline(OUTLINE);
  return c;
}

// --- characters -------------------------------------------------------------------------

const P = (o) => ({ skin: "light", eyes: "brown", mouth: "line", ...o });

export const CHARACTERS = {
  aren: P({ hair: "blue", style: "spiky", eyes: "blue", outfit: { kind: "tunic", color: "blue" }, cape: "blue", mouth: "smile", extra: ["circlet"] }),
  bryn: P({ female: true, hair: "brown", style: "ponytail", eyes: "green", outfit: { kind: "armor", color: "blue" }, brows: "stern" }),
  ilse: P({ female: true, skin: "fair", hair: "red", style: "long", eyes: "green", outfit: { kind: "tunic", color: "teal" }, mouth: "smile" }),
  tove: P({ female: true, hair: "auburn", style: "braids", eyes: "brown", outfit: { kind: "leather", color: "green" } }),
  sela: P({ female: true, skin: "fair", hair: "blond", style: "veil", hood: "white", eyes: "blue", outfit: { kind: "robe", color: "white", trim: "blue" }, mouth: "smile" }),
  dagny: P({ female: true, skin: "tan", hair: "red", style: "braids", eyes: "amber", outfit: { kind: "bare", color: "brown" }, extra: ["headband"], bandColor: "green", brows: "stern" }),
  rook: P({ hair: "black", style: "messy", eyes: "grey", outfit: { kind: "leather", color: "black" }, beard: "stubble", scar: true, mouth: "smirk", brows: "stern" }),
  liv: P({ female: true, skin: "fair", hair: "platinum", style: "long", eyes: "violet", outfit: { kind: "robe", color: "purple" }, extra: ["wizard_hat"], hatColor: "purple" }),
  aldo: P({ hair: "grey", style: "bald", eyes: "brown", age: "old", outfit: { kind: "robe", color: "white", trim: "brown" }, beard: "full", mouth: "smile" }),
  wren: P({ female: true, hair: "brown", style: "hood", hood: "green", eyes: "amber", outfit: { kind: "leather", color: "green" }, mouth: "smirk" }),
  hilde: P({ female: true, hair: "blond", style: "braids", eyes: "blue", outfit: { kind: "leather", color: "brown" }, extra: ["scarf"], scarf: "red" }),
  corin: P({ hair: "brown", style: "neat", eyes: "brown", outfit: { kind: "armor", color: "blue" }, cape: "blue" }),
  sigrun: P({ female: true, skin: "fair", hair: "silver", style: "long", eyes: "grey", outfit: { kind: "armor", color: "steel" }, cape: "blue", brows: "stern" }),
  maren: P({ female: true, skin: "tan", hair: "black", style: "long", eyes: "brown", outfit: { kind: "stripes", color: "blue" }, extra: ["bandana", "earring"], bandColor: "red", mouth: "smirk" }),
  edda: P({ female: true, hair: "dark", style: "bun", eyes: "green", outfit: { kind: "robe", color: "white", trim: "green" } }),
  halvard: P({ skin: "tan", hair: "grey", style: "short", eyes: "blue", age: "old", outfit: { kind: "tunic", color: "teal" }, beard: "full", extra: ["captain_hat", "earring"], mouth: "smile" }),
  ysolde: P({ female: true, skin: "pale", hair: "platinum", style: "ponytail", eyes: "grey", outfit: { kind: "leather", color: "black" }, brows: "stern" }),
  rashid: P({ skin: "brown", hair: "black", style: "short", eyes: "amber", outfit: { kind: "robe", color: "sand", trim: "red" }, beard: "full", extra: ["turban"], brows: "stern" }),
  caius: P({ skin: "fair", hair: "blond", style: "neat", eyes: "blue", outfit: { kind: "armor", color: "gold" }, cape: "purple", extra: ["circlet"] }),
  runa: P({ female: true, skin: "fair", hair: "auburn", style: "veil", hood: "grey", eyes: "grey", outfit: { kind: "robe", color: "grey", trim: "white" }, mouth: "smile" }),
  eskil: P({ skin: "fair", hair: "blond", style: "messy", eyes: "blue", outfit: { kind: "leather", color: "brown" }, beard: "stubble", extra: ["scarf"], scarf: "green" }),
  signe: P({ female: true, skin: "fair", hair: "blond", style: "ponytail", eyes: "blue", outfit: { kind: "armor", color: "steel" }, extra: ["scarf"], scarf: "green", mouth: "smile" }),
  torvald: P({ skin: "light", hair: "grey", style: "short", eyes: "grey", age: "old", outfit: { kind: "armor", color: "steel" }, beard: "full", cape: "red", brows: "stern" }),

  // Story characters and bosses (matched by speaker name).
  "king aldric": P({ skin: "fair", hair: "white", style: "short", eyes: "blue", age: "old", outfit: { kind: "robe", color: "red", trim: "gold" }, beard: "full", extra: ["crown"], closed: false }),
  "king edmar": P({ skin: "light", hair: "grey", style: "long", eyes: "grey", age: "old", outfit: { kind: "robe", color: "purple", trim: "gold" }, beard: "mustache", extra: ["crown"] }),
  malachar: P({ skin: "pale", hair: "black", style: "hood", hood: "black", eyes: "red", glow: "#e83030", outfit: { kind: "hooded", color: "black", trim: "purple" }, beard: "goatee", brows: "stern", mouth: "smirk", extra: ["circlet_dark"] }),
  veyra: P({ female: true, skin: "pale", hair: "dark", style: "long", eyes: "violet", outfit: { kind: "robe", color: "black", trim: "gold" }, mouth: "smirk", brows: "stern", extra: ["earring"] }),
  ostrom: P({ hair: "brown", style: "short", eyes: "grey", age: "old", outfit: { kind: "armor", color: "red" }, beard: "mustache", brows: "stern", mouth: "frown" }),
  quill: P({ skin: "pale", hair: "black", style: "neat", eyes: "green", outfit: { kind: "tunic", color: "green" }, beard: "goatee", mouth: "smirk" }),
  varg: P({ hair: "black", style: "messy", eyes: "dark", outfit: { kind: "bare", color: "brown" }, beard: "full", brows: "stern", mouth: "frown" }),
  hald: P({ hair: "brown", style: "short", eyes: "grey", outfit: { kind: "armor", color: "red" }, beard: "stubble", brows: "stern" }),
  grell: P({ skin: "tan", hair: "red", style: "messy", eyes: "dark", outfit: { kind: "stripes", color: "red" }, beard: "full", eyepatch: true, brows: "stern", mouth: "smirk" }),
  morwen: P({ female: true, skin: "pale", hair: "grey", style: "hood", hood: "grey", eyes: "violet", outfit: { kind: "hooded", color: "grey", trim: "purple" } }),
  corvane: P({ skin: "tan", hair: "grey", style: "short", eyes: "grey", age: "old", outfit: { kind: "armor", color: "black" }, beard: "full", extra: ["captain_hat"], hatColor: "black", brows: "stern" }),
  draven: P({ skin: "tan", hair: "black", style: "bald", eyes: "dark", outfit: { kind: "bare", color: "red" }, beard: "goatee", brows: "stern", scar: true, mouth: "frown" }),
  bakr: P({ skin: "brown", hair: "black", style: "short", eyes: "dark", outfit: { kind: "robe", color: "black", trim: "gold" }, beard: "goatee", extra: ["turban"], brows: "stern", mouth: "smirk" }),
  hanne: P({ female: true, skin: "tan", hair: "white", style: "bun", eyes: "brown", age: "old", outfit: { kind: "leather", color: "brown" }, mouth: "smile", extra: ["scarf"], scarf: "red" }),
  ottla: P({ female: true, skin: "tan", hair: "red", style: "braids", eyes: "green", outfit: { kind: "stripes", color: "red" }, extra: ["bandana", "earring"], bandColor: "black", brows: "stern", mouth: "smirk", scar: true }),
  hrolf: P({ hair: "red", style: "bald", eyes: "dark", outfit: { kind: "bare", color: "brown" }, beard: "full", brows: "stern", mouth: "frown" }),
  lothar: P({ skin: "pale", hair: "brown", style: "neat", eyes: "brown", outfit: { kind: "tunic", color: "black" }, beard: "goatee", mouth: "frown" }),
  brask: P({ hair: "dark", style: "hood", hood: "black", eyes: "dark", outfit: { kind: "leather", color: "black" }, scar: true, mouth: "smirk", brows: "stern" }),
  ulfar: P({ skin: "tan", hair: "blond", style: "messy", eyes: "grey", outfit: { kind: "bare", color: "brown" }, beard: "full", brows: "stern", mouth: "frown", extra: ["headband"], bandColor: "red" }),
  vesna: P({ female: true, skin: "pale", hair: "black", style: "hood", hood: "grey", eyes: "violet", glow: "#9a7ae8", outfit: { kind: "hooded", color: "grey", trim: "purple" }, mouth: "smirk" }),
  hakon: P({ hair: "black", style: "short", eyes: "dark", outfit: { kind: "armor", color: "black" }, beard: "mustache", brows: "stern", extra: ["helmet"] }),
  kessler: P({ hair: "grey", style: "neat", eyes: "grey", age: "old", outfit: { kind: "armor", color: "red" }, beard: "mustache", brows: "stern" }),

  // The Regent's Shadow (3.0).
  halla: P({ female: true, skin: "fair", hair: "auburn", style: "braids", eyes: "green", outfit: { kind: "leather", color: "green" }, extra: ["scarf"], scarf: "brown", mouth: "smirk" }),
  corra: P({ female: true, skin: "pale", hair: "silver", style: "veil", hood: "grey", eyes: "amber", outfit: { kind: "robe", color: "grey", trim: "white" } }),
  "brother dask": P({ hair: "brown", style: "bald", eyes: "dark", outfit: { kind: "hooded", color: "grey", trim: "purple" }, beard: "stubble", brows: "stern" }),
  "reeve holt": P({ hair: "red", style: "short", eyes: "grey", outfit: { kind: "armor", color: "steel" }, beard: "mustache", mouth: "frown" }),
  "captain ressa": P({ female: true, skin: "tan", hair: "dark", style: "ponytail", eyes: "brown", outfit: { kind: "armor", color: "black" }, extra: ["helmet"], plume: "red", brows: "stern" }),
  "mother ilsabet": P({ female: true, hair: "white", style: "veil", hood: "white", eyes: "grey", age: "old", outfit: { kind: "robe", color: "white", trim: "purple" }, mouth: "smirk" }),
  "abbot fenn": P({ hair: "white", style: "bald", eyes: "blue", age: "old", outfit: { kind: "robe", color: "brown", trim: "white" }, beard: "full", mouth: "smile" }),
  "sister mourne": P({ female: true, skin: "pale", hair: "black", style: "hood", hood: "black", eyes: "red", glow: "#c83030", outfit: { kind: "hooded", color: "black", trim: "purple" }, mouth: "frown" }),
  orvel: P({ skin: "pale", hair: "white", style: "long", eyes: "grey", glow: "#9ad8e8", age: "old", outfit: { kind: "hooded", color: "white", trim: "purple" }, beard: "full", beardColor: "white", extra: ["circlet_dark"], brows: "stern" }),
};

// Villagers and other one-line speakers: varied ordinary folk.
const FOLK = {
  villager: { hair: "brown", style: "short", outfit: { kind: "tunic", color: "brown" } },
  "old woman": { female: true, hair: "white", style: "bun", age: "old", outfit: { kind: "robe", color: "grey", trim: "white" }, mouth: "smile" },
  "old man": { hair: "white", style: "bald", age: "old", beard: "full", outfit: { kind: "tunic", color: "green" } },
  girl: { female: true, skin: "fair", hair: "blond", style: "braids", outfit: { kind: "tunic", color: "red" }, mouth: "smile" },
  boy: { hair: "auburn", style: "messy", outfit: { kind: "tunic", color: "blue" }, mouth: "smile" },
  farmer: { skin: "tan", hair: "brown", style: "messy", beard: "stubble", outfit: { kind: "leather", color: "brown" } },
  "old soldier": { hair: "grey", style: "short", age: "old", beard: "mustache", outfit: { kind: "armor", color: "brown" }, scar: true },
  baker: { female: true, hair: "auburn", style: "bun", outfit: { kind: "tunic", color: "white" }, mouth: "smile" },
  smith: { skin: "tan", hair: "black", style: "bald", beard: "full", outfit: { kind: "bare", color: "brown" } },
  dockhand: { skin: "tan", hair: "brown", style: "messy", outfit: { kind: "stripes", color: "blue" }, extra: ["bandana"], bandColor: "blue" },
  innkeeper: { hair: "red", style: "short", beard: "mustache", outfit: { kind: "tunic", color: "green" }, mouth: "smile" },
  "net-mender": { female: true, skin: "tan", hair: "grey", style: "bun", age: "old", outfit: { kind: "leather", color: "teal" } },
  harbourmaster: { hair: "grey", style: "neat", beard: "full", outfit: { kind: "tunic", color: "teal" }, extra: ["captain_hat"], hatColor: "teal" },
  "harbour clerk": { skin: "fair", hair: "brown", style: "neat", outfit: { kind: "tunic", color: "grey" } },
  fishwife: { female: true, hair: "red", style: "long", outfit: { kind: "stripes", color: "teal" }, extra: ["bandana"], bandColor: "teal", mouth: "smile" },
  "retired captain": { hair: "white", style: "short", age: "old", beard: "full", eyepatch: true, outfit: { kind: "tunic", color: "blue" }, extra: ["captain_hat"], hatColor: "blue" },
  locksmith: { hair: "dark", style: "short", beard: "goatee", outfit: { kind: "leather", color: "black" }, mouth: "smirk" },
  servant: { female: true, hair: "brown", style: "bun", outfit: { kind: "robe", color: "black", trim: "white" } },
  fisherman: { skin: "tan", hair: "blond", style: "messy", beard: "stubble", outfit: { kind: "stripes", color: "red" } },
  "old sailor": { skin: "tan", hair: "grey", style: "bald", age: "old", beard: "full", outfit: { kind: "stripes", color: "blue" }, extra: ["earring"] },
  guard: { hair: "brown", style: "short", outfit: { kind: "armor", color: "blue" }, extra: ["helmet"] },
  healer: { female: true, hair: "dark", style: "veil", hood: "white", outfit: { kind: "robe", color: "white", trim: "green" }, mouth: "smile" },
  pilgrim: { hair: "grey", style: "hood", hood: "brown", outfit: { kind: "hooded", color: "brown", trim: "white" }, beard: "stubble" },
  woodcutter: { skin: "tan", hair: "blond", style: "short", beard: "full", outfit: { kind: "leather", color: "green" } },
  ferryman: { hair: "black", style: "messy", age: "old", beard: "mustache", outfit: { kind: "stripes", color: "teal" } },
  novice: { female: true, skin: "fair", hair: "brown", style: "veil", hood: "grey", outfit: { kind: "robe", color: "grey", trim: "white" } },
  "old hunter": { hair: "grey", style: "short", age: "old", beard: "full", outfit: { kind: "leather", color: "brown" }, scar: true },
  // The Lost Lanterns (3.6): a woodcutter's children, lost in the Lantern Wood.
  pim: { hair: "brown", style: "messy", outfit: { kind: "tunic", color: "green" }, mouth: "smile" },
  tilde: { female: true, skin: "fair", hair: "red", style: "braids", outfit: { kind: "tunic", color: "teal" } },
  // Before the Throne (4.0): the Northwatch, twenty years before the first campaign.
  ansa: { female: true, skin: "tan", hair: "black", style: "long", outfit: { kind: "armor", color: "blue" }, scar: true },
  tobin: { hair: "auburn", style: "short", outfit: { kind: "armor", color: "green" }, mouth: "smile" },
  mira: { female: true, skin: "fair", hair: "blond", style: "long", outfit: { kind: "leather", color: "green" } },
  gunnar: { skin: "fair", hair: "red", style: "short", beard: "full", outfit: { kind: "armor", color: "brown" }, extra: ["helmet"] },
  sefa: { female: true, skin: "tan", hair: "brown", style: "veil", hood: "white", outfit: { kind: "robe", color: "white", trim: "blue" }, mouth: "smile" },
  kell: { hair: "black", style: "messy", outfit: { kind: "leather", color: "black" }, mouth: "smirk" },
  oda: { female: true, skin: "fair", hair: "grey", style: "bun", outfit: { kind: "robe", color: "red", trim: "white" } },
  brannoc: { skin: "tan", hair: "brown", style: "messy", beard: "full", outfit: { kind: "bare", color: "brown" } },
  // The Serpent Seal (5.0): Prince Caius's company, and those they meet.
  maelis: { female: true, skin: "fair", hair: "grey", style: "short", outfit: { kind: "armor", color: "purple" }, scar: true, brows: "stern" },
  doran: { skin: "tan", hair: "black", style: "bald", beard: "full", outfit: { kind: "leather", color: "brown" }, mouth: "smirk" },
  hessa: { female: true, skin: "light", hair: "blond", style: "ponytail", outfit: { kind: "tunic", color: "purple" }, mouth: "smile" },
  ilka: { female: true, skin: "brown", hair: "black", style: "veil", hood: "white", outfit: { kind: "robe", color: "white", trim: "purple" } },
  tamsin: { female: true, skin: "brown", hair: "black", style: "braids", outfit: { kind: "robe", color: "sand", trim: "teal" }, extra: ["headband"], bandColor: "teal", brows: "stern" },
  oren: { skin: "fair", hair: "auburn", style: "neat", outfit: { kind: "robe", color: "red", trim: "gold" }, beard: "goatee" },
  vash: { skin: "pale", hair: "dark", style: "hood", hood: "grey", outfit: { kind: "hooded", color: "grey", trim: "purple" }, brows: "stern" },
  sabr: { skin: "tan", hair: "black", style: "short", beard: "full", outfit: { kind: "leather", color: "red" }, extra: ["bandana"], bandColor: "red", scar: true, mouth: "smirk" },
  "brother cindel": { hair: "red", style: "hood", hood: "grey", outfit: { kind: "hooded", color: "grey", trim: "red" }, mouth: "smirk", brows: "stern" },
  mott: { skin: "tan", hair: "grey", style: "messy", beard: "stubble", eyepatch: true, outfit: { kind: "stripes", color: "black" }, extra: ["captain_hat"], hatColor: "black" },
  fenn: { female: true, skin: "light", hair: "auburn", style: "hood", hood: "black", outfit: { kind: "leather", color: "black" }, mouth: "smirk" },
  "captain lorne": { hair: "brown", style: "short", beard: "mustache", outfit: { kind: "armor", color: "blue" }, extra: ["helmet"], brows: "stern" },
  herald: { skin: "pale", hair: "grey", style: "hood", hood: "black", outfit: { kind: "hooded", color: "black", trim: "purple" } },
};
for (const [name, o] of Object.entries(FOLK)) CHARACTERS[name] = P(o);

export function portraits() {
  return Object.fromEntries(Object.entries(CHARACTERS).map(([id, spec]) => [id, portrait(spec)]));
}

/** Each character's faces, as a strip in FACES order (portraits/<name>.faces.png). */
export function portraitFaces() {
  return Object.fromEntries(
    Object.entries(CHARACTERS).map(([id, spec]) => {
      const strip = new Canvas(W * FACES.length, H);
      FACES.forEach((face, i) => strip.draw(portrait(withFace(spec, face)), i * W, 0));
      return [`${id}.faces`, strip];
    }),
  );
}
