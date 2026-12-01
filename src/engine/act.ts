// Helpers shared by the action handlers in reducer.ts and the feature modules.

import type { GameEvent } from "./actions";
import { getUnit } from "./grid";
import { MAX_INVENTORY } from "./items";
import { validatePath } from "./movement";
import type { GameData, GameState, ItemStack, Pos, UnitState } from "./types";

export type ApplyResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly error: string };

export const fail = (error: string): ApplyResult => ({ ok: false, error });
export const done = (state: GameState, events: GameEvent[]): ApplyResult => ({ ok: true, state, events });

export const CONVOY_SIZE = 100;

/** A unit of the current phase that has not acted yet. */
export function readyUnit(state: GameState, unitId: string): UnitState | { error: string } {
  const unit = getUnit(state, unitId);
  if (!unit) return { error: `No unit '${unitId}'` };
  if (unit.faction !== state.phase) return { error: `It is not ${unit.faction} phase` };
  if (unit.hasActed) return { error: `${unit.name} has already acted` };
  return unit;
}

/** Common checks for a unit moving along `path` before acting. */
export function actingUnit(
  data: GameData,
  state: GameState,
  unitId: string,
  path: readonly Pos[],
): { unit: UnitState; end: Pos; moved: GameEvent[] } | { error: string } {
  const unit = readyUnit(state, unitId);
  if ("error" in unit) return unit;
  if (unit.hasMoved && path.length > 1) return { error: `${unit.name} has already moved` };
  const problem = validatePath(data, state, unit, path);
  if (problem) return { error: problem };
  const moved: GameEvent[] = path.length > 1 ? [{ type: "unit-moved", unitId: unit.id, path }] : [];
  return { unit, end: path[path.length - 1]!, moved };
}

/**
 * Replaces the given units by id and drops any that died. A fallen carrier puts
 * down the unit it was carrying on its own tile.
 */
export function replaceUnits(state: GameState, updated: readonly UnitState[]): UnitState[] {
  const byId = new Map(updated.map((u) => [u.id, u]));
  return state.units.flatMap((u) => {
    const next = byId.get(u.id) ?? u;
    if (next.hp > 0) return [next];
    return next.carrying ? [{ ...next.carrying, pos: next.pos, hasActed: true }] : [];
  });
}

/** Gives an item to a unit, or to the convoy when the unit's inventory is full. */
export function giveItem(
  state: GameState,
  unit: UnitState,
  stack: ItemStack,
): { unit: UnitState; convoy: readonly ItemStack[]; toConvoy: boolean } {
  if (unit.inventory.length < MAX_INVENTORY) return { unit: { ...unit, inventory: [...unit.inventory, stack] }, convoy: state.convoy, toConvoy: false };
  return { unit, convoy: [...state.convoy, stack], toConvoy: true };
}

/** Replaces the terrain at `p`. */
export function setTerrain(state: GameState, p: Pos, terrain: string): GameState {
  const idx = p.y * state.map.width + p.x;
  const next = [...state.map.terrain];
  next[idx] = terrain;
  return { ...state, map: { ...state.map, terrain: next } };
}
