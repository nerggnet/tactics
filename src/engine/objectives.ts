import { samePos } from "./grid";
import type { GameState, Objective, Outcome, Pos, UnitState } from "./types";

/**
 * Win/loss after an action. `died` are the units that died during that action
 * (dead units are already removed from `state`).
 */
export function evaluateOutcome(state: GameState, died: readonly UnitState[]): Outcome {
  const lordDied = died.some((u) => u.faction === "player" && u.isLord);
  const playersLeft = state.units.some((u) => u.faction === "player");
  if (lordDied) return "defeat";
  // A puzzle (4.3) where nobody may fall.
  if (state.limit?.noneFall && died.some((u) => u.faction === "player")) return "defeat";
  // Escape: won once nobody is left on the map, as long as the lord got out.
  if (state.objective.type === "escape") return playersLeft ? "ongoing" : state.escaped?.some((u) => u.isLord) ? "victory" : "defeat";
  if (!playersLeft) return "defeat";

  switch (state.objective.type) {
    case "rout":
      return state.units.some((u) => u.faction === "enemy") ? "ongoing" : "victory";
    case "defeat": {
      const targetId = state.objective.targetId;
      return died.some((u) => u.id === targetId) ? "victory" : "ongoing";
    }
    case "defend": {
      const at = state.objective.at;
      if (state.units.some((u) => u.faction === "enemy" && samePos(u.pos, at))) return "defeat";
      return noEnemiesLeft(state, state.objective.turns) ? "victory" : "ongoing";
    }
    case "survive":
      // Won by the turn count, or early once there is nobody left to survive.
      return noEnemiesLeft(state, state.objective.turns) ? "victory" : "ongoing";
    case "arrive": {
      const at = state.objective.at;
      return state.units.some((u) => u.faction === "player" && u.isLord && samePos(u.pos, at)) ? "victory" : "ongoing";
    }
    case "seize":
      return "ongoing"; // won by the Seize action, not by kills
    case "escort": {
      const { at } = state.objective;
      const ids = escortees(state.objective);
      if (died.some((u) => ids.includes(u.id))) return "defeat";
      const arrived = (id: string) => state.units.some((u) => u.id === id && at.some((p) => samePos(p, u.pos)));
      return ids.every(arrived) ? "victory" : "ongoing";
    }
  }
}

/** When the tide turns next, for the objective screen; null without a tide. */
export function tideTurn(state: GameState): { turn: number; rising: boolean } | null {
  const tide = state.tide;
  if (!tide) return null;
  return { turn: nextChange(state.turn, tide.every), rising: !tide.high };
}

/** When a sandstorm blows in or dies down next; null on maps without them. */
export function stormTurn(state: GameState): { turn: number; blowing: boolean } | null {
  const storm = state.storm;
  if (!storm) return null;
  return { turn: nextChange(state.turn, storm.every), blowing: !storm.blowing };
}

/** The first turn after `turn` that starts a new half of an `every`-turn cycle. */
const nextChange = (turn: number, every: number): number => (Math.floor((turn - 1) / every) + 1) * every + 1;

/** No enemy on the map, and none still to arrive by the last turn of the objective. */
const noEnemiesLeft = (state: GameState, lastTurn: number): boolean =>
  !state.units.some((u) => u.faction === "enemy") && !state.reinforcements.some((r) => r.turn <= lastTurn && r.unit.faction === "enemy");

/** Everyone an escort objective must bring to the goal: its unit and any others. */
export const escortees = (objective: Extract<Objective, { type: "escort" }>): readonly string[] => [objective.unitId, ...(objective.others ?? [])];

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
    case "escape": {
      const out = state.escaped?.length ?? 0;
      return `Escape by the marked tiles${out > 0 ? ` (${out} out)` : ""}`;
    }
    case "escort": {
      const names = escortees(objective).map((id) => state.units.find((u) => u.id === id)?.name ?? "them");
      const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
      return `Bring ${who} safely to the marked tiles`;
    }
    case "defend": {
      const left = Math.max(0, objective.turns - turn + 1);
      return `Defend the marked tile (${left} turns left)`;
    }
  }
}
