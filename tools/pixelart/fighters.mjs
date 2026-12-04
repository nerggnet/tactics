// Battle-screen fighters (2.1): a jointed "paper doll" drawn pixel for pixel at the game's own
// resolution (240×160), posed frame by frame for every weapon a class fights with.
//
// A figure is built from parts (torso, two-part arms and legs, head, hair, headgear, cape,
// mount, weapon). Each part is a mask filled from a three-tone ramp and shaded as if lit from
// the top left; parts drawn over others get an inner outline, and the whole figure an outer
// one. Poses are joint angles, so one set of keyframes animates every class.
//
// Sheets are drawn in the player's colours, facing right; the game recolours the faction ramp
// for enemies and allies and mirrors enemies (src/presentation/battle/fighterArt.ts).

import { Canvas } from "./canvas.mjs";

export const FW = 96;
export const FH = 80;
/** Where a fighter's feet (or its mount's hooves) touch the ground, in frame pixels. */
export const FEET = { x: 34, y: 76 };

const OUTLINE = "#1c1424";
const INNER = "#2a1e30";

// --- colour ramps: [shadow, base, light] ------------------------------------------------

export const FACTION_RAMP = {
  player: ["#1f3f8f", "#3468d4", "#78a6f4"],
  enemy: ["#7f1f22", "#c8383a", "#f2806e"],
  ally: ["#1d6b2c", "#35a846", "#86d77a"],
};

const R = {
  team: FACTION_RAMP.player,
  skin: ["#d4986c", "#f4c69a", "#ffe2c4"],
  metal: ["#7a8098", "#b8bccc", "#eef0f6"],
  dark: ["#262034", "#3a3048", "#5a4a6a"],
  leather: ["#583420", "#8a5430", "#b07a4a"],
  wood: ["#62381a", "#9a6232", "#c4925a"],
  gold: ["#a07818", "#f0c43c", "#fff2a8"],
  white: ["#b4ac98", "#f2eee2", "#ffffff"],
  red: ["#80241e", "#c8443a", "#f0806a"],
  tan: ["#a88a50", "#e8d6a0", "#fff4cc"],
  horse: ["#6a4024", "#9a6232", "#c08a52"],
  sandhorse: ["#a88a50", "#d8c08a", "#f4e4b4"],
  pegasus: ["#a8b0c8", "#eef0fa", "#ffffff"],
  drake: ["#3a3850", "#5a5878", "#8a88a8"],
  mane: ["#2a1a14", "#4a3024", "#6a4a34"],
  boot: ["#2a1c18", "#4a3020", "#6a4a34"],
  eye: ["#2a1c2c", "#2a1c2c", "#2a1c2c"],
};
const hairRamp = (base, shade) => [shade, base, lighten(base)];
const HAIR = {
  brown: hairRamp("#7a4a24", "#4e2c14"),
  black: hairRamp("#3a3040", "#221c28"),
  blond: hairRamp("#e8c050", "#b08a28"),
  red: hairRamp("#c0502c", "#80301a"),
  grey: hairRamp("#a8a8b4", "#787884"),
  blue: hairRamp("#3a5ab0", "#24387a"),
};
function lighten(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.min(255, Math.round(v + (255 - v) * 0.35)));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

// --- masks ---------------------------------------------------------------------------------

/** A set of pixels, built from shapes. */
class Mask {
  constructor() {
    this.px = new Set();
  }
  add(x, y) {
    if (x >= 0 && y >= 0 && x < FW && y < FH) this.px.add(y * FW + x);
    return this;
  }
  has(x, y) {
    return x >= 0 && y >= 0 && x < FW && y < FH && this.px.has(y * FW + x);
  }
  /** A tapered capsule from (x1, y1) to (x2, y2), radius r1 at the start and r2 at the end. */
  capsule(x1, y1, x2, y2, r1, r2 = r1) {
    const minX = Math.floor(Math.min(x1, x2) - Math.max(r1, r2) - 1);
    const maxX = Math.ceil(Math.max(x1, x2) + Math.max(r1, r2) + 1);
    const minY = Math.floor(Math.min(y1, y2) - Math.max(r1, r2) - 1);
    const maxY = Math.ceil(Math.max(y1, y2) + Math.max(r1, r2) + 1);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
        const cx = x1 + dx * t;
        const cy = y1 + dy * t;
        const r = r1 + (r2 - r1) * t;
        if ((px - cx) ** 2 + (py - cy) ** 2 <= r * r) this.add(x, y);
      }
    return this;
  }
  ellipse(cx, cy, rx, ry) {
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++)
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.add(x, y);
      }
    return this;
  }
  /** A filled polygon: points [[x, y], …]. */
  poly(points) {
    const ys = points.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
      const py = y + 0.5;
      const xs = [];
      for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        if ((ay <= py && by > py) || (by <= py && ay > py)) xs.push(ax + ((py - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.round(xs[i]); x < Math.round(xs[i + 1]); x++) this.add(x, y);
    }
    return this;
  }
  rect(x, y, w, h) {
    for (let j = Math.round(y); j < Math.round(y + h); j++) for (let i = Math.round(x); i < Math.round(x + w); i++) this.add(i, j);
    return this;
  }
  /** Removes pixels that are in `other`. */
  minus(other) {
    for (const p of other.px) this.px.delete(p);
    return this;
  }
}

