// Map sprites, 16×16, facing right (enemies are mirrored to face left). Each class is
// assembled from parts — body, head, headgear, mount, weapon — drawn as small pixel grids,
// recoloured per faction and outlined. Frame 2 of the idle animation bobs the upper body.
//
// Rows 14–15 are left free: the game draws the HP bar there.

import { Canvas } from "./canvas.mjs";

const OUTLINE = "#1c1424";

export const FACTIONS = {
  player: { 1: "#1f3f8f", 2: "#3468d4", 3: "#78a6f4" },
  enemy: { 1: "#7f1f22", 2: "#c8383a", 3: "#f2806e" },
  ally: { 1: "#1d6b2c", 2: "#35a846", 3: "#86d77a" },
};

const BASE = {
  S: "#f4c69a", s: "#d4986c", E: "#2a1c2c",
  M: "#d8dce8", m: "#9096ac", W: "#9a6232", w: "#62381a",
  G: "#f0c43c", g: "#b88a1e", C: "#f2eee2", c: "#c4bca8",
  B: "#8a5430", b: "#583420", R: "#d8483c", r: "#9a2c28",
  N: "#b07a4a", n: "#7a5030", P: "#f4f4fa", p: "#b8bcd0",
  D: "#3a3048", d: "#262034", K: "#6a6a7a", Y: "#e8d6a0", y: "#bca86e",
  V: "#7a6a9a", v: "#4e4268",
};

// --- parts --------------------------------------------------------------------------
// Every part is [x, y, rows]; letters 1/2/3 are the faction colours, H/h the hair colours.

const FACE = [4, 1, [
  "..HHHH.",
  ".HHHHHH",
  "HHHHSSS",
  "HHHSSES",
  ".HHSSSs",
  "..sSSS.",
]];
const FACE_LONG = [3, 1, [
  "...HHHH.",
  "..HHHHHH",
  ".HHHHSSS",
  "HHHHSSES",
  "HHHHSSSs",
  "HHH.sSS.",
  "HH......",
]];
const FACE_SPIKY = [4, 0, [
  ".H.H.H.",
  "HHHHHHH",
  ".HHHHHH",
  "HHHHSSS",
  "HHHSSES",
  ".HHSSSs",
  "..sSSS.",
]];
const FACE_BEARD = [4, 1, [
  "..HHHH.",
  ".HHHHHH",
  "HHHHSSS",
  "HHHSSES",
  ".HHhhhh",
  "..hhhh.",
]];

const HELMET = [4, 0, [
  "...2...",
  "..MMMM.",
  ".MMMMMM",
  "MMMmmmm",
  "MmmSSES",
  ".mMSSSs",
  "..sSSS.",
]];
const HELMET_BIG = [3, 0, [
  "...22...",
  "..MMMMM.",
  ".MMMMMMM",
  "MMMMmmmm",
  "MMMmSSES",
  "MMMmSSSm",
  ".mmmmmm.",
]];
const HOOD = [4, 1, [
  "..1111.",
  ".111111",
  "1111SSS",
  "111SSES",
  "1111SSs",
  ".111SS.",
]];
const HOOD_DARK = [4, 1, [
  "..DDDD.",
  ".DDDDDD",
  "DDDDDsS",
  "DDDDsES",
  "DDDDsSs",
  ".DDDDd.",
]];
const HAT_MAGE = [3, -1, [
  "......2.",
  ".....22.",
  "....222.",
  "...2222.",
  ".2222222",
]];
const MITRE = [5, -1, [
  "..G..",
  ".CGC.",
  ".CGC.",
  "CCGCC",
]];
const BANDANA = [4, 1, [
  "..RRRR.",
  "rRRRRRR",
]];
const HEADBAND = [4, 2, ["1111111"]];
const CIRCLET = [5, 2, ["GGGGGG"]];
const TURBAN = [4, 0, [
  "..CCCC.",
  ".CCcCCC",
  "CCCCCcC",
]];
const CAPTAIN_HAT = [3, 0, [
  "..1111..",
  ".111G111",
  "11111111",
]];
const HORNS = [3, 0, ["C......C", "C......C"]];

