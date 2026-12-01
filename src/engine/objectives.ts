import type { GameState, Outcome, UnitState } from "./types";

/**
 * Win/loss after an action. `died` are the units that died during that action
 * (dead units are already removed from `state`).
 */
export function evaluateOutcome(state: GameState, died: readonly UnitState[]): Outcome {
  const lordDied = died.some((u) => u.faction === "player" && u.isLord);
  const playersLeft = state.units.some((u) => u.faction === "player");
  if (lordDied || !playersLeft) return "defeat";

  switch (state.objective.type) {
    case "rout":
      return state.units.some((u) => u.faction === "enemy") ? "ongoing" : "victory";
  }
}