/** Draws masks onto a canvas, back to front, shading each and outlining where it overlaps. */
class Painter {
  constructor() {
    this.c = new Canvas(FW, FH);
  }
  /**
   * Fills `mask` from `ramp`, lit from the top left. `outline` draws a 1-pixel inner line where
   * the part overlaps what is already there; `flat` skips the shading (small details).
   */
  part(mask, ramp, { outline = true, flat = false, shade = 0 } = {}) {
    if (outline) {
      for (const p of mask.px) {
        const x = p % FW;
        const y = Math.floor(p / FW);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (!mask.has(nx, ny) && this.c.opaque(nx, ny)) this.c.set(nx, ny, INNER);
        }
      }
    }
    // `shade` 1 draws the part one step darker (the far arm and leg).
    const tone = (i) => ramp[Math.max(0, i - shade)];
    for (const p of mask.px) {
      const x = p % FW;
      const y = Math.floor(p / FW);
      let color = tone(1);
      if (!flat) {
        const lit = !mask.has(x, y - 1) || !mask.has(x - 1, y);
        const dim = !mask.has(x, y + 1) || !mask.has(x + 1, y + 1);
        if (dim) color = tone(0);
        else if (lit) color = tone(2);
      }
      this.c.set(x, y, color);
    }
    return this;
  }
  /** Single pixels in a colour (eyes, trims). */
  dots(points, color) {
    for (const [x, y] of points) this.c.set(Math.round(x), Math.round(y), color);
    return this;
  }
  finish() {
    this.c.outline(OUTLINE);
    return this.c;
  }
}

// --- the skeleton --------------------------------------------------------------------------

const rad = (deg) => (deg * Math.PI) / 180;
/** A point `len` from (x, y) at angle `deg` (0 = straight down, 90 = forward, 180 = up). */
const along = (x, y, deg, len) => [x + Math.sin(rad(deg)) * len, y + Math.cos(rad(deg)) * len];

/** Proportions by build. */
const BUILDS = {
  slim: { torso: 16, shoulder: 5.4, waist: 4.4, arm: 9, fore: 8.5, armR: 2.5, thigh: 11, shin: 11, legR: 3, head: 7 },
  medium: { torso: 17, shoulder: 6.4, waist: 5, arm: 9.5, fore: 9, armR: 2.9, thigh: 11, shin: 11, legR: 3.4, head: 7.2 },
  heavy: { torso: 17, shoulder: 7.8, waist: 6.4, arm: 9.5, fore: 9, armR: 3.5, thigh: 10.5, shin: 10.5, legR: 4, head: 7.2 },
};

/**
 * Joint positions for a pose. Angles are absolute (see `along`): `lean` tilts the torso
 * forward; arms and legs are [upper, lower] for the front (near) and back (far) limb.
 */
function skeleton(b, pose, base) {
  const hip = [base.x + (pose.dx ?? 0), base.y + (pose.dy ?? 0)];
  const neck = along(hip[0], hip[1], 180 - (pose.lean ?? 0), b.torso);
  const shoulder = along(hip[0], hip[1], 180 - (pose.lean ?? 0), b.torso - 2.5);
  const head = along(neck[0], neck[1], 180 - (pose.lean ?? 0) - (pose.nod ?? 0), b.head + 0.5);
  const limb = (from, [a1, a2], l1, l2) => {
    const mid = along(from[0], from[1], a1, l1);
    return [from, mid, along(mid[0], mid[1], a2, l2)];
  };
  return {
    hip,
    neck,
    shoulder,
    head,
    armF: limb(shoulder, pose.armF ?? [10, 30], b.arm, b.fore),
    armB: limb([shoulder[0] - 1.5, shoulder[1]], pose.armB ?? [-10, 10], b.arm, b.fore),
    legF: limb([hip[0] + 1.5, hip[1]], pose.legF ?? [10, -5], b.thigh, b.shin),
    legB: limb([hip[0] - 1.5, hip[1]], pose.legB ?? [-8, 0], b.thigh, b.shin),
  };
}

// --- figures -------------------------------------------------------------------------------

/**
 * Draws one fighter in a pose. `spec` describes the class (outfit, headgear, mount, …),
 * `pose` the joints, `weapon` what is in hand.
 */