// Bodies (rows 7–13).
const TUNIC = [4, 7, [
  ".22222.",
  "S23332S",
  ".22222.",
  ".1BBB1.",
  ".11.11.",
  ".bb.bb.",
  "bbb.bbb",
]];
const VEST = [4, 7, [
  ".SBBBS.",
  "SSBBBSS",
  ".SBBBS.",
  ".bRRRb.",
  ".22.22.",
  ".22.22.",
  "bbb.bbb",
]];
const ARMOR = [3, 7, [
  ".MMMMMM.",
  "MM2222MM",
  "Mm2332mM",
  ".mMMMMm.",
  ".MMm.MM.",
  ".mm..mm.",
  "mmm..mmm",
]];
const ROBE = [4, 7, [
  ".22222.",
  "S23332S",
  ".22322.",
  ".22322.",
  "222322.",
  "2222222",
  "1111111",
]];
const ROBE_WHITE = [4, 7, [
  ".CCCCC.",
  "SC222CS",
  ".CC2CC.",
  ".CC2CC.",
  "cCC2CC.",
  "cCCCCCC",
  "ccccccc",
]];
const ROBE_DARK = [4, 7, [
  ".DDDDD.",
  "sD222Ds",
  ".DD2DD.",
  ".DDDDD.",
  "DDDDDD.",
  "DDDDDDD",
  "ddddddd",
]];
const MONK = [4, 7, [
  ".CCCCC.",
  "SC2C2CS",
  ".CC2CC.",
  ".2222C.",
  ".CCCCC.",
  "cCCCCCC",
  "bbb.bbb",
]];
const STRIPES = [4, 7, [
  ".C2C2C.",
  "SC2C2CS",
  ".C2C2C.",
  ".bBBBb.",
  ".11.11.",
  ".11.11.",
  "bbb.bbb",
]];
const LEATHER = [4, 7, [
  ".11111.",
  "S12221S",
  ".11111.",
  ".bBBBb.",
  ".11.11.",
  ".bb.bb.",
  "bbb.bbb",
]];
const MAIL = [4, 7, [
  ".MMMMM.",
  "SM222MS",
  ".M222M.",
  ".bBBBb.",
  ".22.22.",
  ".mm.mm.",
  "mmm.mmm",
]];

const CAPE = [2, 7, [
  ".11",
  "111",
  "111",
  "111",
  "11.",
]];
const CAPE_GOLD = [1, 7, [
  "..G1",
  ".G11",
  "G111",
  "G111",
  "G11.",
  "G1..",
]];
const QUIVER = [2, 6, ["..W", ".WB", ".BB", ".BB"]];
const GOLD_TRIM = [4, 7, [".GGGGG."]];

// Mounts (the rider's legs are hidden behind the animal).
const HORSE = [0, 5, [
  "............nN..",
  "...........nNNNN",
  "...........NNNEN",
  "..........NNNNNN",
  ".nNNNNNNNNNNN...",
  "nNNNNNNNNNNNN...",
  "n.nNNNNNNNNNn...",
  "..NN.N....NN.N..",
  "..N..N....N...N.",
]];
const HORSE_SAND = HORSE; // recoloured by the class (Y/y instead of N/n)
const PEGASUS = [0, 5, [
  "............pP..",
  "...........pPPPP",
  "...........PPPEP",
  "..........PPPPPP",
  ".pPPPPPPPPPPP...",
  "pPPPPPPPPPPPP...",
  "p.pPPPPPPPPPp...",
  "..PP.P....PP.P..",
  "..P..P....P...P.",
]];
const WINGS_UP = [0, 1, [
  ".C.....",
  "CCC....",
  "CCCC...",
  ".CCCC..",
  "..CCCC.",
  "...cc..",
]];
// A drake: a slate-violet wyvern, longer in the neck, with a tail and leathery wings.
const DRAKE = [0, 5, [
  "...........vVV..",
  "..........vVVVVV",
  "..........VVVVEV",
  ".........VVVV...",
  "..vVVVVVVVVVV...",
  "vVVVVVVVVVVVV...",
  "v..VVVVVVVVVv...",
  "...VV.V...VV.V..",
  "...V..V...V...V.",
]];
const DRAKE_WINGS = [0, 1, [
  ".v.....",
  "vVv....",
  "VVVv...",
  ".VVVv..",
  "..VVVv.",
  "...vv..",
]];
const SADDLE = [4, 9, ["BBBBB"]];
const RIDER_LEGS = [6, 9, ["11", "1b", "b."]];

