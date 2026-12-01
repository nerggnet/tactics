// Enemy AI. Produces ordinary Actions, so its turns go through the same reducer
// as the player's and are fully deterministic for a given state.

import type { Action } from "./actions";
import { forecast, statusHitRate, type Forecast } from "./combat";
import { razes } from "./field";
import { armedAt, weaponChoices } from "./siege";
import { areAllied, getUnit, manhattan, posKey } from "./grid";
import { equip, getItem, usableStaffSlots, usableWeaponSlots, weaponInSlot, weaponReaches } from "./items";
import { computeMoveRange, shortestPath, unitMov } from "./movement";
import type { GameData, GameState, Pos, Rect, StaffDef, UnitState } from "./types";

const inRect = (r: Rect, p: Pos) => p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h;

/** A zone unit acts once triggered, once hurt, or as soon as a hostile is inside its zone. */
function zoneActive(state: GameState, unit: UnitState): boolean {
  if (unit.aiTriggered || unit.hp < unit.stats.hp || !unit.aiZone) return true;
  const zone = unit.aiZone;
  return state.units.some((u) => !areAllied(u.faction, unit.faction) && inRect(zone, u.pos));
}

/** Chooses the action for a computer-controlled unit whose turn it is. */
export function decideAction(data: GameData, state: GameState, unitId: string): Action {
  const unit = getUnit(state, unitId);
  if (!unit) throw new Error(`No unit '${unitId}'`);
  // An untriggered zone unit behaves as stationary: it only hits what is already in reach.
  const stationary = unit.ai === "stationary" || (unit.ai === "zone" && !zoneActive(state, unit));
  const range = computeMoveRange(data, state, unit);

  // Defend chapters: enemies win by standing on the defended tile, so they take it if they can.
  const target = state.objective.type === "defend" && unit.faction === "enemy" && !stationary ? state.objective.at : null;
  if (target && range.stoppable.has(posKey(target))) {
    const path = shortestPath(range, target);
    if (path) return { type: "wait", unitId: unit.id, path };
  }

  // Raiders burn any village they can reach this turn, and otherwise head for the nearest one.
  const villages = razes(data, unit) && !stationary ? state.villages.filter((v) => !v.visited) : [];
  for (const v of villages) {
    if (!range.stoppable.has(posKey(v.at))) continue;
    const path = shortestPath(range, v.at);
    if (path) return { type: "visit", unitId: unit.id, path };
  }

  // 0. Healers mend the most wounded ally they can reach.
  const heal = bestHeal(data, state, unit, range, stationary);
  if (heal) return heal;
  const sleep = bestSleep(data, state, unit, range, stationary);
  if (sleep) return sleep;

  // 1. Best attack from any tile we can stop on (or from where we stand, if stationary).
  const origins: Pos[] = stationary
    ? [unit.pos]
    : [...range.nodes.values()].filter((n) => range.stoppable.has(posKey(n.pos))).map((n) => n.pos);
  const hostiles = state.units.filter((u) => !areAllied(u.faction, unit.faction));

  let best: { score: number; origin: Pos; slot: number; targetId: string } | null = null;
  for (const origin of origins) {
    for (const { slot, weapon: item } of weaponChoices(data, state.map, unit, origin)) {
      for (const target of hostiles) {
        if (!weaponReaches(item, origin, target.pos)) continue;
        const attacker = armedAt(data, state.map, unit, origin, slot);
        const score = scoreAttack(forecast(data, state, attacker, target)) + (target.isLord ? 8 : 0);
        if (!best || score > best.score) best = { score, origin, slot, targetId: target.id };
      }
    }
  }

  if (best) {
    const path = stationary ? [unit.pos] : shortestPath(range, best.origin);
    if (!path) throw new Error("AI chose an unreachable tile");
    return { type: "attack", unitId: unit.id, path, weaponSlot: best.slot, targetId: best.targetId };
  }

  // 2. Nothing to attack: advance toward the nearest hostile unit (units without a
  //    weapon, such as healers, stay with their allies instead).
  const unarmed = usableWeaponSlots(data, unit).length === 0;
  const allies = state.units.filter((u) => u.id !== unit.id && u.faction === unit.faction);
  const nearestVillage = [...villages].sort((a, b) => manhattan(a.at, unit.pos) - manhattan(b.at, unit.pos))[0];
  const toTarget =
    (target && !unarmed ? pathToward(data, state, unit, target) : null) ??
    (nearestVillage ? pathToward(data, state, unit, nearestVillage.at) : null);
  const path = stationary ? [unit.pos] : (toTarget ?? approachPath(data, state, unit, unarmed ? allies : hostiles));
  return { type: "wait", unitId: unit.id, path };
}