export function drawFighter(spec, pose, weapon) {
  const b = BUILDS[spec.build ?? "medium"];
  const p = new Painter();
  const mounted = Boolean(spec.mount);
  const base = mounted ? { x: FEET.x + 2, y: FEET.y - 27 } : { x: FEET.x, y: FEET.y - b.thigh - b.shin };
  const sk = skeleton(b, mounted ? { ...pose, legF: [70, 5], legB: [60, 0] } : pose, base);
  const body = R[spec.body ?? "team"];
  const legs = R[spec.legs ?? spec.body ?? "team"];
  const hair = HAIR[spec.hair ?? "brown"];

  if (mounted) drawMount(p, spec.mount, pose.gait ?? 0, "back");

  // Cape, behind everything else of the rider.
  if (spec.cape) {
    const [nx, ny] = sk.neck;
    const sway = pose.capeSway ?? 0;
    const bottom = mounted ? ny + 18 : FEET.y - 6;
    p.part(new Mask().poly([[nx - 4, ny - 1], [nx + 3, ny], [nx - 3 - sway, bottom], [nx - 15 - sway * 2, bottom - 2]]), R[spec.cape]);
  }
  if (spec.quiver) {
    const [sx, sy] = sk.shoulder;
    p.part(new Mask().capsule(sx - 4, sy - 3, sx - 6, sy + 9, 2.2), R.leather);
    p.dots([[sx - 3, sy - 5], [sx - 5, sy - 5], [sx - 4, sy - 6]], R.white[1]);
  }

  // The far arm and leg, a shade darker.
  const limbMask = (j, r1, r2) => new Mask().capsule(j[0][0], j[0][1], j[1][0], j[1][1], r1, (r1 + r2) / 2).capsule(j[1][0], j[1][1], j[2][0], j[2][1], (r1 + r2) / 2, r2);
  if (weapon?.back) weapon.back(p, sk, pose);
  p.part(limbMask(sk.armB, b.armR, b.armR * 0.85), R[spec.arms ?? spec.body ?? "team"], { shade: 1 });
  p.part(new Mask().ellipse(sk.armB[2][0], sk.armB[2][1], 2.3, 2.3), R[spec.gloves ?? "skin"], { shade: 1 });
  if (!mounted) {
    p.part(limbMask(sk.legB, b.legR, b.legR * 0.85), legs, { shade: 1 });
    foot(p, sk.legB[2], 1, b.legR * 0.85);
  }

  // Torso (a robe flares to the ankles).
  const [hx, hy] = sk.hip;
  const [sx, sy] = sk.neck;
  const lean = pose.lean ?? 0;
  const torso = new Mask().poly([
    [sx - b.shoulder, sy + 1],
    [sx + b.shoulder - 1, sy + 1],
    [hx + b.waist, hy + 1],
    [hx - b.waist, hy + 1],
  ]);
  torso.ellipse(sx - lean * 0.03, sy + 2.5, b.shoulder, 2.8);
  if (spec.robe && !mounted) {
    const hem = FEET.y - 2;
    const flare = 7 + (pose.stride ?? 0);
    torso.poly([[hx - b.waist, hy - 2], [hx + b.waist, hy - 2], [hx + flare - 1, hem], [hx - flare, hem]]);
  }
  p.part(torso, body);
  if (spec.belt !== false) p.part(new Mask().rect(Math.min(hx, sx) - b.waist, hy - 3, b.waist * 2 + Math.abs(sx - hx) + 1, 2), R[spec.belt ?? "leather"], { outline: false, flat: true });
  if (spec.trim) p.part(new Mask().capsule(sx, sy + 2, hx, hy - 1, 0.8), R[spec.trim], { outline: false, flat: true });
  if (spec.plate) p.part(new Mask().ellipse(sx + 1, sy + 5, b.shoulder - 1.5, 3.4), R.metal, { outline: false });
  if (spec.stripes) for (let k = 0; k < 3; k++) p.part(new Mask().capsule(sx - b.shoulder + 1, sy + 5 + k * 3, sx + b.shoulder - 1, sy + 5 + k * 3, 0.6), R.white, { outline: false, flat: true });

  // The near leg (riders: both legs hang over the flank).
  if (mounted) {
    drawMount(p, spec.mount, pose.gait ?? 0, "front");
    const knee = [hx + 5, hy + 6];
    p.part(new Mask().capsule(hx, hy, knee[0], knee[1], b.legR).capsule(knee[0], knee[1], knee[0] - 1, knee[1] + 9, b.legR * 0.9), legs);
    foot(p, [knee[0] - 1, knee[1] + 9], 0, b.legR * 0.9);
  } else if (!spec.robe) {
    p.part(limbMask(sk.legF, b.legR, b.legR * 0.85), legs);
    foot(p, sk.legF[2], 0, b.legR * 0.85);
  } else {
    foot(p, [sk.legF[2][0], FEET.y], 0);
  }

  // Head: face, eye, hair and headgear.
  drawHead(p, spec, sk, b, hair, pose);

  // The near arm and what it holds.
  if (weapon?.behindArm) weapon.behindArm(p, sk, pose);
  p.part(limbMask(sk.armF, b.armR, b.armR * 0.85), R[spec.arms ?? spec.body ?? "team"]);
  if (spec.pauldron) p.part(new Mask().ellipse(sk.armF[0][0], sk.armF[0][1] + 1, b.armR + 1.6, b.armR + 0.8), R[spec.pauldron]);
  p.part(new Mask().ellipse(sk.armF[2][0], sk.armF[2][1], 2.4, 2.4), R[spec.gloves ?? "skin"]);
  if (weapon?.front) weapon.front(p, sk, pose);
  return p.finish();
}

/**
 * A boot on the end of a leg: a shaft over the ankle and a toe pointing forward, standing on
 * the ground (or where the foot is, in the air). It covers the leg's rounded end.
 */
function foot(p, [x, y], shade, legR = 3.4) {
  const sole = Math.min(y + legR - 1, FEET.y);
  const m = new Mask().capsule(x, sole - legR - 2.5, x + 0.5, sole - 1.5, legR + 0.6, legR + 0.6).ellipse(x + 2.5, sole - 1.8, legR + 1.2, 2.2);
  p.part(m, R.boot, { shade });
}

