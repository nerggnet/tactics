// Foresight (4.3): what the enemy phase will bring if the player ends the turn now. The AI is
// deterministic, and in a puzzle (`state.sure`) every strike lands, so playing the enemy
// phase out on a copy of the state shows exactly what will happen: who moves where, whom
// they strike, for how much, and who falls. (Without `sure` it would only be a guess.)

import type { Action, GameEvent } from "./actions";
import { decideAction } from "./ai";
import { apply } from "./reducer";
import type { GameData, GameState, Pos } from "./types";

/** One enemy's (or ally's) part in the coming phase. */
export type ForeseenMove = {
  readonly unitId: string;
  readonly from: Pos;
  readonly to: Pos;
  /** Whom it attacks, if anyone, and the damage the target takes in all. */
  readonly targetId?: string;
  readonly damage?: number;
};

export type Foresight = {
  readonly moves: readonly ForeseenMove[];
  /** The player's units that would fall. */
  readonly fallen: readonly string[];
  /** How the battle would stand once the player's next phase begins (or it ended). */
  readonly outcome: GameState["outcome"];
};

/** Plays the other sides' phases out on a copy of `state` (a player phase). */
export function foresee(data: GameData, state: GameState): Foresight {
  if (state.phase !== "player" || state.outcome !== "ongoing") return { moves: [], fallen: [], outcome: state.outcome };
  const moves: ForeseenMove[] = [];
  const events: GameEvent[] = [];
  const step = (s: GameState, a: Action): GameState => {
    const r = apply(data, s, a);
    if (!r.ok) throw new Error(`foresee: ${a.type}: ${r.error}`);
    events.push(...r.events);
    return r.state;
  };
  let s = step(state, { type: "end-phase" });
  while (s.outcome === "ongoing" && s.phase !== "player") {
    for (const id of s.units.filter((u) => u.faction === s.phase).map((u) => u.id)) {
      const u = s.units.find((x) => x.id === id);
      if (s.outcome !== "ongoing" || !u || u.hasActed) continue;
      const action = decideAction(data, s, id);
      const before = s;
      s = step(s, action);
      const to = "path" in action ? action.path[action.path.length - 1]! : u.pos;
      if (action.type === "attack") {
        const target = before.units.find((x) => x.id === action.targetId)!;
        const after = s.units.find((x) => x.id === target.id);
        moves.push({ unitId: id, from: u.pos, to, targetId: target.id, damage: target.hp - (after?.hp ?? 0) });
      } else {
        moves.push({ unitId: id, from: u.pos, to });
      }
    }
    if (s.outcome === "ongoing") s = step(s, { type: "end-phase" });
  }
  const fallen = events.flatMap((e) => (e.type === "unit-died" && state.units.some((u) => u.id === e.unitId && u.faction === "player") ? [e.unitId] : []));
  return { moves, fallen, outcome: s.outcome };
}
