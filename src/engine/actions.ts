import type { Faction, Pos } from "./types";

/** Everything a player (or the AI) can ask the engine to do. */
export type Action =
  /** Move along `path` (path[0] = current position; a 1-tile path means "stay") and end the unit's turn. */
  | { readonly type: "wait"; readonly unitId: string; readonly path: readonly Pos[] }
  /** End the current faction's phase. */
  | { readonly type: "end-phase" };

/** Semantic results of an action, for the presentation layer to animate. */
export type GameEvent =
  | { readonly type: "unit-moved"; readonly unitId: string; readonly path: readonly Pos[] }
  | { readonly type: "unit-waited"; readonly unitId: string }
  | { readonly type: "phase-started"; readonly phase: Faction; readonly turn: number };