function drawHead(p, spec, sk, b, hair, pose) {
  const [cx, cy] = sk.head;
  const r = b.head;
  const gear = spec.head ?? "none";
  // Hair at the back (long hair, ponytails).
  if (spec.hairStyle === "long") p.part(new Mask().ellipse(cx - 3, cy + 3, r - 1.5, r + 1.5), hair);
  if (spec.hairStyle === "ponytail") p.part(new Mask().capsule(cx - r + 1, cy - 1, cx - r - 3, cy + 7, 2.2, 1.4), hair);
  p.part(new Mask().ellipse(cx, cy, r - 0.6, r), R.skin);
  // Eye and ear.
  p.dots([[cx + r - 3, cy - 0.5], [cx + r - 3, cy + 0.5]], R.eye[0]);
  p.dots([[cx + r - 1.5, cy + 2.5]], R.skin[0]);
  // Hair on top.
  const covered = ["helmet", "bighelm", "hood", "turban", "mitre"].includes(gear);
  if (!covered && spec.hairStyle !== "bald") {
    const cap = new Mask().ellipse(cx - 1, cy - 2.2, r + 0.4, r - 1.6);
    cap.poly([[cx - r - 0.5, cy - 2], [cx - 1, cy - 2], [cx - r + 1, cy + 4]]);
    if (spec.hairStyle === "spiky") for (let k = 0; k < 4; k++) cap.poly([[cx - r + 2 + k * 3, cy - r + 1], [cx - r + 4 + k * 3, cy - r - 3 + (k % 2)], [cx - r + 5 + k * 3, cy - r + 2]]);
    const face = new Mask().ellipse(cx + 2.5, cy + 1.5, r - 2.5, r - 2.5);
    p.part(cap.minus(face), hair);
  }
  if (spec.beard) p.part(new Mask().poly([[cx + 1, cy + 2.5], [cx + r - 0.5, cy + 2.5], [cx + r - 1.5, cy + r - 0.5], [cx + 1, cy + r - 1]]), hair, { outline: false });
  const team = R.team;
  switch (gear) {
    case "helmet":
    case "bighelm": {
      const m = new Mask().ellipse(cx - 0.5, cy - 1.5, r + 0.8, r - 0.5).minus(new Mask().rect(cx + 1, cy - 1, r + 2, 5));
      if (gear === "bighelm") m.rect(cx - r, cy - 1, 3, r + 1).ellipse(cx - 0.5, cy - r + 0.5, 2.6, 2.2);
      p.part(m, R.metal);
      p.part(new Mask().capsule(cx - 1, cy - r - 1, cx - 3, cy - r - 4, 1.2, 0.8), team, { outline: false });
      break;
    }
    case "hood": {
      const m = new Mask().ellipse(cx - 1.5, cy - 0.5, r + 1, r + 1.2).minus(new Mask().ellipse(cx + 3, cy + 1.2, r - 1.6, r - 1.4));
      p.part(m, R[spec.hoodColor ?? "team"]);
      break;
    }
    case "wizard": {
      const brim = new Mask().ellipse(cx, cy - r + 2, r + 3, 1.6);
      const cone = new Mask().poly([[cx - r + 1, cy - r + 2], [cx + r - 1, cy - r + 2], [cx - 4, cy - r - 9], [cx - 7, cy - r - 10]]);
      p.part(cone, R[spec.hatColor ?? "team"]);
      p.part(brim, R[spec.hatColor ?? "team"]);
      break;
    }
    case "mitre": {
      p.part(new Mask().poly([[cx - r + 1, cy - 2], [cx + r - 2, cy - 2], [cx + 1, cy - r - 7], [cx - 3, cy - r - 7]]), R.white);
      p.part(new Mask().rect(cx - 1.5, cy - r - 5, 2, r + 3), R.gold, { outline: false, flat: true });
      break;
    }
    case "turban": {
      p.part(new Mask().ellipse(cx - 1, cy - 2.5, r + 1, r - 1).minus(new Mask().rect(cx + 1, cy - 1, r + 2, 6)), R.white);
      p.part(new Mask().ellipse(cx + 1, cy - r + 1, 1.5, 1.5), R.red, { outline: false });
      break;
    }
    case "circlet":
      p.part(new Mask().capsule(cx - r + 1, cy - 3, cx + r - 1, cy - 3.5, 0.7), R.gold, { outline: false, flat: true });
      p.dots([[cx + 1, cy - 4]], R.team[2]);
      break;
    case "headband":
      p.part(new Mask().capsule(cx - r + 0.5, cy - 2.5, cx + r - 1, cy - 3, 0.9), R[spec.bandColor ?? "red"], { outline: false, flat: true });
      p.part(new Mask().capsule(cx - r, cy - 2.5, cx - r - 4, cy + 1 + (pose.capeSway ?? 0), 0.9, 0.7), R[spec.bandColor ?? "red"], { outline: false, flat: true });
      break;
    case "bandana":
      p.part(new Mask().ellipse(cx - 1, cy - 3, r, r - 2.5).minus(new Mask().rect(cx - r - 2, cy - 1.5, 2 * r + 4, 6)), R[spec.bandColor ?? "red"]);
      p.part(new Mask().capsule(cx - r, cy - 2, cx - r - 3, cy + 3, 1.2, 0.7), R[spec.bandColor ?? "red"]);
      break;
    case "captain": {
      p.part(new Mask().ellipse(cx - 1, cy - r + 1.5, r + 3.5, 1.8), R.dark);
      p.part(new Mask().ellipse(cx - 1, cy - r - 0.5, r - 1, 3.2), R.dark);
      p.dots([[cx - 1, cy - r - 1]], R.gold[1]);
      break;
    }
    case "horns":
      p.part(new Mask().capsule(cx - 3, cy - r + 1, cx - 7, cy - r - 5, 1.6, 0.6), R.white);
      p.part(new Mask().capsule(cx + 2, cy - r + 1, cx + 5, cy - r - 5, 1.6, 0.6), R.white);
      break;
    default:
  }
}

// --- mounts --------------------------------------------------------------------------------

/**
 * A horse, pegasus or drake, side on, facing right. `gait` 0–3 steps the legs (a trot);
 * "back" draws the far legs (and wing), "front" the body, head and near legs.
 */
function drawMount(p, kind, gait, layer) {
  const ramp = R[kind === "pegasus" ? "pegasus" : kind === "drake" ? "drake" : kind === "sandhorse" ? "sandhorse" : "horse"];
  const x = FEET.x + 2;
  const y = FEET.y - 22;
  const swing = [[10, -12], [0, 0], [-12, 10], [0, 0]][gait % 4];
  const leg = (lx, a, shade) => {
    const knee = along(lx, y + 4, a, 9);
    const hoof = along(knee[0], knee[1], a * 0.3, 10);
    p.part(new Mask().capsule(lx, y + 3, knee[0], knee[1], 2.4, 1.8).capsule(knee[0], knee[1], hoof[0], Math.min(hoof[1], FEET.y - 1), 1.6, 1.4), ramp, { shade });
    p.part(new Mask().rect(hoof[0] - 1.5, Math.min(hoof[1], FEET.y - 1) - 0.5, 3.5, 2), R.boot, { shade, outline: false });
  };
  const wingUp = gait % 2 === 0;
  if (layer === "back") {
    if (kind === "pegasus" || kind === "drake") {
      const tip = wingUp ? [x - 14, y - 34] : [x - 20, y - 4];
      p.part(new Mask().poly([[x - 2, y - 4], [x + 6, y - 6], tip, [x - 16, y - 10]]), kind === "drake" ? R.dark : R.pegasus, { shade: 1 });
    }
    leg(x - 12, swing[1], 1);
    leg(x + 10, swing[0], 1);
    return;
  }
  // Tail, body, neck and head.
  if (kind === "drake") p.part(new Mask().capsule(x - 17, y + 2, x - 30, y + 8, 3.2, 1), ramp);
  else p.part(new Mask().capsule(x - 17, y - 1, x - 23, y + 12, 2.6, 1.6), R.mane);
  p.part(new Mask().ellipse(x - 1, y + 1, 18, 8.5), ramp);
  if (kind === "drake") {
    p.part(new Mask().capsule(x + 13, y - 2, x + 22, y - 16, 4.4, 3.2), ramp);
    p.part(new Mask().ellipse(x + 26, y - 18, 6, 3.6), ramp);
    p.part(new Mask().capsule(x + 22, y - 21, x + 18, y - 26, 1.2, 0.6), R.white, { outline: false });
    p.dots([[x + 27, y - 19]], R.gold[1]);
  } else {
    p.part(new Mask().poly([[x + 10, y - 4], [x + 17, y - 4], [x + 24, y - 19], [x + 18, y - 22]]), ramp);
    p.part(new Mask().poly([[x + 18, y - 24], [x + 25, y - 22], [x + 30, y - 13], [x + 27, y - 11], [x + 18, y - 16]]), ramp);
    p.part(new Mask().capsule(x + 11, y - 6, x + 19, y - 22, 1.6), R.mane, { outline: false });
    p.dots([[x + 23, y - 19]], R.eye[0]);
    p.part(new Mask().capsule(x + 19, y - 24, x + 20, y - 27, 1, 0.6), ramp, { outline: false });
  }
  // Saddle cloth in the army's colour.
  p.part(new Mask().poly([[x - 9, y - 7], [x + 5, y - 7], [x + 3, y + 3], [x - 7, y + 3]]), R.team);
  leg(x - 10, -swing[1], 0);
  leg(x + 12, -swing[0], 0);
  if (kind === "pegasus" || kind === "drake") {
    const tip = wingUp ? [x - 8, y - 36] : [x - 14, y + 2];
    p.part(new Mask().poly([[x - 4, y - 6], [x + 4, y - 7], tip, [x - 12, y - 12]]), kind === "drake" ? R.dark : R.pegasus);
  }
}

