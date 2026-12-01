// Shared fixtures for engine tests.

import { parseAsciiMap } from "../content/ascii";
import type { Faction, GameData, GameState, UnitState } from "./types";

export const testData: GameData = {
  terrain: {
    plains: { id: "plains", name: "Plains", avoid: 0, def: 0, moveCost: { foot: 1, armor: 1, horse: 1, flier: 1 } },
    forest: { id: "forest", name: "Forest", avoid: 20, def: 1, moveCost: { foot: 2, armor: 2, horse: 3, flier: 1 } },
    water: { id: "water", name: "Water", avoid: 0, def: 0, moveCost: { foot: null, armor: null, horse: null, flier: 1 } },
    wall: { id: "wall", name: "Wall", avoid: 0, def: 0, moveCost: { foot: null, armor: null, horse: null, flier: null } },
  },
  classes: {
    walker: { id: "walker", name: "Walker", letter: "W", moveType: "foot", mov: 3 },
    rider: { id: "rider", name: "Rider", letter: "R", moveType: "horse", mov: 3 },
    flyer: { id: "flyer", name: "Flyer", letter: "F", moveType: "flier", mov: 3 },
  },
};

const legend = { ".": "plains", f: "forest", "~": "water", "#": "wall" };

export function makeUnit(id: string, classId: string, faction: Faction, x: number, y: number): UnitState {
  const stats = { hp: 10, str: 1, mag: 0, skl: 1, spd: 1, lck: 1, def: 1, res: 1, con: 5 };
  return { id, name: id, classId, faction, pos: { x, y }, hp: 10, stats, hasActed: false };
}

export function makeState(rows: string[], units: UnitState[]): GameState {
  return { map: parseAsciiMap(rows, legend), units, turn: 1, phase: "player" };
}