// Weapons, held in the front hand (around x 10–11, y 8).
const WEAPONS = {
  sword: [10, 2, [
    "..M",
    "..M",
    "..M",
    "..M",
    "..M",
    ".GGG",
    "..B",
  ]],
  lance: [11, 0, [
    ".M",
    "MMM",
    ".M",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
  ]],
  axe: [10, 3, [
    "..MMM",
    "..WMm",
    "..WM.",
    "..W..",
    "..W..",
    "..W..",
    "..W..",
  ]],
  bow: [11, 3, [
    ".W",
    "CWW",
    "C.W",
    "C.W",
    "C.W",
    "CWW",
    ".W",
  ]],
  staff: [11, 0, [
    "GG",
    "GG",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
    ".W",
  ]],
  tome: [10, 8, ["RRR", "RGR", "rrr"]],
  dark: [10, 8, ["DDD", "D3D", "ddd"]],
  light: [10, 8, ["CCC", "CGC", "ccc"]],
};

// --- classes --------------------------------------------------------------------------

const hair = (H, h) => ({ H, h });
const BROWN = hair("#7a4a24", "#4e2c14");
const BLACK = hair("#3a3040", "#221c28");
const BLOND = hair("#e8c050", "#b08a28");
const RED = hair("#c0502c", "#80301a");
const GREY = hair("#a8a8b4", "#787884");
const BLUEH = hair("#3a5ab0", "#24387a");

/** Class id → parts, drawn back to front. */
const CLASSES = {
  lord: { hair: BLUEH, parts: [CAPE, TUNIC, FACE], weapon: "sword" },
  great_lord: { hair: BLUEH, parts: [CAPE_GOLD, TUNIC, GOLD_TRIM, FACE, CIRCLET], weapon: "sword" },
  cavalier: { hair: BROWN, mount: HORSE, parts: [MAIL, FACE], weapon: "lance" },
  paladin: { hair: BROWN, mount: HORSE, parts: [CAPE_GOLD, ARMOR, HELMET], weapon: "lance" },
  pegasus: { hair: RED, mount: PEGASUS, parts: [TUNIC, FACE_LONG], weapon: "lance" },
  falcon_knight: { hair: RED, mount: PEGASUS, parts: [WINGS_UP, MAIL, GOLD_TRIM, FACE_LONG], weapon: "sword" },
  archer: { hair: BROWN, parts: [QUIVER, LEATHER, FACE], weapon: "bow" },
  sniper: { hair: BROWN, parts: [QUIVER, CAPE, LEATHER, GOLD_TRIM, HOOD], weapon: "bow" },
  fighter: { hair: BROWN, parts: [VEST, FACE, HEADBAND], weapon: "axe" },
  warrior: { hair: BROWN, parts: [QUIVER, VEST, GOLD_TRIM, FACE_BEARD, HEADBAND], weapon: "axe" },
  brigand: { hair: BLACK, parts: [VEST, FACE_BEARD, HORNS], weapon: "axe", skinOnly: true },
  soldier: { hair: BROWN, parts: [MAIL, HELMET], weapon: "lance" },
  knight: { hair: BROWN, parts: [ARMOR, HELMET_BIG], weapon: "lance" },
  general: { hair: BROWN, parts: [CAPE_GOLD, ARMOR, GOLD_TRIM, HELMET_BIG], weapon: "axe" },
  mage: { hair: BLOND, parts: [ROBE, FACE, HAT_MAGE], weapon: "tome" },
  sage: { hair: GREY, parts: [CAPE_GOLD, ROBE, GOLD_TRIM, FACE_BEARD, HAT_MAGE], weapon: "staff", battleWeapon: "tome" },
  cleric: { hair: BLOND, parts: [ROBE_WHITE, FACE_LONG], weapon: "staff" },
  bishop: { hair: GREY, parts: [CAPE, ROBE_WHITE, GOLD_TRIM, FACE, MITRE], weapon: "light" },
  monk: { hair: BLACK, parts: [MONK, FACE], weapon: "light" },
  mercenary: { hair: RED, parts: [LEATHER, FACE_SPIKY, HEADBAND], weapon: "sword" },
  hero: { hair: RED, parts: [CAPE, MAIL, GOLD_TRIM, FACE_SPIKY], weapon: "sword" },
  thief: { hair: BROWN, parts: [LEATHER, HOOD], weapon: "sword" },
  rogue: { hair: BROWN, parts: [CAPE, LEATHER, GOLD_TRIM, HOOD], weapon: "sword" },
  shaman: { hair: BLACK, parts: [ROBE_DARK, HOOD_DARK], weapon: "dark" },
  druid: { hair: BLACK, parts: [CAPE_GOLD, ROBE_DARK, GOLD_TRIM, HOOD_DARK], weapon: "staff", battleWeapon: "dark" },
  pirate: { hair: BLACK, parts: [STRIPES, FACE, BANDANA], weapon: "axe" },
  corsair: { hair: BLACK, parts: [CAPE, STRIPES, FACE_BEARD, CAPTAIN_HAT], weapon: "axe" },
  nomad: { hair: BLACK, mount: HORSE_SAND, sand: true, parts: [LEATHER, FACE, TURBAN], weapon: "bow" },
  nomad_trooper: { hair: BLACK, mount: HORSE_SAND, sand: true, parts: [CAPE, MAIL, GOLD_TRIM, FACE, TURBAN], weapon: "sword" },
  // Second promotions (1.4).
  great_knight: { hair: BROWN, mount: HORSE, parts: [CAPE, ARMOR, HELMET_BIG], weapon: "axe" },
  drake_knight: { hair: RED, mount: DRAKE, parts: [ARMOR, HELMET], weapon: "axe" },
  ranger: { hair: BROWN, parts: [QUIVER, CAPE, LEATHER, FACE, HEADBAND], weapon: "bow" },
  mage_knight: { hair: BLOND, mount: HORSE, parts: [CAPE, ROBE, FACE, HAT_MAGE], weapon: "tome" },
  templar: { hair: BLOND, mount: HORSE, parts: [CAPE_GOLD, ROBE_WHITE, FACE_LONG], weapon: "staff", battleWeapon: "light" },
  blademaster: { hair: RED, parts: [CAPE, LEATHER, GOLD_TRIM, FACE_SPIKY, HEADBAND], weapon: "sword" },
  nightblade: { hair: BLACK, parts: [CAPE, ROBE_DARK, HOOD_DARK], weapon: "sword" },
  warlock: { hair: BLACK, parts: [CAPE, ROBE_DARK, GOLD_TRIM, FACE_BEARD, HAT_MAGE], weapon: "dark" },
  reaver: { hair: RED, parts: [CAPE, VEST, FACE_BEARD, BANDANA], weapon: "axe" },
};