// --- weapons ---------------------------------------------------------------------------------

/** A weapon held in the near hand along angle `a` (absolute), drawn by `front`. */
function held(draw) {
  return {
    front: (p, sk, pose) => {
      const [hx, hy] = sk.armF[2];
      draw(p, hx, hy, pose.weapon ?? 135, pose);
    },
  };
}

export const WEAPON_ART = {
  sword: held((p, x, y, a) => {
    const tip = along(x, y, a, 19);
    const back = along(x, y, a + 180, 3);
    p.part(new Mask().capsule(x, y, tip[0], tip[1], 1.3, 0.6), R.metal);
    p.part(new Mask().capsule(back[0], back[1], x, y, 1), R.leather, { outline: false });
    const g1 = along(x, y, a + 90, 3);
    const g2 = along(x, y, a - 90, 3);
    p.part(new Mask().capsule(g1[0], g1[1], g2[0], g2[1], 0.9), R.gold);
  }),
  lance: held((p, x, y, a) => {
    const tip = along(x, y, a, 26);
    const butt = along(x, y, a + 180, 14);
    p.part(new Mask().capsule(butt[0], butt[1], tip[0], tip[1], 1), R.wood);
    const head = along(x, y, a, 33);
    p.part(new Mask().capsule(tip[0], tip[1], head[0], head[1], 2, 0.3), R.metal);
    const f = along(tip[0], tip[1], a + 180, 2);
    p.part(new Mask().capsule(f[0], f[1], along(f[0], f[1], a + 150, 4)[0], along(f[0], f[1], a + 150, 4)[1], 1), R.team, { outline: false });
  }),
  axe: held((p, x, y, a) => {
    const top = along(x, y, a, 15);
    const butt = along(x, y, a + 180, 4);
    p.part(new Mask().capsule(butt[0], butt[1], top[0], top[1], 1.1), R.wood);
    const h1 = along(top[0], top[1], a + 180, 7);
    const edge = along(top[0], top[1], a - 90, 7);
    const edge2 = along(h1[0], h1[1], a - 90, 8);
    p.part(new Mask().poly([top, along(top[0], top[1], a + 90, 2), along(h1[0], h1[1], a + 90, 2), h1, edge2, edge]), R.metal);
  }),
  tome: {
    front: (p, sk, pose) => {
      const [hx, hy] = sk.armF[2];
      p.part(new Mask().rect(hx - 2, hy - 5, 7, 6), R[pose.tome ?? "red"]);
      p.part(new Mask().rect(hx - 1, hy - 4, 5, 1), R.white, { outline: false, flat: true });
    },
  },
  staff: held((p, x, y, a) => {
    const top = along(x, y, a, 18);
    const butt = along(x, y, a + 180, 12);
    p.part(new Mask().capsule(butt[0], butt[1], top[0], top[1], 1), R.wood);
    p.part(new Mask().ellipse(top[0], top[1], 2.6, 2.6), R.gold);
  }),
  bow: {
    front: (p, sk, pose) => {
      const [hx, hy] = sk.armF[2];
      const draw = pose.draw ?? 0; // 0–1: how far the string is pulled
      const top = [hx - 2, hy - 13];
      const bot = [hx - 2, hy + 13];
      const curve = new Mask();
      for (let t = 0; t <= 1; t += 0.05) {
        const yy = top[1] + (bot[1] - top[1]) * t;
        const xx = hx + 1 + Math.sin(t * Math.PI) * 4 - draw * 1.5 * Math.sin(t * Math.PI);
        curve.capsule(xx, yy, xx, yy + 1.4, 1.1);
      }
      p.part(curve, R.wood);
      const pull = [hx - 1 - draw * 11, hy];
      p.part(new Mask().capsule(top[0] + 1, top[1] + 1, pull[0], pull[1], 0.4).capsule(pull[0], pull[1], bot[0] + 1, bot[1] - 1, 0.4), R.white, { outline: false, flat: true });
      if (pose.arrow) p.part(new Mask().capsule(pull[0], pull[1], pull[0] + 17, pull[1], 0.5), R.tan, { outline: false, flat: true });
    },
  },
};

// --- the classes ---------------------------------------------------------------------------

