// Bonds (supports) in battle: bonded units fight better near each other, and grow closer
// by standing and fighting side by side. Which pairs exist, and their ranks, come from the
// campaign (see content/supports.ts); a battle only carries the deployed pairs.

import { manhattan } from "./grid";
import type { BattleBond, GameState, UnitState } from "./types";

/** A partner within this many tiles gives its bonus. */
export const BOND_RANGE = 3;
/** Hit and avoid per rank of a nearby partner (C = 1, B = 2, A = 3). */
export const BOND_BONUS = 5;

/** The other unit of `bond`, if `unitId` is in it. */
const partnerOf = (bond: BattleBond, unitId: string): string | null => (bond.a === unitId ? bond.b : bond.b === unitId ? bond.a : null);

/**
 * Hit and avoid `unit` gets from bonded partners within BOND_RANGE of it. `unit.pos` may be
 * a tile it is only thinking of moving to (forecasts); partners are where `state` has them.
 */
export function bondBonus(state: GameState, unit: UnitState): number {
  let bonus = 0;
  for (const bond of state.bonds ?? []) {
    const partnerId = bond.level > 0 ? partnerOf(bond, unit.id) : null;
    const partner = partnerId ? state.units.find((u) => u.id === partnerId && u.faction === unit.faction) : undefined;
    if (partner && manhattan(partner.pos, unit.pos) <= BOND_RANGE) bonus += bond.level * BOND_BONUS;
  }
  return bonus;
}

/** Bonds with a point more for every pair `earns` (given both units, as they stand now). */
function award(state: GameState, earns: (a: UnitState, b: UnitState) => boolean): Pick<GameState, "bonds"> {
  if (!state.bonds) return {};
  const at = new Map(state.units.map((u) => [u.id, u]));
  return {
    bonds: state.bonds.map((bond) => {
      const [a, b] = [at.get(bond.a), at.get(bond.b)];
      return a && b && earns(a, b) ? { ...bond, points: bond.points + 1 } : bond;
    }),
  };
}

const adjacent = (a: UnitState, b: UnitState) => manhattan(a.pos, b.pos) === 1;

/** After a fight: a point for each fighter (by id) whose partner stands next to it. */
export function bondsAfterFight(state: GameState, fighterIds: readonly string[]): Pick<GameState, "bonds"> {
  return award(state, (a, b) => adjacent(a, b) && (fighterIds.includes(a.id) || fighterIds.includes(b.id)));
}

/** At the end of the player phase: a point for each pair standing side by side. */
export function bondsAtPhaseEnd(state: GameState): Pick<GameState, "bonds"> {
  return award(state, adjacent);
}