const MOUNT_RIDER_SHIFT = -1; // riders sit higher on a horse

// Battle poses (the close-up battle screen): each weapon wound up, then striking. Positions
// are in the 16×16 sprite's coordinates; battle frames have room around it (see BATTLE).
const POSES = {
  sword: {
    windup: [6, -2, [
      "M.....",
      ".M....",
      "..M...",
      "...M..",
      "....M.",
      "...GGG",
      ".....B",
    ]],
    strike: [8, 6, [
      ".G.........",
      "BGMMMMMMMMM",
      ".G.........",
    ]],
  },
  lance: {
    windup: [-2, 7, [
      "............M..",
      "WWWWWWWWWWWMMMM",
      "............M..",
    ]],
    strike: [4, 7, [
      "............M..",
      "WWWWWWWWWWWMMMM",
      "............M..",
    ]],
  },
  axe: {
    windup: [6, -3, [
      "MMM...",
      "mMW...",
      ".MW...",
      "...W..",
      "....W.",
      ".....W",
      ".....W",
    ]],
    strike: [10, 7, [
      "WWWWWWMM",
      "......MM",
      "......Mm",
      "......M.",
    ]],
  },
  bow: {
    windup: [7, 3, [
      "....W",
      "...WW",
      "..C.W",
      "MMMMMMW",
      "..C.W",
      "...WW",
      "....W",
    ]],
    strike: [12, 3, [
      ".W",
      "CWW",
      "C.W",
      "C.W",
      "C.W",
      "CWW",
      ".W",
    ]],
  },
  staff: {
    windup: [11, -3, [
      "GG", "GG", ".W", ".W", ".W", ".W", ".W", ".W", ".W", ".W", ".W", ".W", ".W",
    ]],
    strike: [6, 7, [
      "WWWWWWWWWWGG",
      "..........GG",
    ]],
  },
  // Tomes are raised, then held out with the spell glowing over the open pages.
  tome: { windup: [10, 4, ["RRR", "RGR", "rrr"]], strike: [12, 5, [".Y.Y.", "..Y..", "RRR..", "RGR..", "rrr.."]] },
  dark: { windup: [10, 4, ["DDD", "D3D", "ddd"]], strike: [12, 5, [".3.3.", "..3..", "DDD..", "D3D..", "ddd.."]] },
  light: { windup: [10, 4, ["CCC", "CGC", "ccc"]], strike: [12, 5, [".G.G.", "..G..", "CCC..", "CGC..", "ccc.."]] },
};

