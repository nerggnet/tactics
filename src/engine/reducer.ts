import type { Action, GameEvent } from "./actions";
import { getUnit } from "./grid";
import { validatePath } from "./movement";
import type { Faction, GameData, GameState } from "./types";

export type ApplyResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly error: string };

const PHASE_ORDER: readonly Faction[] = ["player", "enemy", "ally"];

const fail = (error: string): ApplyResult => ({ ok: false, error });

/** The single entry point for changing game state. Pure: never mutates `state`. */
export function apply(data: GameData, state: GameState, action: Action): ApplyResult {
  switch (action.type) {
    case "wait":
      return applyWait(data, state, action);
    case "end-phase":
      return applyEndPhase(state);
  }
}

function applyWait(data: GameData, state: GameState, action: Extract<Action, { type: "wait" }>): ApplyResult {
  const unit = getUnit(state, action.unitId);
  if (!unit) return fail(`No unit '${action.unitId}'`);
  if (unit.faction !== state.phase) return fail(`It is not ${unit.faction} phase`);
  if (unit.hasActed) return fail(`${unit.name} has already acted`);

  const problem = validatePath(data, state, unit, action.path);
  if (problem) return fail(problem);

  const end = action.path[action.path.length - 1]!;
  const units = state.units.map((u) => (u.id === unit.id ? { ...u, pos: end, hasActed: true } : u));

  const events: GameEvent[] = [];
  if (action.path.length > 1) events.push({ type: "unit-moved", unitId: unit.id, path: action.path });
  events.push({ type: "unit-waited", unitId: unit.id });
  return { ok: true, state: { ...state, units }, events };
}

/** Next faction (in phase order) that has living units, wrapping around to a new turn. */
export function nextPhase(state: GameState): { phase: Faction; turn: number } {
  const start = PHASE_ORDER.indexOf(state.phase);
  for (let step = 1; step <= PHASE_ORDER.length; step++) {
    const idx = (start + step) % PHASE_ORDER.length;
    const phase = PHASE_ORDER[idx]!;
    const wrapped = start + step >= PHASE_ORDER.length;
    if (phase === "player" || state.units.some((u) => u.faction === phase)) {
      return { phase, turn: wrapped ? state.turn + 1 : state.turn };
    }
  }
  return { phase: state.phase, turn: state.turn };
}

function applyEndPhase(state: GameState): ApplyResult {
  const { phase, turn } = nextPhase(state);
  // At every phase change all units return to their ready state (GBA behaviour:
  // player units un-grey when the enemy phase begins).
  const units = state.units.map((u) => (u.hasActed ? { ...u, hasActed: false } : u));
  return {
    ok: true,
    state: { ...state, units, phase, turn },
    events: [{ type: "phase-started", phase, turn }],
  };
}

/** True when every unit of the current phase's faction has acted. */
export function isPhaseComplete(state: GameState): boolean {
  return state.units.filter((u) => u.faction === state.phase).every((u) => u.hasActed);
}
