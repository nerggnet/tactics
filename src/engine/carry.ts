// Rescue and Drop (GBA rules): a unit can carry an adjacent ally whose Con does not
// exceed its Aid. While carrying, the rescuer's Skl and Spd are halved (see combat.ts).

import { actingUnit, done, fail, replaceUnits, type ApplyResult } from "./act";
import type { Action } from "./actions";
import { getClass, getUnit, manhattan, neighbors, unitAt } from "./grid";
import { enterCost } from "./movement";
import type { GameData, GameState, Pos, UnitState } from "./types";

/** Aid: infantry Con − 1; mounted and flying units 25 − Con. */
export function aid(data: GameData, unit: UnitState): number {
  const moveType = getClass(data, unit.classId).moveType;
  return moveType === "horse" || moveType === "flier" ? 25 - unit.stats.con : unit.stats.con - 1;
}

export function canRescue(data: GameData, rescuer: UnitState, target: UnitState): boolean {
  return (
    rescuer.id !== target.id &&
    rescuer.faction === target.faction &&
    !rescuer.carrying &&
    !target.carrying &&
    target.stats.con <= aid(data, rescuer)
  );
}

/** Allies next to `at` that `unit` could rescue. */
export function rescueTargets(data: GameData, state: GameState, unit: UnitState, at: Pos): UnitState[] {
  return state.units.filter((u) => manhattan(u.pos, at) === 1 && canRescue(data, unit, u));
}

/** Free tiles next to `at` where the carried unit could be put down. */
export function dropTiles(data: GameData, state: GameState, carrier: UnitState, at: Pos): Pos[] {
  const carried = carrier.carrying;
  if (!carried) return [];
  // The carrier's own starting tile counts as free once it has moved away.
  return neighbors(state.map, at).filter((p) => {
    const occupant = unitAt(state, p);
    return (!occupant || occupant.id === carrier.id) && enterCost(data, state, carried, p) !== null;
  });
}

export function applyRescue(data: GameData, state: GameState, action: Extract<Action, { type: "rescue" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  const target = getUnit(state, action.targetId);
  if (!target || manhattan(target.pos, end) !== 1) return fail("Nobody adjacent to rescue");
  if (!canRescue(data, unit, target)) return fail(`${unit.name} cannot rescue ${target.name}`);

  const carried: UnitState = { ...target, hasActed: true, hasMoved: true };
  const units = replaceUnits(state, [{ ...unit, pos: end, hasActed: true, carrying: carried }]).filter((u) => u.id !== target.id);
  return done({ ...state, units }, [...moved, { type: "rescued", unitId: unit.id, targetId: target.id }]);
}

export function applyDrop(data: GameData, state: GameState, action: Extract<Action, { type: "drop" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  const carried = unit.carrying;
  if (!carried) return fail(`${unit.name} is not carrying anyone`);
  if (manhattan(end, action.at) !== 1) return fail("Drop next to the carrier");
  const occupant = unitAt(state, action.at);
  if ((occupant && occupant.id !== unit.id) || enterCost(data, state, carried, action.at) === null) return fail("Cannot drop there");

  const { carrying: _, ...rest } = unit;
  const units = [...replaceUnits(state, [{ ...rest, pos: end, hasActed: true }]), { ...carried, pos: action.at, hasActed: true }];
  return done({ ...state, units }, [...moved, { type: "dropped", unitId: unit.id, targetId: carried.id, at: action.at }]);
}
