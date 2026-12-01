// How dangerous a tile is for a unit: which hostile units could reach and hit it next
// phase, and how much damage they would do. Shared by the enemy AI (retreating, keeping
// healers safe) and the campaign simulation's careful player.

import { forecast } from "./combat";
import { areAllied, posKey, samePos } from "./grid";
import { unitThreat } from "./threat";
import type { GameData, GameState, Pos, UnitState } from "./types";

/** Hostile units of `unit`, plus enemy reinforcements arriving at the start of this turn's enemy phase (a player knows where they come from). */
export function hostilesOf(state: GameState, unit: UnitState): UnitState[] {
  const onMap = state.units.filter((u) => !areAllied(u.faction, unit.faction));
  if (unit.faction === "enemy") return onMap;
  const arriving = state.reinforcements
    .filter((r) => r.turn <= state.turn && !state.units.some((u) => samePos(u.pos, r.unit.pos)))
    .map((r) => r.unit);
  return [...onMap, ...arriving];
}

/** For each hostile of `unit`: every tile it can reach or hit next phase. */
export function threatMap(data: GameData, state: GameState, unit: UnitState): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const h of hostilesOf(state, unit)) {
    const t = unitThreat(data, state, h);
    out.set(h.id, new Set([...t.move, ...t.attack]));
  }
  return out;
}

/**
 * Damage `unit` could take on `tile` from every hostile that can reach it: expected
 * (hit chance weighed in), or the worst case (every strike hits, crits weighed in).
 */
export function exposure(
  data: GameData,
  state: GameState,
  unit: UnitState,
  tile: Pos,
  threats: ReadonlyMap<string, Set<string>>,
  { ignore, worst = false }: { ignore?: string | undefined; worst?: boolean } = {},
): number {
  const key = posKey(tile);
  const placed = { ...unit, pos: tile };
  const moved = { ...state, units: state.units.map((u) => (u.id === unit.id ? placed : u)) };
  let total = 0;
  for (const h of hostilesOf(state, unit)) {
    if (h.id === ignore || h.sleep || !threats.get(h.id)?.has(key)) continue;
    const f = forecast(data, moved, h, placed);
    total += worst
      ? f.attacker.hit > 0
        ? f.attacker.damage * f.attacker.strikes * (1 + (2 * f.attacker.crit) / 100)
        : 0
      : f.attacker.damage * f.attacker.strikes * (f.attacker.hit / 100);
  }
  return total;
}
