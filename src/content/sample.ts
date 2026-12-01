// Hardcoded content for Milestones 1–2. Replaced by JSON + Tiled in Milestone 3.

import type { AiProfile, ClassDef, GameData, GameState, ItemDef, Stats, TerrainDef, UnitState } from "../engine/types";
import { parseAsciiMap } from "./ascii";

const cost = (foot: number | null, armor: number | null, horse: number | null, flier: number | null) => ({
  foot,
  armor,
  horse,
  flier,
});

const terrain: TerrainDef[] = [
  { id: "plains", name: "Plains", avoid: 0, def: 0, moveCost: cost(1, 1, 1, 1) },
  { id: "forest", name: "Forest", avoid: 20, def: 1, moveCost: cost(2, 2, 3, 1) },
  { id: "mountain", name: "Mountain", avoid: 30, def: 1, moveCost: cost(4, null, null, 1) },
  { id: "peak", name: "Peak", avoid: 40, def: 2, moveCost: cost(null, null, null, 1) },
  { id: "water", name: "River", avoid: 0, def: 0, moveCost: cost(null, null, null, 1) },
  { id: "bridge", name: "Bridge", avoid: 0, def: 0, moveCost: cost(1, 1, 1, 1) },
  { id: "wall", name: "Wall", avoid: 0, def: 0, moveCost: cost(null, null, null, null) },
  { id: "fort", name: "Fort", avoid: 20, def: 2, moveCost: cost(2, 2, 2, 2) },
  { id: "village", name: "Village", avoid: 10, def: 0, moveCost: cost(1, 1, 1, 1) },
  { id: "throne", name: "Throne", avoid: 30, def: 3, moveCost: cost(1, 1, 1, 1) },
];

const classes: ClassDef[] = [
  { id: "lord", name: "Lord", letter: "L", moveType: "foot", mov: 5, weaponTypes: ["sword"] },
  { id: "cavalier", name: "Cavalier", letter: "C", moveType: "horse", mov: 7, weaponTypes: ["sword", "lance"] },
  { id: "pegasus", name: "Peg. Knight", letter: "P", moveType: "flier", mov: 7, weaponTypes: ["lance"] },
  { id: "archer", name: "Archer", letter: "A", moveType: "foot", mov: 5, weaponTypes: ["bow"] },
  { id: "brigand", name: "Brigand", letter: "B", moveType: "foot", mov: 5, weaponTypes: ["axe"] },
  { id: "soldier", name: "Soldier", letter: "S", moveType: "foot", mov: 5, weaponTypes: ["lance"] },
  { id: "knight", name: "Knight", letter: "K", moveType: "armor", mov: 4, weaponTypes: ["lance"] },
];

const weapon = (
  id: string,
  name: string,
  kind: ItemDef["kind"],
  might: number,
  hit: number,
  crit: number,
  weight: number,
  range: [number, number],
  uses: number,
  extra: Partial<ItemDef> = {},
): ItemDef => ({ id, name, kind, might, hit, crit, weight, range, uses, ...extra });

const items: ItemDef[] = [
  weapon("iron_sword", "Iron Sword", "sword", 5, 90, 0, 5, [1, 1], 46),
  weapon("iron_lance", "Iron Lance", "lance", 7, 80, 0, 8, [1, 1], 45),
  weapon("slim_lance", "Slim Lance", "lance", 4, 85, 5, 4, [1, 1], 30),
  weapon("javelin", "Javelin", "lance", 6, 65, 0, 11, [1, 2], 20),
  weapon("iron_axe", "Iron Axe", "axe", 8, 75, 0, 10, [1, 1], 45),
  weapon("iron_bow", "Iron Bow", "bow", 6, 85, 0, 5, [2, 2], 45, { effective: ["flier"] }),
];

const byId = <T extends { id: string }>(list: readonly T[]): Record<string, T> =>
  Object.fromEntries(list.map((i) => [i.id, i]));

export const sampleData: GameData = { terrain: byId(terrain), classes: byId(classes), items: byId(items) };