/** How each class looks on the battle screen. */
export const SPECS = {
  lord: { hair: "blue", hairStyle: "spiky", cape: "team" },
  great_lord: { hair: "blue", hairStyle: "spiky", head: "circlet", cape: "gold", trim: "gold", pauldron: "metal" },
  cavalier: { mount: "horse", body: "metal", arms: "team", hair: "brown" },
  paladin: { mount: "horse", body: "metal", arms: "metal", cape: "gold", head: "helmet", plate: true },
  pegasus: { mount: "pegasus", build: "slim", hair: "red", hairStyle: "long" },
  falcon_knight: { mount: "pegasus", build: "slim", body: "metal", arms: "team", trim: "gold", hair: "red", hairStyle: "long" },
  archer: { build: "slim", body: "leather", hair: "brown", quiver: true },
  sniper: { build: "slim", body: "leather", quiver: true, cape: "team", head: "hood", trim: "gold" },
  fighter: { body: "leather", arms: "skin", head: "headband" },
  warrior: { build: "heavy", body: "leather", arms: "skin", beard: true, head: "headband", trim: "gold", quiver: true },
  brigand: { build: "heavy", body: "leather", arms: "skin", legs: "leather", hair: "black", beard: true, head: "horns" },
  soldier: { body: "metal", arms: "team", head: "helmet" },
  knight: { build: "heavy", body: "metal", arms: "metal", legs: "metal", head: "bighelm", plate: true, pauldron: "team" },
  general: { build: "heavy", body: "metal", arms: "metal", legs: "metal", head: "bighelm", plate: true, pauldron: "team", cape: "gold", trim: "gold" },
  mage: { build: "slim", robe: true, hair: "blond", head: "wizard" },
  sage: { build: "slim", robe: true, hair: "grey", beard: true, head: "wizard", cape: "gold", trim: "gold" },
  cleric: { build: "slim", robe: true, body: "white", arms: "white", hair: "blond", hairStyle: "long", trim: "team" },
  bishop: { build: "slim", robe: true, body: "white", arms: "white", hair: "grey", head: "mitre", cape: "team", trim: "gold" },
  monk: { build: "slim", robe: true, body: "tan", arms: "tan", hair: "black", trim: "team" },
  mercenary: { body: "leather", hair: "red", hairStyle: "spiky", head: "headband" },
  hero: { body: "metal", arms: "team", hair: "red", hairStyle: "spiky", cape: "team", trim: "gold" },
  thief: { build: "slim", body: "leather", head: "hood", hoodColor: "team" },
  rogue: { build: "slim", body: "leather", head: "hood", hoodColor: "team", cape: "team", trim: "gold" },
  shaman: { build: "slim", robe: true, body: "dark", arms: "dark", head: "hood", hoodColor: "dark", trim: "team" },
  druid: { build: "slim", robe: true, body: "dark", arms: "dark", head: "hood", hoodColor: "dark", cape: "gold", trim: "gold" },
  pirate: { body: "team", stripes: true, arms: "skin", hair: "black", head: "bandana" },
  corsair: { body: "team", stripes: true, arms: "skin", hair: "black", beard: true, head: "captain", cape: "dark" },
  nomad: { mount: "sandhorse", body: "leather", hair: "black", head: "turban" },
  nomad_trooper: { mount: "sandhorse", body: "metal", arms: "team", cape: "team", trim: "gold", head: "turban" },
  great_knight: { build: "heavy", mount: "horse", body: "metal", arms: "metal", head: "bighelm", cape: "team", plate: true },
  drake_knight: { mount: "drake", body: "metal", arms: "metal", head: "helmet", hair: "red" },
  ranger: { body: "leather", quiver: true, cape: "team", head: "headband", bandColor: "team" },
  mage_knight: { mount: "horse", body: "team", cape: "team", hair: "blond", head: "wizard" },
  templar: { mount: "horse", body: "white", arms: "white", cape: "gold", hair: "blond", hairStyle: "long", trim: "gold" },
  blademaster: { body: "leather", cape: "team", trim: "gold", hair: "red", hairStyle: "spiky", head: "headband" },
  nightblade: { build: "slim", body: "dark", arms: "dark", legs: "dark", head: "hood", hoodColor: "dark", cape: "team" },
  warlock: { build: "slim", robe: true, body: "dark", arms: "dark", hair: "black", beard: true, head: "wizard", hatColor: "dark", cape: "team", trim: "gold" },
  reaver: { build: "heavy", body: "leather", arms: "skin", hair: "red", beard: true, head: "bandana", cape: "team" },
};

// --- poses and animations ------------------------------------------------------------------

const STANCE = { lean: 4, legF: [24, -4], legB: [-16, 4] };
const RUN = [
  { lean: 14, legF: [50, -10], legB: [-34, -50] },
  { lean: 16, legF: [-8, -40], legB: [34, 2] },
];
/** Weapon-holding arm positions per weapon. */
const HOLD = {
  sword: { armF: [20, 70], armB: [-18, 14], weapon: 150 },
  lance: { armF: [30, 90], armB: [40, 100], weapon: 93 },
  axe: { armF: [25, 75], armB: [-15, 20], weapon: 160 },
  bow: { armF: [84, 90], armB: [30, 60], draw: 0 },
  magic: { armF: [30, 80], armB: [-12, 14] },
  none: { armF: [10, 30], armB: [-10, 10] },
};
const f = (pose, ms, ev) => ({ pose, ms, ...(ev ? { ev } : {}) });