/** Sleep the most dangerous awake hostile in reach, if the spell has a fair chance (≥ 40%). */
function bestSleep(
  data: GameData,
  state: GameState,
  unit: UnitState,
  range: ReturnType<typeof computeMoveRange>,
  stationary: boolean,
): Action | null {
  const slots = usableStaffSlots(data, unit).filter((slot) => (getItem(data, unit.inventory[slot]!.itemId) as StaffDef).sleep !== undefined);
  if (slots.length === 0) return null;
  const foes = state.units.filter((u) => !areAllied(u.faction, unit.faction) && !u.sleep);
  const origins: Pos[] = stationary
    ? [unit.pos]
    : [...range.nodes.values()].filter((n) => range.stoppable.has(posKey(n.pos))).map((n) => n.pos);
  const danger = (u: UnitState) => u.stats.str + u.stats.mag + u.stats.skl + u.stats.spd + u.level;

  let best: { score: number; origin: Pos; slot: number; targetId: string } | null = null;
  for (const slot of slots) {
    const staff = getItem(data, unit.inventory[slot]!.itemId) as StaffDef;
    for (const foe of foes) {
      const rate = statusHitRate(unit, foe);
      if (rate < 40) continue;
      const origin = origins.find((o) => weaponReaches(staff, o, foe.pos));
      if (!origin) continue;
      const score = danger(foe) * rate;
      if (!best || score > best.score) best = { score, origin, slot, targetId: foe.id };
    }
  }
  if (!best) return null;
  const path = stationary ? [unit.pos] : shortestPath(range, best.origin);
  return path ? { type: "staff", unitId: unit.id, path, slot: best.slot, targetId: best.targetId } : null;
}

/**
 * Best staff use: the ally missing the most HP (at least 30% or 8 HP), healed from
 * the reachable tile farthest from hostile units.
 */
function bestHeal(
  data: GameData,
  state: GameState,
  unit: UnitState,
  range: ReturnType<typeof computeMoveRange>,
  stationary: boolean,
): Action | null {
  const staffSlots = usableStaffSlots(data, unit).filter(
    (slot) => (getItem(data, unit.inventory[slot]!.itemId) as StaffDef).heal !== undefined,
  );
  if (staffSlots.length === 0) return null;
  const hurt = state.units.filter((u) => {
    const missing = u.stats.hp - u.hp;
    return u.id !== unit.id && u.faction === unit.faction && (missing >= 8 || missing >= u.stats.hp * 0.3);
  });
  if (hurt.length === 0) return null;

  const hostiles = state.units.filter((u) => !areAllied(u.faction, unit.faction));
  const safety = (p: Pos) => (hostiles.length === 0 ? 0 : Math.min(...hostiles.map((h) => manhattan(h.pos, p))));
  const origins: Pos[] = stationary
    ? [unit.pos]
    : [...range.nodes.values()].filter((n) => range.stoppable.has(posKey(n.pos))).map((n) => n.pos);

  let best: { score: number; origin: Pos; slot: number; targetId: string } | null = null;
  for (const slot of staffSlots) {
    const staff = getItem(data, unit.inventory[slot]!.itemId) as StaffDef;
    for (const target of hurt) {
      for (const origin of origins) {
        if (!weaponReaches(staff, origin, target.pos)) continue;
        const score = (target.stats.hp - target.hp) * 10 + Math.min(safety(origin), 10);
        if (!best || score > best.score) best = { score, origin, slot, targetId: target.id };
      }
    }
  }
  if (!best) return null;
  const path = stationary ? [unit.pos] : shortestPath(range, best.origin);
  if (!path) return null;
  return { type: "staff", unitId: unit.id, path, slot: best.slot, targetId: best.targetId };
}

/** Probability of landing at least `needed` of `strikes` hits with chance `p` each (binomial). */
function chanceOfHits(p: number, strikes: number, needed: number): number {
  if (needed <= 0) return 1;
  if (needed > strikes) return 0;
  const choose = (n: number, k: number) => {
    let r = 1;
    for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
    return r;
  };
  let total = 0;
  for (let k = needed; k <= strikes; k++) total += choose(strikes, k) * p ** k * (1 - p) ** (strikes - k);
  return total;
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
  const weapons = usableWeaponSlots(data, unit).map((slot) => weaponInSlot(data, unit, slot));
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

  return cutToMov(data, unit, far, shortestPath(far, goal.pos) ?? [unit.pos]);
}

/** The part of a long path the unit can walk this turn, ending on a tile it may stop on. */
function cutToMov(data: GameData, unit: UnitState, far: ReturnType<typeof computeMoveRange>, full: Pos[]): Pos[] {
  const mov = unitMov(data, unit);
  let end = 0;
  for (let i = 0; i < full.length; i++) {
    const key = posKey(full[i]!);
    if ((far.nodes.get(key)?.cost ?? Infinity) > mov) break;
    if (far.stoppable.has(key)) end = i;
  }
  return full.slice(0, end + 1);
}

/** This turn's leg of the way to `goal`, or null if the goal can't be reached (e.g. it is occupied by a hostile). */
function pathToward(data: GameData, state: GameState, unit: UnitState, goal: Pos): Pos[] | null {
  const far = computeMoveRange(data, state, unit, Infinity);
  const full = shortestPath(far, goal);
  if (!full) return null;
  const path = cutToMov(data, unit, far, full);
  return path.length > 1 ? path : null;
}
