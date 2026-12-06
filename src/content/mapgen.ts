// Generated battle maps (the Proving Ground, 2.4): a seeded generator that builds a small map
// from a recipe — river crossing, forest clearing, ruined fort, mountain pass, desert oasis.
// The army deploys on the left, the enemies on the right. A map is kept only if it is fair:
// every deploy tile can walk (on foot) to every enemy tile, and not too far; otherwise the
// next seed is tried. Same recipe and seed, same map.

import { nextFloat } from "../engine/rng";
import type { Daylight, MapState, Pos } from "../engine/types";

export const GROUND_RECIPES = ["river", "forest", "ruins", "pass", "desert"] as const;
export type GroundRecipe = (typeof GROUND_RECIPES)[number];

/** How the world map names each recipe. */
export const GROUND_NAMES: Readonly<Record<GroundRecipe, string>> = {
  river: "a river crossing",
  forest: "a forest clearing",
  ruins: "a ruined fort",
  pass: "a mountain pass",
  desert: "an oasis",
};

export const GROUND_W = 18;
export const GROUND_H = 12;
/** Deploy slots on a generated map (the army's side, the left two columns). */
export const GROUND_SLOTS = 8;
const SPAWNS = 12;
/** The farthest a deploy tile may be from an enemy tile, in foot movement cost. */
const MAX_WALK = 44;

/** Foot movement cost of each terrain the generator uses (null: impassable). */
const FOOT: Readonly<Record<string, number | null>> = {
  plains: 1, forest: 2, mountain: 4, peak: null, water: null, bridge: 1, wall: null, fort: 2, floor: 1, pillar: 2, ruins: 1, sand: 2, oasis: 1,
  old_bridge: 1, cracked_wall: null,
};

export type GeneratedMap = {
  readonly recipe: GroundRecipe;
  readonly map: MapState;
  /** The army's tiles, in deploy order. */
  readonly deploySlots: readonly Pos[];
  /** Where enemies may stand. */
  readonly spawns: readonly Pos[];
  /** Living terrain (4.2): whether the forests can burn. */
  readonly fire: boolean;
  /** Day and night (4.2), on some maps. */
  readonly daylight: Daylight | null;
};

/** A seeded random source over the engine's PRNG. */
export function random(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    const [f, s] = nextFloat(state);
    state = s;
    return f;
  };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), chance: (p: number) => next() < p };
}

type Grid = string[][];

/** The map for `recipe` and `seed` (the first fair one from that seed on). */
export function generateGround(recipe: GroundRecipe, seed: number): GeneratedMap {
  for (let attempt = 0; attempt < 40; attempt++) {
    const g = draw(recipe, (seed + attempt * 7919) >>> 0);
    const out = place(g);
    if (out && fair(g, out.deploySlots, out.spawns)) {
      const live = living(recipe, g, (seed + attempt * 7919) >>> 0);
      return { recipe, map: { width: GROUND_W, height: GROUND_H, terrain: g.flat() }, ...out, ...live };
    }
  }
  throw new Error(`No fair ${recipe} map from seed ${seed}`);
}

function draw(recipe: GroundRecipe, seed: number): Grid {
  const r = random(seed);
  const base = { river: "plains", forest: "forest", ruins: "plains", pass: "mountain", desert: "sand" }[recipe];
  const g: Grid = Array.from({ length: GROUND_H }, () => Array.from({ length: GROUND_W }, () => base));
  const set = (x: number, y: number, t: string) => {
    if (x >= 0 && y >= 0 && x < GROUND_W && y < GROUND_H) g[y]![x] = t;
  };
  const blob = (cx: number, cy: number, rad: number, t: string) => {
    for (let y = cy - rad; y <= cy + rad; y++) for (let x = cx - rad; x <= cx + rad; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= rad * rad + 0.5) set(x, y, t);
  };
  const scatter = (n: number, t: string, x0 = 3, x1 = GROUND_W - 4) => {
    for (let i = 0; i < n; i++) set(r.int(x0, x1), r.int(0, GROUND_H - 1), t);
  };
  switch (recipe) {
    case "river": {
      for (let i = 0; i < 9; i++) blob(r.int(2, GROUND_W - 3), r.int(0, GROUND_H - 1), r.int(0, 1), "forest");
      let x = r.int(7, 9);
      const crossings = new Set<number>();
      while (crossings.size < 3) crossings.add(r.int(1, GROUND_H - 2));
      for (let y = 0; y < GROUND_H; y++) {
        for (const dx of [0, 1]) set(x + dx, y, crossings.has(y) ? "bridge" : "water");
        if (r.chance(0.35)) x = Math.max(6, Math.min(10, x + (r.chance(0.5) ? 1 : -1)));
      }
      scatter(2, "mountain");
      break;
    }
    case "forest": {
      for (let i = 0; i < 6; i++) blob(r.int(2, GROUND_W - 3), r.int(1, GROUND_H - 2), r.int(1, 2), "plains");
      scatter(4, "mountain");
      scatter(2, "ruins");
      break;
    }
    case "ruins": {
      for (let i = 0; i < 4; i++) blob(r.int(2, GROUND_W - 3), r.int(0, GROUND_H - 1), 1, "forest");
      const [x0, y0, w, h] = [r.int(5, 7), r.int(2, 3), r.int(6, 7), r.int(5, 6)];
      for (let y = y0; y < y0 + h; y++)
        for (let x = x0; x < x0 + w; x++) {
          const edge = y === y0 || y === y0 + h - 1 || x === x0 || x === x0 + w - 1;
          set(x, y, edge ? (r.chance(0.3) ? "ruins" : "wall") : r.chance(0.15) ? "pillar" : "floor");
        }
      // Gaps in every wall, and a fort inside.
      set(x0, r.int(y0 + 1, y0 + h - 2), "ruins");
      set(x0 + w - 1, r.int(y0 + 1, y0 + h - 2), "ruins");
      set(r.int(x0 + 1, x0 + w - 2), y0, "ruins");
      set(r.int(x0 + 1, x0 + w - 2), y0 + h - 1, "ruins");
      set(x0 + Math.floor(w / 2), y0 + Math.floor(h / 2), "fort");
      scatter(3, "ruins");
      break;
    }
    case "pass": {
      let y = r.int(4, 7);
      for (let x = 0; x < GROUND_W; x++) {
        for (let dy = -1; dy <= 1; dy++) set(x, y + dy, r.chance(0.12) ? "forest" : "plains");
        if (r.chance(0.4)) y = Math.max(2, Math.min(GROUND_H - 3, y + (r.chance(0.5) ? 1 : -1)));
      }
      for (let i = 0; i < 6; i++) set(r.int(3, GROUND_W - 4), r.chance(0.5) ? 0 : GROUND_H - 1, "peak");
      scatter(3, "forest");
      // The army's and the enemy's ground is open.
      for (let yy = 0; yy < GROUND_H; yy++) for (const x of [0, 1, 2, GROUND_W - 3, GROUND_W - 2, GROUND_W - 1]) if (g[yy]![x] === "mountain" && r.chance(0.7)) set(x, yy, "plains");
      break;
    }
    case "desert": {
      for (let i = 0; i < 3; i++) set(r.int(4, GROUND_W - 5), r.int(1, GROUND_H - 2), "oasis");
      scatter(5, "ruins");
      scatter(3, "mountain");
      for (let i = 0; i < 3; i++) blob(r.int(3, GROUND_W - 4), r.int(1, GROUND_H - 2), 1, "plains");
      break;
    }
  }
  return g;
}

