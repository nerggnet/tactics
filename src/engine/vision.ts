// Fog of war (a fog map, a sandstorm, or night on a map with day and night). The player sees
// the tiles within vision range of their own and allied units; enemies (and the AI) always
// see everything, as in the classic games.

import { getClass, inBounds, posKey } from "./grid";
import type { GameData, GameState, Pos, UnitState } from "./types";

export const DEFAULT_VISION = 3;
/** How far anyone sees in a sandstorm. */
export const STORM_VISION = 1;

export const visionOf = (data: GameData, unit: UnitState): number => getClass(data, unit.classId).vision ?? DEFAULT_VISION;

/** Keys of every tile the player side can see; null when the map has no fog (everything is visible). */
export function visibleTiles(data: GameData, state: GameState): ReadonlySet<string> | null {
  const storm = state.storm?.blowing === true;
  if (!state.fog && !storm && state.daylight?.night !== true) return null;
  const seen = new Set<string>();
  for (const u of state.units) {
    if (u.faction === "enemy") continue;
    const r = storm ? Math.min(STORM_VISION, visionOf(data, u)) : visionOf(data, u);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r + Math.abs(dy); dx <= r - Math.abs(dy); dx++) {
        const p = { x: u.pos.x + dx, y: u.pos.y + dy };
        if (inBounds(state.map, p)) seen.add(posKey(p));
      }
    }
  }
  return seen;
}

/** Whether the player can see the tile `p` (always true without fog). */
export const canSee = (visible: ReadonlySet<string> | null, p: Pos): boolean => visible === null || visible.has(posKey(p));
