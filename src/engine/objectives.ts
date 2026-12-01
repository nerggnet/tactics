import { samePos } from "./grid";
import type { GameState, Objective, Outcome, Pos, UnitState } from "./types";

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
    case "defeat": {
      const targetId = state.objective.targetId;
      return died.some((u) => u.id === targetId) ? "victory" : "ongoing";
    }
    case "defend": {
      const at = state.objective.at;
      return state.units.some((u) => u.faction === "enemy" && samePos(u.pos, at)) ? "defeat" : "ongoing";
    }
    case "arrive": {
      const at = state.objective.at;
      return state.units.some((u) => u.faction === "player" && u.isLord && samePos(u.pos, at)) ? "victory" : "ongoing";
    }
    case "seize":
    case "survive":
      return "ongoing"; // won by the Seize action / by the turn count, not by kills
  }
}

/** Whether `unit` may seize when standing on `at`. */
export function canSeize(objective: Objective, unit: UnitState, at: Pos): boolean {
  return objective.type === "seize" && unit.faction === "player" && unit.isLord === true && samePos(objective.at, at);
}

/** Human-readable objective, e.g. for the map menu. */
export function describeObjective(state: GameState): string {
  const { objective, turn } = state;
  switch (objective.type) {
    case "defeat": {
      const target = state.units.find((u) => u.id === objective.targetId);
      return `Defeat ${target?.name ?? "the commander"}`;
    }
    case "rout":
      return "Defeat all enemies";
    case "seize":
      return "Seize the marked tile with your lord";
    case "survive": {
      const left = Math.max(0, objective.turns - turn + 1);
      return `Survive ${objective.turns} turns (${left} left)`;
    }
    case "arrive":
      return "Bring your lord to the marked tile";
    case "defend": {
      const left = Math.max(0, objective.turns - turn + 1);
      return `Defend the marked tile (${left} turns left)`;
    }
  }
}