/**
 * Living terrain (4.2), on a map already drawn and found fair (it doesn't change who can walk
 * where): one of a river's bridges is old enough to break, a ruined fort has cracked walls,
 * forests can burn, and some maps have day and night. Its own random source, so the terrain
 * itself is the same as before.
 */
function living(recipe: GroundRecipe, g: Grid, seed: number): { fire: boolean; daylight: Daylight | null } {
  const r = random((seed ^ 0x5eed4a2) >>> 0);
  if (recipe === "river") {
    const rows = g.map((row, y) => ({ y, xs: row.flatMap((t, x) => (t === "bridge" ? [x] : [])) })).filter((row) => row.xs.length > 0);
    const old = rows[r.int(0, rows.length - 1)];
    for (const x of old?.xs ?? []) g[old!.y]![x] = "old_bridge";
  }
  if (recipe === "ruins") {
    const walls = g.flatMap((row, y) => row.flatMap((t, x) => (t === "wall" ? [{ x, y }] : [])));
    for (let i = 0; i < 2 && walls.length > 0; i++) {
      const [p] = walls.splice(r.int(0, walls.length - 1), 1);
      g[p!.y]![p!.x] = "cracked_wall";
    }
  }
  const fire = recipe === "forest" || recipe === "river";
  const daylight: Daylight | null = r.chance(0.3) ? { every: 3, from: r.chance(0.5) ? "night" : "day", night: false } : null;
  return { fire, daylight: daylight && { ...daylight, night: daylight.from === "night" } };
}

/** Deploy slots (left columns, middle rows first) and enemy spawns (right columns). */
function place(g: Grid): { deploySlots: Pos[]; spawns: Pos[] } | null {
  const open = (p: Pos) => (FOOT[g[p.y]![p.x]!] ?? null) !== null;
  const mid = (GROUND_H - 1) / 2;
  const byMiddle = (a: Pos, b: Pos) => Math.abs(a.y - mid) - Math.abs(b.y - mid) || a.x - b.x;
  const tiles = (xs: number[]) => xs.flatMap((x) => Array.from({ length: GROUND_H }, (_, y) => ({ x, y }))).filter(open);
  const deploySlots = tiles([1, 0, 2]).sort(byMiddle).slice(0, GROUND_SLOTS);
  const spawns = tiles([GROUND_W - 2, GROUND_W - 1, GROUND_W - 3, GROUND_W - 4]).sort(byMiddle).slice(0, SPAWNS);
  return deploySlots.length === GROUND_SLOTS && spawns.length === SPAWNS ? { deploySlots, spawns } : null;
}

/** Foot walking cost from `from` to every tile (Dijkstra on a small grid). */
export function walkCosts(terrain: readonly string[], from: Pos): number[] {
  const dist = Array<number>(GROUND_W * GROUND_H).fill(Infinity);
  dist[from.y * GROUND_W + from.x] = 0;
  const queue: number[] = [from.y * GROUND_W + from.x];
  while (queue.length > 0) {
    queue.sort((a, b) => dist[a]! - dist[b]!);
    const i = queue.shift()!;
    const x = i % GROUND_W;
    const y = Math.floor(i / GROUND_W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= GROUND_W || ny >= GROUND_H) continue;
      const j = ny * GROUND_W + nx;
      const cost = FOOT[terrain[j]!] ?? null;
      if (cost === null) continue;
      if (dist[i]! + cost < dist[j]!) {
        dist[j] = dist[i]! + cost;
        queue.push(j);
      }
    }
  }
  return dist;
}

/** Every deploy tile reaches every spawn on foot, within MAX_WALK. */
function fair(g: Grid, deploySlots: readonly Pos[], spawns: readonly Pos[]): boolean {
  const terrain = g.flat();
  return deploySlots.every((d) => {
    const dist = walkCosts(terrain, d);
    return spawns.every((s) => dist[s.y * GROUND_W + s.x]! <= MAX_WALK);
  });
}
