// Shared fixtures for engine tests.

import { parseAsciiMap } from "../content/ascii";
import type { Faction, GameData, GameState, ItemStack, Stats, UnitState } from "./types";

const flat = (n: number): Stats => ({ hp: n, str: n, mag: n, skl: n, spd: n, lck: n, def: n, res: n, con: n });

function generic(): { baseStats: Stats; growths: Stats; caps: Stats; tier: 1 } {
  return { baseStats: flat(5), growths: flat(50), caps: { ...flat(20), hp: 60 }, tier: 1 };
}

export const testData: GameData = {
  terrain: {
    plains: { id: "plains", name: "Plains", avoid: 0, def: 0, moveCost: { foot: 1, armor: 1, horse: 1, flier: 1, pirate: 1 } },
    forest: { id: "forest", name: "Forest", avoid: 20, def: 1, moveCost: { foot: 2, armor: 2, horse: 3, flier: 1, pirate: 2 } },
    water: { id: "water", name: "Water", avoid: 0, def: 0, moveCost: { foot: null, armor: null, horse: null, flier: 1, pirate: 2 } },
    wall: { id: "wall", name: "Wall", avoid: 0, def: 0, moveCost: { foot: null, armor: null, horse: null, flier: null, pirate: null } },
    door: {
      id: "door", name: "Door", avoid: 0, def: 0, moveCost: { foot: null, armor: null, horse: null, flier: null, pirate: null },
      lock: "door", opensTo: "plains",
    },
    village: {
      id: "village", name: "Village", avoid: 10, def: 0, moveCost: { foot: 1, armor: 1, horse: 1, flier: 1, pirate: 1 }, razesTo: "ruins",
    },
    ballista: {
      id: "ballista", name: "Ballista", avoid: 0, def: 0, moveCost: { foot: 1, armor: 1, horse: 1, flier: 1, pirate: 1 }, siege: "bolt",
    },
    ruins: { id: "ruins", name: "Ruins", avoid: 0, def: 0, moveCost: { foot: 1, armor: 1, horse: 1, flier: 1, pirate: 1 } },
    sand: { id: "sand", name: "Sand", avoid: 5, def: 0, moveCost: { foot: 2, armor: 3, horse: 3, flier: 1, pirate: 2 } },
    sea: { id: "sea", name: "Sea", avoid: 10, def: 0, moveCost: { foot: null, armor: null, horse: null, flier: 1, pirate: 2 } },
    shallows: { id: "shallows", name: "Shallows", avoid: 0, def: 0, moveCost: { foot: 3, armor: 4, horse: 4, flier: 1, pirate: 1 } },
    oasis: { id: "oasis", name: "Oasis", avoid: 10, def: 0, moveCost: { foot: 1, armor: 1, horse: 1, flier: 1, pirate: 1 }, heal: 20 },
    chest: { id: "chest", name: "Chest", avoid: 0, def: 0, moveCost: { foot: 1, armor: 1, horse: 1, flier: 1, pirate: 1 }, lock: "chest", opensTo: "plains" },
    ice: { id: "ice", name: "Thin Ice", avoid: 0, def: 0, moveCost: { foot: 1, armor: 1, horse: 1, flier: 1, pirate: 1 }, cracksTo: "water" },
  },
  classes: {
    walker: {
      id: "walker", name: "Walker", letter: "W", moveType: "foot", mov: 3, weaponTypes: ["sword", "lance", "axe", "bow", "staff"],
      ...generic(), promotesTo: ["hero"],
    },
    hero: {
      id: "hero", name: "Hero", letter: "H", moveType: "foot", mov: 4, weaponTypes: ["sword", "lance", "axe", "bow", "staff", "anima"],
      ...generic(), tier: 2, caps: { ...flat(25), hp: 60 }, promotionGains: { ...flat(2), hp: 4, con: 1 },
    },
    raider: {
      id: "raider", name: "Raider", letter: "R", moveType: "pirate", mov: 3, weaponTypes: ["axe"], ...generic(), razesVillages: true,
    },
    thief: { id: "thief", name: "Thief", letter: "T", moveType: "foot", mov: 3, weaponTypes: ["sword"], ...generic(), picksLocks: true },
    rider: { id: "rider", name: "Rider", letter: "R", moveType: "horse", mov: 3, weaponTypes: ["lance"], ...generic() },
    nomad: { id: "nomad", name: "Nomad", letter: "N", moveType: "horse", mov: 3, weaponTypes: ["bow"], ...generic(), terrainCosts: { sand: 1 } },
    flyer: { id: "flyer", name: "Flyer", letter: "F", moveType: "flier", mov: 3, weaponTypes: ["lance"], ...generic() },
  },
  items: {
    sword: { id: "sword", name: "Sword", kind: "sword", might: 5, hit: 100, crit: 0, weight: 5, range: [1, 1], uses: 40, rank: "E", wexp: 1 },
    lance: { id: "lance", name: "Lance", kind: "lance", might: 5, hit: 100, crit: 0, weight: 5, range: [1, 1], uses: 40, rank: "E", wexp: 1 },
    axe: { id: "axe", name: "Axe", kind: "axe", might: 5, hit: 100, crit: 0, weight: 5, range: [1, 1], uses: 40, rank: "E", wexp: 1 },
    javelin: { id: "javelin", name: "Javelin", kind: "lance", might: 5, hit: 100, crit: 0, weight: 5, range: [1, 2], uses: 20, rank: "E", wexp: 1 },
    bow: {
      id: "bow", name: "Bow", kind: "bow", might: 5, hit: 100, crit: 0, weight: 5, range: [2, 2], uses: 40, rank: "E", wexp: 1,
      effective: ["flier"],
    },
    silver: { id: "silver", name: "Silver Sword", kind: "sword", might: 13, hit: 80, crit: 0, weight: 8, range: [1, 1], uses: 20, rank: "A", wexp: 1 },
    brave_sword: {
      id: "brave_sword", name: "Twin Sword", kind: "sword", might: 5, hit: 100, crit: 0, weight: 5, range: [1, 1], uses: 30, rank: "E", wexp: 1, brave: true,
    },
    sleep: { id: "sleep", name: "Sleep", kind: "staff", sleep: 2, range: [1, 5], uses: 3, rank: "E", wexp: 2, exp: 12 },
    heal: { id: "heal", name: "Heal", kind: "staff", heal: 10, range: [1, 1], uses: 2, rank: "E", wexp: 1, exp: 11 },
    vulnerary: { id: "vulnerary", name: "Salve", kind: "consumable", heal: 10, uses: 3 },
    door_key: { id: "door_key", name: "Door Key", kind: "consumable", opens: ["door"], uses: 1 },
    chest_key: { id: "chest_key", name: "Chest Key", kind: "consumable", opens: ["chest"], uses: 1 },
    bolt: { id: "bolt", name: "Ballista", kind: "bow", might: 8, hit: 100, crit: 0, weight: 0, range: [3, 10], uses: 99, rank: "E", wexp: 1 },
    tonic: { id: "tonic", name: "Power Tonic", kind: "consumable", boost: { stat: "str", amount: 2 }, uses: 1 },
    seal: { id: "seal", name: "Mentor Crest", kind: "consumable", promotes: true, uses: 1 },
  },
  skills: {},
};

