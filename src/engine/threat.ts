import { posKey } from "./grid";
import { attackTilesFrom } from "./items";
import { computeMoveRange, type MoveRange } from "./movement";
import type { GameData, GameState, UnitState } from "./types";

export type Threat = {
  /** Tiles the unit can move through (blue). */
  readonly move: ReadonlySet<string>;
  /** Additional tiles it can attack after moving (red); excludes `move`. */
  readonly attack: ReadonlySet<string>;
};

/** Everything a unit can reach and hit this turn, respecting its AI profile. */
export function unitThreat(data: GameData, state: GameState, unit: UnitState, range?: MoveRange): Threat {
  const stationary = unit.faction !== "player" && unit.ai === "stationary";
  const r = stationary ? null : (range ?? computeMoveRange(data, state, unit));

  const move = new Set<string>(r ? r.nodes.keys() : [posKey(unit.pos)]);
  const origins = r ? [...r.nodes.values()].filter((n) => r.stoppable.has(posKey(n.pos))).map((n) => n.pos) : [unit.pos];

  const attack = new Set<string>();
  for (const origin of origins) {
    for (const key of attackTilesFrom(data, state.map, unit, origin)) {
      if (!move.has(key)) attack.add(key);
    }
  }
  return { move, attack };
}
