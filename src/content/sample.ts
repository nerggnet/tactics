// Hardcoded content for Milestone 1. Replaced by JSON + Tiled in Milestone 3.

import type { ClassDef, GameData, GameState, Stats, TerrainDef, UnitState } from "../engine/types";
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
  { id: "lord", name: "Lord", letter: "L", moveType: "foot", mov: 5 },
  { id: "cavalier", name: "Cavalier", letter: "C", moveType: "horse", mov: 7 },
  { id: "pegasus", name: "Peg. Knight", letter: "P", moveType: "flier", mov: 7 },
  { id: "brigand", name: "Brigand", letter: "B", moveType: "foot", mov: 5 },
  { id: "soldier", name: "Soldier", letter: "S", moveType: "foot", mov: 5 },
  { id: "knight", name: "Knight", letter: "K", moveType: "armor", mov: 4 },
];

const byId = <T extends { id: string }>(items: readonly T[]): Record<string, T> =>
  Object.fromEntries(items.map((i) => [i.id, i]));

export const sampleData: GameData = { terrain: byId(terrain), classes: byId(classes) };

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
  "...mm...~~.mmm.##.",
  "..mmm...~~.mm..#T#",
  ".mm^^...~~..m..#.#",
];

const stats = (hp: number, str: number, skl: number, spd: number, lck: number, def: number, res: number, con: number): Stats => ({
  hp, str, mag: 0, skl, spd, lck, def, res, con,
});

const unit = (
  id: string,
  name: string,
  classId: string,
  faction: UnitState["faction"],
  x: number,
  y: number,
  s: Stats,
): UnitState => ({ id, name, classId, faction, pos: { x, y }, hp: s.hp, stats: s, hasActed: false });

export function createSampleBattle(): GameState {
  return {
    map: parseAsciiMap(mapRows, legend),
    turn: 1,
    phase: "player",
    units: [
      unit("aren", "Aren", "lord", "player", 1, 4, stats(18, 5, 7, 8, 6, 5, 1, 6)),
      unit("bryn", "Bryn", "cavalier", "player", 2, 5, stats(21, 6, 5, 6, 3, 6, 0, 9)),
      unit("ilse", "Ilse", "pegasus", "player", 1, 6, stats(16, 4, 7, 10, 7, 3, 6, 5)),
      unit("brigand1", "Brigand", "brigand", "enemy", 12, 2, stats(20, 5, 1, 3, 0, 3, 0, 10)),
      unit("soldier1", "Soldier", "soldier", "enemy", 14, 6, stats(18, 4, 2, 2, 0, 4, 0, 6)),
      unit("varg", "Varg", "knight", "enemy", 16, 10, stats(24, 7, 4, 2, 2, 10, 1, 13)),
    ],
  };
}