/** Battle frames: the 16×16 figure drawn at (BATTLE.x, BATTLE.y) in a BATTLE.w×BATTLE.h frame. */
export const BATTLE = { w: 24, h: 20, x: 4, y: 4 };

function draw(c, [x, y, rows], pal, dy = 0, dx = 0) {
  c.grid(x + dx, y + dy, rows, pal);
}

/**
 * One frame of a class in a faction's colours, facing right. `bob` lifts the upper body by 1.
 * `pose` (battle frames) holds the weapon wound up or striking, leaning back or forward.
 */
function frame(spec, faction, bob, pose = null) {
  const pal = { ...BASE, ...FACTIONS[faction], ...spec.hair };
  if (spec.sand) Object.assign(pal, { N: BASE.Y, n: BASE.y });
  const c = pose ? new Canvas(BATTLE.w, BATTLE.h) : new Canvas(16, 16);
  const ox = pose ? BATTLE.x : 0;
  const oy = pose ? BATTLE.y : 0;
  const lean = pose === "windup" ? -1 : pose === "strike" ? 1 : 0;
  const draw = (cv, part, pl, dy = 0, dx = 0) => cv.grid(part[0] + dx + ox, part[1] + dy + oy, part[2], pl);
  const mounted = Boolean(spec.mount);
  const riderDy = (mounted ? MOUNT_RIDER_SHIFT : 0) + (bob ? 1 : 0);
  if (mounted) {
    if (spec.mount === PEGASUS) draw(c, WINGS_UP, pal, bob ? 1 : 0);
    if (spec.mount === DRAKE) draw(c, DRAKE_WINGS, pal, bob ? 1 : 0);
    draw(c, spec.mount, pal, 0);
    draw(c, SADDLE, pal, 0);
    // The rider: upper body only (first 3 body rows), legs over the flank.
    for (const part of spec.parts) {
      const [x, y, rows] = part;
      const keep = y >= 7 ? rows.slice(0, 3) : rows;
      draw(c, [x, y, keep], pal, riderDy, lean);
    }
    draw(c, RIDER_LEGS, pal, riderDy);
  } else {
    for (const part of spec.parts) {
      const [x, y, rows] = part;
      if (y >= 7 && rows.length > 4) {
        // Body: the legs (last 3 rows) stay planted while the upper body bobs.
        draw(c, [x, y, rows.slice(0, rows.length - 3)], pal, riderDy, lean);
        draw(c, [x, y + rows.length - 3, rows.slice(-3)], pal, 0);
      } else {
        draw(c, part, pal, riderDy, lean);
      }
    }
  }
  // Battle poses use the weapon the class fights with (Sages and Druids carry a staff on the
  // map but cast from a tome).
  const kind = pose ? (spec.battleWeapon ?? spec.weapon) : spec.weapon;
  const weapon = pose ? POSES[kind][pose] ?? WEAPONS[kind] : WEAPONS[kind];
  draw(c, weapon, pal, riderDy, pose ? lean : 0);
  c.outline(OUTLINE);
  // Keep rows 14–15 clear for the HP bar (map sprites only).
  if (!pose) c.rect(0, 14, 16, 2, null);
  return c;
}

/** Battle-screen strips (3 frames of BATTLE.w×BATTLE.h: ready, wind-up, strike); enemies face left. */
export function battleSprites() {
  const out = {};
  for (const [id, spec] of Object.entries(CLASSES)) {
    for (const faction of Object.keys(FACTIONS)) {
      const strip = new Canvas(BATTLE.w * 3, BATTLE.h);
      ["ready", "windup", "strike"].forEach((pose, i) => strip.draw(frame(spec, faction, false, pose), i * BATTLE.w, 0, { flip: faction === "enemy" }));
      out[`${id}_${faction}`] = strip;
    }
  }
  return out;
}

/** A 2-frame idle strip (32×16) for each class and faction; enemies face left. */
export function unitSprites() {
  const out = {};
  for (const [id, spec] of Object.entries(CLASSES)) {
    for (const faction of Object.keys(FACTIONS)) {
      const strip = new Canvas(32, 16);
      [false, true].forEach((bob, i) => strip.draw(frame(spec, faction, bob), i * 16, 0, { flip: faction === "enemy" }));
      out[`${id}_${faction}`] = strip;
    }
  }
  return out;
}

export const CLASS_IDS = Object.keys(CLASSES);