const legend: Record<string, string> = {
  ".": "plains",
  f: "forest",
  m: "mountain",
  "^": "peak",
  "~": "water",
  "=": "bridge",
  "#": "wall",
  F: "fort",
  v: "village",
  T: "throne",
};

// 18×12 — larger than the 15×10 screen so the camera has to scroll.
const mapRows = [
  "^^mm..f.~~....ff..",
  "^mm...ff~~..f.....",
  "mm..v...~~........",
  "m.......==....f...",
  "...ff...~~...fff..",
  "...f....~~....f...",
  "........~~.....F..",
  ".ff.....==........",
  ".f..m...~~..mm....",
  "...mm...~~.mmm.#.#",
  "..mmm...~~.mm..#T#",
  ".mm^^...~~..m..###",
];

const stats = (hp: number, str: number, skl: number, spd: number, lck: number, def: number, res: number, con: number): Stats => ({
  hp, str, mag: 0, skl, spd, lck, def, res, con,
});

type UnitSpec = {
  id: string;
  name: string;
  classId: string;
  faction: UnitState["faction"];
  at: [number, number];
  stats: Stats;
  items: string[];
  isLord?: boolean;
  ai?: AiProfile;
};

function unit({ id, name, classId, faction, at: [x, y], stats: s, items: itemIds, ...flags }: UnitSpec): UnitState {
  const inventory = itemIds.map((itemId) => ({ itemId, uses: sampleData.items[itemId]!.uses }));
  return { id, name, classId, faction, pos: { x, y }, hp: s.hp, stats: s, inventory, hasActed: false, ...flags };
}

/** A fresh battle; pass a seed for reproducible RNG, otherwise one is picked at random. */
export function createSampleBattle(seed: number = (Math.random() * 2 ** 32) >>> 0): GameState {
  return {
    map: parseAsciiMap(mapRows, legend),
    turn: 1,
    phase: "player",
    objective: { type: "rout" },
    outcome: "ongoing",
    rng: seed,
    units: [
      unit({ id: "aren", name: "Aren", classId: "lord", faction: "player", at: [1, 4], stats: stats(18, 5, 7, 8, 6, 5, 1, 6), items: ["iron_sword"], isLord: true }),
      unit({ id: "bryn", name: "Bryn", classId: "cavalier", faction: "player", at: [2, 5], stats: stats(21, 6, 5, 6, 3, 6, 0, 9), items: ["iron_lance", "iron_sword"] }),
      unit({ id: "ilse", name: "Ilse", classId: "pegasus", faction: "player", at: [1, 6], stats: stats(16, 4, 7, 10, 7, 3, 6, 5), items: ["slim_lance"] }),
      unit({ id: "tove", name: "Tove", classId: "archer", faction: "player", at: [2, 3], stats: stats(17, 5, 6, 6, 4, 4, 1, 7), items: ["iron_bow"] }),
      unit({ id: "brigand1", name: "Brigand", classId: "brigand", faction: "enemy", at: [12, 2], stats: stats(20, 5, 1, 3, 0, 3, 0, 10), items: ["iron_axe"] }),
      unit({ id: "brigand2", name: "Brigand", classId: "brigand", faction: "enemy", at: [11, 7], stats: stats(20, 5, 1, 3, 0, 3, 0, 10), items: ["iron_axe"] }),
      unit({ id: "soldier1", name: "Soldier", classId: "soldier", faction: "enemy", at: [14, 6], stats: stats(18, 4, 2, 2, 0, 4, 0, 6), items: ["iron_lance"] }),
      unit({ id: "archer1", name: "Archer", classId: "archer", faction: "enemy", at: [13, 4], stats: stats(16, 4, 3, 3, 0, 3, 0, 7), items: ["iron_bow"] }),
      unit({ id: "varg", name: "Varg", classId: "knight", faction: "enemy", at: [16, 10], stats: stats(24, 7, 4, 2, 2, 10, 1, 13), items: ["javelin"], ai: "stationary" }),
    ],
  };
}
