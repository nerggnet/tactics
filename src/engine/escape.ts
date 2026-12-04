// Leaving the map: the army's escape chapters (every unit out by an exit, the lord among
// them) and thieves running off with what they stole from chests.

import { actingUnit, done, fail, type ApplyResult } from "./act";
import type { Action, GameEvent } from "./actions";
import { samePos } from "./grid";
import { evaluateOutcome } from "./objectives";
import type { GameData, GameState, Pos, UnitState } from "./types";

/** The tiles `unit` can leave the map from: the escape objective's for the army, a thief's own. */
export function exitsFor(state: GameState, unit: UnitState): readonly Pos[] {
  if (unit.faction === "player") return state.objective.type === "escape" ? state.objective.at : [];
  return unit.ai === "thief" ? (unit.aiExit ?? []) : [];
}

export const canEscape = (state: GameState, unit: UnitState, at: Pos): boolean => exitsFor(state, unit).some((p) => samePos(p, at));

export function applyEscape(data: GameData, state: GameState, action: Extract<Action, { type: "escape" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  if (!canEscape(state, unit, end)) return fail(`${unit.name} cannot leave the map here`);

  const stolen = (unit.stolen ?? []).map((s) => s.itemId);
  let next: GameState = { ...state, units: state.units.filter((u) => u.id !== unit.id) };
  // The army's units (and whoever they carry) are safe once out, and stay with the army.
  if (unit.faction === "player") next = { ...next, escaped: [...(state.escaped ?? []), { ...unit, pos: end, hasActed: true }] };
  const events: GameEvent[] = [...moved, { type: "unit-escaped", unitId: unit.id, stolen }];
  const outcome = evaluateOutcome(next, []);
  if (outcome !== "ongoing") {
    next = { ...next, outcome };
    events.push({ type: "battle-ended", outcome });
  }
  return done(next, events);
}
