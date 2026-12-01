// Enemy AI. Produces ordinary Actions, so its turns go through the same reducer
// as the player's and are fully deterministic for a given state.

import type { Action } from "./actions";
import { forecast, type Forecast } from "./combat";
import { areAllied, getUnit, manhattan, posKey } from "./grid";
import { equip, getItem, usableWeaponSlots, weaponReaches } from "./items";
import { computeMoveRange, shortestPath, unitMov } from "./movement";
import type { GameData, GameState, Pos, UnitState } from "./types";

/** Chooses the action for a computer-controlled unit whose turn it is. */
export function decideAction(data: GameData, state: GameState, unitId: string): Action {
  const unit = getUnit(state, unitId);
  if (!unit) throw new Error(`No unit '${unitId}'`);
  const stationary = unit.ai === "stationary";
  const range = computeMoveRange(data, state, unit);

  // 1. Best attack from any tile we can stop on (or from where we stand, if stationary).
  const origins: Pos[] = stationary
    ? [unit.pos]
    : [...range.nodes.values()].filter((n) => range.stoppable.has(posKey(n.pos))).map((n) => n.pos);
  const hostiles = state.units.filter((u) => !areAllied(u.faction, unit.faction));

  let best: { score: number; origin: Pos; slot: number; targetId: string } | null = null;
  for (const origin of origins) {
    for (const slot of usableWeaponSlots(data, unit)) {
      const item = getItem(data, unit.inventory[slot]!.itemId);
      for (const target of hostiles) {
        if (!weaponReaches(item, origin, target.pos)) continue;
        const attacker = equip({ ...unit, pos: origin }, slot);
        const score = scoreAttack(forecast(data, state, attacker, target));
        if (!best || score > best.score) best = { score, origin, slot, targetId: target.id };
      }
    }
  }

  if (best) {
    const path = stationary ? [unit.pos] : shortestPath(range, best.origin);
    if (!path) throw new Error("AI chose an unreachable tile");
    return { type: "attack", unitId: unit.id, path, weaponSlot: best.slot, targetId: best.targetId };
  }

  // 2. Nothing to attack: advance toward the nearest hostile unit.
  const path = stationary ? [unit.pos] : approachPath(data, state, unit, hostiles);
  return { type: "wait", unitId: unit.id, path };
}

/** Probability of landing at least `needed` of `strikes` hits with chance `p` each. */
function chanceOfHits(p: number, strikes: number, needed: number): number {
  if (needed <= 0) return 1;
  if (needed > strikes) return 0;
  if (strikes === 1) return p;
  return needed === 1 ? 1 - (1 - p) ** 2 : p * p;
}

/**
 * Higher is better. Values expected damage dealt, strongly prefers likely kills,
 * and discounts expected counter-damage.
 */
export function scoreAttack(f: Forecast): number {
  const a = f.attacker;
  const d = f.defender;
  const pHit = a.hit / 100;
  const dealt = Math.min(d.hp, a.damage * a.strikes) * pHit;
  const needed = a.damage > 0 ? Math.ceil(d.hp / a.damage) : Infinity;
  const pKill = chanceOfHits(pHit, a.strikes, needed);
  const taken = Math.min(a.hp, d.damage * d.strikes) * (d.hit / 100);
  return dealt + 40 * pKill - 0.5 * taken + 0.01 * a.hit;
}

/**
 * Path toward the closest reachable tile from which the unit could attack a
 * hostile (adjacent tiles if it has no weapon), cut off at this turn's Mov.
 */
function approachPath(data: GameData, state: GameState, unit: UnitState, hostiles: readonly UnitState[]): Pos[] {
  const far = computeMoveRange(data, state, unit, Infinity);
  const weapons = usableWeaponSlots(data, unit).map((slot) => getItem(data, unit.inventory[slot]!.itemId));
  const canAttackFrom = (p: Pos) =>
    hostiles.some((h) => (weapons.length > 0 ? weapons.some((w) => weaponReaches(w, p, h.pos)) : manhattan(h.pos, p) === 1));

  const stoppable = [...far.nodes.values()].filter((n) => far.stoppable.has(posKey(n.pos)));
  const cheapest = (nodes: typeof stoppable) =>
    nodes.reduce<(typeof stoppable)[number] | null>((best, n) => (!best || n.cost < best.cost ? n : best), null);

  // Prefer the cheapest tile to attack from. If every such tile is blocked (e.g.
  // allies plugging a bridge), close in on the nearest hostile as the crow flies.
  const distanceToHostiles = (p: Pos) => Math.min(...hostiles.map((h) => manhattan(h.pos, p)));
  const goal =
    cheapest(stoppable.filter((n) => canAttackFrom(n.pos))) ??
    stoppable.reduce<(typeof stoppable)[number] | null>((best, n) => {
      if (!best) return n;
      const d = distanceToHostiles(n.pos) - distanceToHostiles(best.pos);
      return d < 0 || (d === 0 && n.cost < best.cost) ? n : best;
    }, null);
  if (!goal || hostiles.length === 0) return [unit.pos];

  const full = shortestPath(far, goal.pos) ?? [unit.pos];
  const mov = unitMov(data, unit);
  let end = 0;
  for (let i = 0; i < full.length; i++) {
    const key = posKey(full[i]!);
    if ((far.nodes.get(key)?.cost ?? Infinity) > mov) break;
    if (far.stoppable.has(key)) end = i;
  }
  return full.slice(0, end + 1);
}