const legend = { ".": "plains", i: "ice", f: "forest", "~": "water", "#": "wall", D: "door", C: "chest", v: "village", B: "ballista", d: "sand", o: "oasis" };

export const baseStats: Stats = { hp: 20, str: 5, mag: 0, skl: 0, spd: 5, lck: 0, def: 0, res: 0, con: 10 };

export type UnitOptions = Partial<Omit<UnitState, "stats" | "inventory">> & {
  stats?: Partial<Stats>;
  items?: Array<string | ItemStack>;
};

export function makeUnit(id: string, classId: string, faction: Faction, x: number, y: number, opts: UnitOptions = {}): UnitState {
  const { stats, items, ...rest } = opts;
  const full = { ...baseStats, ...stats };
  const inventory = (items ?? []).map((i) => (typeof i === "string" ? { itemId: i, uses: testData.items[i]!.uses } : i));
  return {
    id,
    name: id,
    classId,
    faction,
    level: 1,
    exp: 0,
    pos: { x, y },
    hp: full.hp,
    stats: full,
    inventory,
    weaponRanks: { sword: 31, lance: 31, axe: 31, bow: 31, staff: 31 },
    hasActed: false,
    hasMoved: false,
    ...rest,
  };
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
    convoy: [],
    reinforcements: [],
    villages: [],
    chests: [],
    talks: [],
  };
}
