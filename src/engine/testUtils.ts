// Shared fixtures for engine tests.

import { parseAsciiMap } from "../content/ascii";
import type { Faction, GameData, GameState, ItemStack, Stats, UnitState } from "./types";

function generic(): { baseStats: Stats; growths: Stats } {
  const flat = (n: number): Stats => ({ hp: n, str: n, mag: n, skl: n, spd: n, lck: n, def: n, res: n, con: n });
  return { baseStats: flat(5), growths: flat(50) };
}

export const testData: GameData = {
  terrain: {
    plains: { id: "plains", name: "Plains", avoid: 0, def: 0, moveCost: { foot: 1, armor: 1, horse: 1, flier: 1 } },
    forest: { id: "forest", name: "Forest", avoid: 20, def: 1, moveCost: { foot: 2, armor: 2, horse: 3, flier: 1 } },
    water: { id: "water", name: "Water", avoid: 0, def: 0, moveCost: { foot: null, armor: null, horse: null, flier: 1 } },
    wall: { id: "wall", name: "Wall", avoid: 0, def: 0, moveCost: { foot: null, armor: null, horse: null, flier: null } },
  },
  classes: {
    walker: { id: "walker", name: "Walker", letter: "W", moveType: "foot", mov: 3, weaponTypes: ["sword", "lance", "axe", "bow"], ...generic() },
    rider: { id: "rider", name: "Rider", letter: "R", moveType: "horse", mov: 3, weaponTypes: ["lance"], ...generic() },
    flyer: { id: "flyer", name: "Flyer", letter: "F", moveType: "flier", mov: 3, weaponTypes: ["lance"], ...generic() },
  },
  items: {
    sword: { id: "sword", name: "Sword", kind: "sword", might: 5, hit: 100, crit: 0, weight: 5, range: [1, 1], uses: 40 },
    lance: { id: "lance", name: "Lance", kind: "lance", might: 5, hit: 100, crit: 0, weight: 5, range: [1, 1], uses: 40 },
    axe: { id: "axe", name: "Axe", kind: "axe", might: 5, hit: 100, crit: 0, weight: 5, range: [1, 1], uses: 40 },
    javelin: { id: "javelin", name: "Javelin", kind: "lance", might: 5, hit: 100, crit: 0, weight: 5, range: [1, 2], uses: 20 },
    bow: {
      id: "bow", name: "Bow", kind: "bow", might: 5, hit: 100, crit: 0, weight: 5, range: [2, 2], uses: 40,
      effective: ["flier"],
    },
  },
};

const legend = { ".": "plains", f: "forest", "~": "water", "#": "wall" };

export const baseStats: Stats = { hp: 20, str: 5, mag: 0, skl: 0, spd: 5, lck: 0, def: 0, res: 0, con: 10 };

export type UnitOptions = Partial<Omit<UnitState, "stats" | "inventory">> & {
  stats?: Partial<Stats>;
  items?: Array<string | ItemStack>;
};

export function makeUnit(id: string, classId: string, faction: Faction, x: number, y: number, opts: UnitOptions = {}): UnitState {
  const { stats, items, ...rest } = opts;
  const full = { ...baseStats, ...stats };
  const inventory = (items ?? []).map((i) => (typeof i === "string" ? { itemId: i, uses: testData.items[i]!.uses } : i));
  return { id, name: id, classId, faction, level: 1, pos: { x, y }, hp: full.hp, stats: full, inventory, hasActed: false, ...rest };
}

export function makeState(rows: string[], units: UnitState[], rng = 1): GameState {
  return {
    map: parseAsciiMap(rows, legend),
    units,
    turn: 1,
    phase: "player",
    objective: { type: "rout" },
    outcome: "ongoing",
    rng,
  };
}
