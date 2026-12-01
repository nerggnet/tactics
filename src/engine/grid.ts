import type { ClassDef, Faction, GameData, GameState, MapState, Pos, TerrainDef, UnitState } from "./types";

export const posKey = (p: Pos): string => `${p.x},${p.y}`;

export const samePos = (a: Pos, b: Pos): boolean => a.x === b.x && a.y === b.y;

export const manhattan = (a: Pos, b: Pos): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export const inBounds = (map: MapState, p: Pos): boolean =>
  p.x >= 0 && p.y >= 0 && p.x < map.width && p.y < map.height;

/** Orthogonal neighbours inside the map, in a fixed order (up, right, down, left). */
export function neighbors(map: MapState, p: Pos): Pos[] {
  const candidates: Pos[] = [
    { x: p.x, y: p.y - 1 },
    { x: p.x + 1, y: p.y },
    { x: p.x, y: p.y + 1 },
    { x: p.x - 1, y: p.y },
  ];
  return candidates.filter((c) => inBounds(map, c));
}

export function terrainIdAt(map: MapState, p: Pos): string {
  const id = inBounds(map, p) ? map.terrain[p.y * map.width + p.x] : undefined;
  if (id === undefined) throw new Error(`No terrain at ${posKey(p)}`);
  return id;
}

export function getTerrain(data: GameData, id: string): TerrainDef {
  const t = data.terrain[id];
  if (!t) throw new Error(`Unknown terrain '${id}'`);
  return t;
}

export function getClass(data: GameData, id: string): ClassDef {
  const c = data.classes[id];
  if (!c) throw new Error(`Unknown class '${id}'`);
  return c;
}

export const terrainAt = (data: GameData, map: MapState, p: Pos): TerrainDef =>
  getTerrain(data, terrainIdAt(map, p));

export const unitAt = (state: GameState, p: Pos): UnitState | undefined =>
  state.units.find((u) => samePos(u.pos, p));

export const getUnit = (state: GameState, id: string): UnitState | undefined =>
  state.units.find((u) => u.id === id);

/** Player and allied NPCs are friendly to each other; enemies are hostile to both. */
export const areAllied = (a: Faction, b: Faction): boolean =>
  a === b || (a !== "enemy" && b !== "enemy");
