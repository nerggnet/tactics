// The enemy (and other AI) phase, one unit at a time: the camera pans to a unit that does
// something worth watching, then it acts. Part of the battle scene, which provides the host.

import type { Action } from "../../engine/actions";
import { decideAction } from "../../engine/ai";
import { getUnit } from "../../engine/grid";
import { canSee } from "../../engine/vision";
import type { GameData, GameState } from "../../engine/types";
import type { Cursor } from "../cursor";
import type { MapView } from "./mapView";
import { AI_FOCUS_MS, AI_GAP_MS, type Mode } from "./modes";

/** What the enemy phase needs from the battle scene. */
export type EnemyTurnHost = {
  readonly data: GameData;
  state(): GameState;
  readonly map: MapView;
  readonly cursor: Cursor;
  enterMode(mode: Mode): void;
  /** Applies an action and plays it back (see BattleScene.perform). */
  perform(action: Action, alreadyMoved: string | null, then: () => void): void;
};

/** Advances the AI phase by `dtMs`: waits, acts with the queued unit, or picks the next one. */
export function tickEnemyTurn(host: EnemyTurnHost, mode: Extract<Mode, { kind: "ai" }>, dtMs: number): void {
  mode.delay -= dtMs;
  if (mode.delay > 0) return;
  const resume = (delay: number) => () => host.enterMode({ kind: "ai", pending: mode.pending, delay, queued: null });

  if (mode.queued) {
    const action = mode.queued;
    mode.queued = null;
    host.perform(action, null, resume(AI_GAP_MS));
    return;
  }

  const id = mode.pending.shift();
  if (id === undefined) {
    host.perform({ type: "end-phase" }, null, () => {});
    return;
  }
  const state = host.state();
  const unit = getUnit(state, id);
  if (!unit || unit.hasActed) return; // died or asleep; next tick continues

  const action = decideAction(host.data, state, id);
  const end = "path" in action ? action.path[action.path.length - 1]! : unit.pos;
  const unseen = !canSee(host.map.seen, unit.pos) && !canSee(host.map.seen, end) && action.type !== "attack";
  if ((action.type === "wait" && action.path.length === 1) || unseen) {
    host.perform(action, null, resume(0)); // standing still, or moving in the dark: nothing to look at
    return;
  }
  // Pan to the unit first, then act.
  host.cursor.setTile(unit.pos);
  mode.queued = action;
  mode.delay = AI_FOCUS_MS;
}