/** Keyframes for each animation, given the weapon the class holds at rest. */
function animations(kind) {
  const hold = HOLD[kind] ?? HOLD.none;
  const ready = { ...STANCE, ...hold };
  const breath = { ...ready, dy: 1, lean: (ready.lean ?? 0) - 1 };
  const run = (i, arms) => ({ ...RUN[i], ...arms, gait: i * 2 });
  const out = {
    idle: [f(ready, 260), f(breath, 260)],
    dodge: [f({ ...ready, lean: -14, dx: -3, legF: [36, 0], legB: [-34, 10], nod: -8 }, 90), f({ ...ready, lean: -18, dx: -5, legF: [40, 6], legB: [-40, 14], nod: -10 }, 220), f(ready, 80)],
    hit: [f({ ...ready, lean: -12, dx: -2, nod: -14, armF: [-20, -10], armB: [-40, -20] }, 220), f(ready, 80)],
  };
  if (kind === "sword") {
    const up = { armF: [160, 175], armB: [-30, 0], weapon: 205 };
    out.attack = [
      f({ ...STANCE, ...up, lean: -6, legF: [30, 0], legB: [-22, 6] }, 140),
      f(run(0, up), 70, "dash"),
      f(run(1, up), 70, "dash"),
      f({ ...STANCE, lean: 16, armF: [120, 130], armB: [-10, 20], weapon: 140, legF: [44, 0], legB: [-30, 6] }, 50),
      f({ ...STANCE, lean: 20, armF: [70, 70], armB: [-20, 10], weapon: 70, legF: [48, 8], legB: [-32, 6], slash: 1 }, 90, "hit"),
      f({ ...STANCE, lean: 14, armF: [40, 45], armB: [-20, 10], weapon: 35, legF: [44, 6], legB: [-30, 6] }, 140),
      f(ready, 60, "back"),
    ];
    out.crit = [
      f({ ...STANCE, ...up, lean: -8, dy: 3, legF: [50, -30], legB: [-30, -10] }, 220),
      f(run(0, up), 70, "dash"),
      f({ ...RUN[1], ...up, dy: -14, legF: [60, -20], legB: [-20, -60] }, 120, "dash"),
      f({ ...STANCE, lean: 10, dy: -12, armF: [175, 180], armB: [150, 170], weapon: 185, legF: [60, -20], legB: [-20, -60] }, 120),
      f({ ...STANCE, lean: 26, dy: -4, armF: [100, 95], armB: [60, 80], weapon: 95, legF: [50, 0], legB: [-30, -20], slash: 2 }, 50),
      f({ ...STANCE, lean: 30, dy: 2, armF: [60, 50], armB: [30, 40], weapon: 45, legF: [56, 10], legB: [-40, 10], slash: 2 }, 90, "hit"),
      f({ ...STANCE, lean: 18, armF: [40, 40], armB: [-10, 10], weapon: 30, legF: [46, 6], legB: [-30, 6] }, 200),
      f(ready, 60, "back"),
    ];
  } else if (kind === "lance") {
    const back = { armF: [-25, 60], armB: [10, 80], weapon: 92 };
    out.attack = [
      f({ ...STANCE, ...back, lean: -8 }, 140),
      f(run(0, hold), 70, "dash"),
      f(run(1, hold), 70, "dash"),
      f({ ...STANCE, ...back, lean: 4, legF: [40, 0], legB: [-26, 6] }, 60),
      f({ ...STANCE, armF: [84, 90], armB: [70, 92], weapon: 91, lean: 22, legF: [50, 10], legB: [-36, 6], thrust: 1 }, 100, "hit"),
      f({ ...STANCE, ...hold, lean: 12, legF: [44, 6], legB: [-30, 6] }, 140),
      f(ready, 60, "back"),
    ];
    out.crit = [
      f({ ...STANCE, ...back, lean: -10, dy: 2 }, 200),
      f(run(0, hold), 70, "dash"),
      f(run(1, hold), 70, "dash"),
      f({ ...STANCE, armF: [84, 90], armB: [70, 92], weapon: 91, lean: 20, legF: [50, 10], legB: [-36, 6], thrust: 1 }, 70),
      f({ ...STANCE, ...back, lean: 6, legF: [44, 4], legB: [-30, 6] }, 70),
      f({ ...STANCE, armF: [84, 90], armB: [70, 92], weapon: 91, lean: 22, legF: [50, 10], legB: [-36, 6], thrust: 1 }, 70),
      f({ ...STANCE, ...back, lean: 4, legF: [44, 4], legB: [-30, 6] }, 70),
      f({ ...STANCE, armF: [88, 90], armB: [76, 92], weapon: 91, lean: 26, legF: [54, 12], legB: [-40, 6], thrust: 2 }, 110, "hit"),
      f({ ...STANCE, ...hold, lean: 12, legF: [44, 6], legB: [-30, 6] }, 160),
      f(ready, 60, "back"),
    ];
  } else if (kind === "axe") {
    const over = { armF: [170, 195], armB: [160, 190], weapon: 215 };
    out.attack = [
      f({ ...STANCE, ...over, lean: -10, legF: [30, 0], legB: [-24, 6] }, 160),
      f(run(0, over), 70, "dash"),
      f(run(1, over), 70, "dash"),
      f({ ...STANCE, armF: [130, 120], armB: [120, 110], weapon: 130, lean: 14, legF: [44, 0], legB: [-30, 6] }, 50),
      f({ ...STANCE, armF: [80, 50], armB: [70, 45], weapon: 55, lean: 30, dy: 3, legF: [54, 14], legB: [-40, 6], chop: 1 }, 110, "hit"),
      f({ ...STANCE, armF: [60, 30], armB: [50, 30], weapon: 30, lean: 24, dy: 2, legF: [50, 12], legB: [-36, 6] }, 160),
      f(ready, 60, "back"),
    ];
    out.crit = [
      f({ ...STANCE, ...over, lean: -12, dy: 4, legF: [56, -40], legB: [-30, -20] }, 220),
      f(run(0, over), 70, "dash"),
      f({ ...RUN[1], ...over, dy: -18, legF: [70, -30], legB: [-10, -70] }, 140, "dash"),
      f({ ...STANCE, ...over, lean: 0, dy: -20, legF: [70, -30], legB: [-10, -70] }, 120),
      f({ ...STANCE, armF: [120, 110], armB: [110, 100], weapon: 120, lean: 20, dy: -8, legF: [50, -10], legB: [-20, -30] }, 50),
      f({ ...STANCE, armF: [80, 45], armB: [70, 40], weapon: 50, lean: 34, dy: 4, legF: [56, 16], legB: [-44, 6], chop: 2 }, 120, "hit"),
      f({ ...STANCE, armF: [60, 30], armB: [50, 30], weapon: 30, lean: 26, dy: 3, legF: [50, 12], legB: [-36, 6] }, 220),
      f(ready, 60, "back"),
    ];
  } else if (kind === "bow") {
    out.attack = [
      f({ ...ready, armB: [60, 80], draw: 0.15, arrow: true }, 120),
      f({ ...ready, armB: [70, -80], draw: 0.7, arrow: true, lean: 0 }, 140),
      f({ ...ready, armB: [74, -95], draw: 1, arrow: true, lean: -2 }, 120),
      f({ ...ready, armB: [70, -130], draw: 0, lean: 2 }, 80, "launch"),
      f({ ...ready, armB: [60, -110], draw: 0 }, 220),
      f(ready, 60),
    ];
    out.crit = [
      f({ ...ready, armB: [60, 80], draw: 0.15, arrow: true }, 120),
      f({ ...ready, armB: [70, -80], draw: 0.7, arrow: true, lean: 0 }, 140),
      f({ ...ready, armB: [76, -100], draw: 1, arrow: true, lean: -4, dy: 1 }, 420),
      f({ ...ready, armB: [70, -135], draw: 0, lean: 4 }, 80, "launch"),
      f({ ...ready, armB: [60, -110], draw: 0 }, 260),
      f(ready, 60),
    ];
  } else if (kind === "magic") {
    out.attack = [
      f({ ...ready, armB: [120, 150], lean: -2 }, 160),
      f({ ...ready, armB: [160, 175], armF: [50, 100], lean: -4, glow: 1 }, 160),
      f({ ...ready, armB: [110, 130], armF: [80, 95], lean: 8, glow: 2 }, 90, "launch"),
      f({ ...ready, armB: [100, 120], armF: [80, 95], lean: 8 }, 260),
      f(ready, 60),
    ];
    out.crit = [
      f({ ...ready, armB: [120, 150], lean: -2 }, 160),
      f({ ...ready, armB: [170, 180], armF: [140, 160], lean: -6, glow: 1 }, 220),
      f({ ...ready, armB: [175, 180], armF: [160, 175], lean: -8, dy: -1, glow: 2 }, 260),
      f({ ...ready, armB: [110, 130], armF: [86, 95], lean: 10, glow: 2 }, 90, "launch"),
      f({ ...ready, armB: [100, 120], armF: [80, 95], lean: 8 }, 300),
      f(ready, 60),
    ];
  }
  // Lances and axes can be thrown at range (javelins, hand axes): no dash, the weapon leaves the hand.
  if (kind === "lance" || kind === "axe") {
    out.throw = [
      f({ ...STANCE, armF: [190, 200], armB: [40, 60], weapon: kind === "lance" ? 100 : 220, lean: -8 }, 180),
      f({ ...STANCE, armF: [120, 110], armB: [-20, 10], weapon: kind === "lance" ? 95 : 120, lean: 10, legF: [36, 4] }, 60),
      f({ ...STANCE, armF: [80, 70], armB: [-30, 0], noWeapon: true, lean: 16, legF: [40, 6] }, 80, "launch"),
      f({ ...STANCE, armF: [60, 40], armB: [-30, 0], noWeapon: true, lean: 10, legF: [36, 4] }, 260),
      f(ready, 60),
    ];
  }
  return out;
}

