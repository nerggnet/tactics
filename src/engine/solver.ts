// Puzzle solving (4.3). In a puzzle every strike lands (`state.sure`) and the AI is
// deterministic, so a battle's future depends only on the player's choices. These search
// them: `solveThisTurn` looks for attacks that win before the player phase ends (trying
// each order once per position reached), and `playLine` replays a stored solution, playing
// the enemy phases in between with the AI, as the game does.

import type { Action } from "./actions";
import { decideAction } from "./ai";
import { weaponReaches } from "./items";
import { computeMoveRange, shortestPath } from "./movement";
import { apply } from "./reducer";
import { weaponChoices } from "./siege";
import { terrainIdAt } from "./grid";
import type { GameData, GameState } from "./types";

/** Every attack `unitId` could make this phase; origins that fight alike are tried once or twice. */
export function attackActions(data: GameData, state: GameState, unitId: string, perKind = 2): Action[] {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || unit.hasActed) return [];
  const range = computeMoveRange(data, state, unit, unit.hasMoved ? 0 : undefined);
  const out: Action[] = [];
  const kinds = new Map<string, number>();
  for (const key of range.stoppable) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    const origin = { x, y };
    const path = shortestPath(range, origin);
    if (!path) continue;
    for (const { slot, weapon } of weaponChoices(data, state.map, unit, origin)) {
      for (const target of state.units) {
        if (target.faction !== "enemy" || !weaponReaches(weapon, origin, target.pos)) continue;
        // Same target, weapon, distance and ground: the same fight (only blocking differs).
        const kind = `${target.id}:${slot}:${Math.abs(x - target.pos.x) + Math.abs(y - target.pos.y)}:${terrainIdAt(state.map, origin)}`;
        const seen = kinds.get(kind) ?? 0;
        if (seen >= perKind) continue;
        kinds.set(kind, seen + 1);
        out.push({ type: "attack", unitId, path, weaponSlot: slot, targetId: target.id });
      }
    }
  }
  return out;
}

/** A position, for telling apart the states the search has already been through. */
const stateKey = (s: GameState): string =>
  s.units.map((u) => `${u.id}@${u.pos.x},${u.pos.y}:${u.hp}${u.hasActed ? "!" : ""}`).join("|") + `#${s.map.terrain.join("")}`;

export type SolveResult = { readonly solution: Action[] | null; readonly nodes: number };

/** Attacks that win this player phase (or null), searching at most `maxNodes` positions. */
export function solveThisTurn(data: GameData, state: GameState, maxNodes = 100_000): SolveResult {
  const seen = new Set<string>();
  let nodes = 0;
  const search = (s: GameState): Action[] | null => {
    if (s.outcome === "victory") return [];
    if (s.outcome !== "ongoing" || nodes >= maxNodes) return null;
    const key = stateKey(s);
    if (seen.has(key)) return null;
    seen.add(key);
    nodes++;
    for (const u of s.units) {
      if (u.faction !== "player" || u.hasActed) continue;
      for (const a of attackActions(data, s, u.id)) {
        const r = apply(data, s, a);
        if (!r.ok) continue;
        const rest = search(r.state);
        if (rest) return [a, ...rest];
      }
    }
    return null;
  };
  const solution = search(state);
  return { solution, nodes };
}

/**
 * Plays a line of player actions from `state`; an `end-phase` in it ends the player phase,
 * and the other sides then play with the AI until the player's next phase.
 */
export function playLine(data: GameData, state: GameState, line: readonly Action[]): GameState {
  let s = state;
  const step = (a: Action) => {
    const r = apply(data, s, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.error}`);
    s = r.state;
  };
  for (const a of line) {
    if (s.outcome !== "ongoing") break;
    step(a);
    if (a.type !== "end-phase") continue;
    while (s.outcome === "ongoing" && s.phase !== "player") {
      for (const id of s.units.filter((u) => u.faction === s.phase).map((u) => u.id)) {
        const u = s.units.find((x) => x.id === id);
        if (s.outcome !== "ongoing" || !u || u.hasActed) continue;
        step(decideAction(data, s, id));
      }
      if (s.outcome === "ongoing") step({ type: "end-phase" });
    }
  }
  return s;
}