/** The weapon kinds a class fights with on the battle screen, from its weapon types. */
const FIGHTS = { sword: "sword", lance: "lance", axe: "axe", bow: "bow", anima: "magic", light: "magic", dark: "magic" };
const TOME = { anima: "red", light: "white", dark: "dark" };

/**
 * Every battle-screen frame of one class, in the player's colours and facing right, and the
 * animations that play them: { sheet, meta }. `weaponTypes` come from content/classes.json.
 */
export function fighterSheet(id, weaponTypes) {
  const spec = SPECS[id];
  if (!spec) throw new Error(`No battle spec for class '${id}'`);
  const frames = [];
  const keys = new Map();
  const frameOf = (pose, weaponKey, art) => {
    const key = JSON.stringify([pose, weaponKey]);
    if (!keys.has(key)) {
      keys.set(key, frames.length);
      frames.push(drawFighter(spec, pose, pose.noWeapon ? null : art));
    }
    return keys.get(key);
  };
  const anims = {};
  const bake = (name, list, weaponKey, art) => {
    anims[name] = list.map(({ pose, ms, ev }) => [frameOf(pose, weaponKey, art), ms, ...(ev ? [ev] : [])]);
  };
  const types = weaponTypes.filter((t) => FIGHTS[t]);
  // At rest the class holds its first weapon (or nothing: healers).
  const first = types[0];
  const restKind = first ? FIGHTS[first] : "none";
  const restArt = first ? weaponArt(first) : null;
  const rest = animations(restKind);
  bake("idle", rest.idle, first ?? "none", restArt);
  bake("dodge", rest.dodge, first ?? "none", restArt);
  bake("hit", rest.hit, first ?? "none", restArt);
  for (const t of types) {
    const kind = FIGHTS[t];
    const a = animations(kind);
    const art = weaponArt(t);
    bake(`ready_${t}`, [a.idle[0]], t, art);
    bake(`attack_${t}`, a.attack, t, art);
    bake(`crit_${t}`, a.crit, t, art);
    if (a.throw) bake(`throw_${t}`, a.throw, t, art);
  }
  const cols = Math.min(10, frames.length);
  const sheet = new Canvas(cols * FW, Math.ceil(frames.length / cols) * FH);
  frames.forEach((c, i) => sheet.draw(c, (i % cols) * FW, Math.floor(i / cols) * FH));
  return { sheet, meta: { frame: { w: FW, h: FH }, feet: FEET, cols, count: frames.length, ...(spec.mount ? { mounted: true } : {}), anims } };
}

function weaponArt(type) {
  if (type in TOME) {
    const base = WEAPON_ART.tome;
    return { front: (p, sk, pose) => base.front(p, sk, { ...pose, tome: TOME[type] }) };
  }
  return WEAPON_ART[type];
}
