// Enemy AI. Produces ordinary Actions, so its turns go through the same reducer
// as the player's and are fully deterministic for a given state.

import type { Action } from "./actions";
import { forecast, statusHitRate, type Forecast } from "./combat";
import { razes } from "./field";
import { armedAt, weaponChoices } from "./siege";
import { areAllied, getUnit, manhattan, posKey, samePos } from "./grid";
import { equip, getItem, isConsumable, usableStaffSlots, usableWeaponSlots, weaponInSlot, weaponReaches } from "./items";
import { computeMoveRange, shortestPath, unitMov } from "./movement";
import { exposure, threatMap } from "./danger";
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
  if (unit.ai === "thief") return thiefAction(data, state, unit, range);
  if (unit.ai === "travel") return travelAction(data, state, unit, range);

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

  // 1. Hurt, with a Salve, and unlikely to finish anyone: drink it (from the safest tile).
  const drink = unit.hp <= unit.stats.hp * 0.5 ? drinkAction(data, state, unit, range, stationary) : null;
  if (drink) return drink;
  //    Badly hurt and unlikely to finish anyone: fall back (toward a healer if there is one).
  const retreat = !stationary && unit.hp <= unit.stats.hp * 0.35 ? retreatAction(data, state, unit, range) : null;
  if (retreat) return retreat;

  // 2. Best attack from any tile we can stop on (or from where we stand, if stationary). A
  //    guard only fights from near the unit it guards.
  const ward = unit.ai === "guard" && unit.aiGuard ? getUnit(state, unit.aiGuard) : undefined;
  const leashed = (p: Pos) => !ward || manhattan(p, ward.pos) <= GUARD_REACH;
  const origins: Pos[] = stationary
    ? [unit.pos]
    : [...range.nodes.values()].filter((n) => range.stoppable.has(posKey(n.pos)) && leashed(n.pos)).map((n) => n.pos);
  const hostiles = state.units.filter((u) => !areAllied(u.faction, unit.faction));

  let best: { score: number; origin: Pos; slot: number; targetId: string } | null = null;
  for (const origin of origins) {
    for (const { slot, weapon: item } of weaponChoices(data, state.map, unit, origin)) {
      for (const target of hostiles) {
        if (!weaponReaches(item, origin, target.pos)) continue;
        const attacker = armedAt(data, state.map, unit, origin, slot);
        const score = scoreAttack(forecast(data, state, attacker, target), unit.cautious) + (target.isLord ? 8 : 0);
        if (!best || score > best.score) best = { score, origin, slot, targetId: target.id };
      }
    }
  }

  // Every option scores below zero (the counter would likely kill us): hold position.
  if (best && best.score < 0 && !stationary) return { type: "wait", unitId: unit.id, path: [unit.pos] };
  if (best) {
    const path = stationary ? [unit.pos] : shortestPath(range, best.origin);
    if (!path) throw new Error("AI chose an unreachable tile");
    return { type: "attack", unitId: unit.id, path, weaponSlot: best.slot, targetId: best.targetId };
  }

  // 3. Nothing to attack. A guard goes back to its ward's side (or stays there).
  if (ward) {
    const near = stopTiles(range).filter(leashed);
    if (near.some((p) => samePos(p, unit.pos)) || near.length === 0) {
      const back = near.length === 0 ? pathToward(data, state, unit, ward.pos) : null;
      return { type: "wait", unitId: unit.id, path: back ?? [unit.pos] };
    }
    const nearest = near.reduce((a, b) => (manhattan(b, unit.pos) < manhattan(a, unit.pos) ? b : a));
    return { type: "wait", unitId: unit.id, path: shortestPath(range, nearest) ?? [unit.pos] };
  }
  //    Otherwise advance toward the nearest hostile unit (units without a
  //    weapon, such as healers, stay with their allies instead, out of harm's way).
  const unarmed = usableWeaponSlots(data, unit).length === 0;
  const allies = state.units.filter((u) => u.id !== unit.id && u.faction === unit.faction);
  const nearestVillage = [...villages].sort((a, b) => manhattan(a.at, unit.pos) - manhattan(b.at, unit.pos))[0];
  const toTarget =
    (target && !unarmed ? pathToward(data, state, unit, target) : null) ??
    (nearestVillage ? pathToward(data, state, unit, nearestVillage.at) : null);
  const path = stationary
    ? [unit.pos]
    : (toTarget ??
      (unarmed ? safeNear(data, state, unit, range, allies) : null) ??
      (unarmed ? approachPath(data, state, unit, allies) : keepWithSquad(state, unit, range, hostiles, approachPath(data, state, unit, hostiles))));
  return { type: "wait", unitId: unit.id, path };
}

/** How far (in tiles) a guard strays from the unit it guards. */
export const GUARD_REACH = 2;
/** How much nearer the player a squad member may end its move than the group's rearmost member. */
export const SQUAD_LEAD = 2;

/** Whether `u` moves on its own initiative (rather than standing, waiting in a zone, stealing or travelling). */
const advancing = (state: GameState, u: UnitState) => !u.ai || u.ai === "aggressive" || (u.ai === "zone" && zoneActive(state, u));

/**
 * A squad member's approach, cut short so it doesn't end its move more than SQUAD_LEAD tiles
 * nearer the player than the group's rearmost advancing member: fast riders wait for the foot
 * soldiers. Once any member is hurt, the squad is fighting and everyone goes as fast as it can.
 */
function keepWithSquad(state: GameState, unit: UnitState, range: ReturnType<typeof computeMoveRange>, hostiles: readonly UnitState[], path: Pos[]): Pos[] {
  if (!unit.aiGroup || hostiles.length === 0) return path;
  const squad = state.units.filter((u) => u.aiGroup === unit.aiGroup && u.faction === unit.faction);
  if (squad.some((u) => u.hp < u.stats.hp)) return path;
  const others = squad.filter((u) => u.id !== unit.id && advancing(state, u));
  if (others.length === 0) return path;
  const distance = (p: Pos) => Math.min(...hostiles.map((h) => manhattan(h.pos, p)));
  const limit = Math.max(...others.map((u) => distance(u.pos))) - SQUAD_LEAD;
  for (let i = path.length - 1; i >= 1; i--) {
    if (distance(path[i]!) >= limit && range.stoppable.has(posKey(path[i]!))) return path.slice(0, i + 1);
  }
  return [unit.pos];
}

/** The slot of a consumable that restores HP (a Salve or an Elixir), or null. */
function salveSlot(data: GameData, unit: UnitState): number | null {
  const slot = unit.inventory.findIndex((s) => {
    const item = getItem(data, s.itemId);
    return isConsumable(item) && (item.heal ?? 0) > 0;
  });
  return slot < 0 ? null : slot;
}

/** Whether the unit can likely (60%+) kill a hostile from somewhere it can reach this turn. */
function canLikelyKill(data: GameData, state: GameState, unit: UnitState, origins: readonly Pos[]): boolean {
  const hostiles = state.units.filter((u) => !areAllied(u.faction, unit.faction));
  for (const origin of origins) {
    for (const { slot, weapon } of weaponChoices(data, state.map, unit, origin)) {
      for (const target of hostiles) {
        if (!weaponReaches(weapon, origin, target.pos)) continue;
        if (killChance(forecast(data, state, armedAt(data, state.map, unit, origin, slot), target)) >= 0.6) return true;
      }
    }
  }
  return false;
}

/**
 * A hurt unit with a Salve drinks it, unless it can likely kill someone this turn. It moves to
 * the safest reachable tile first (near a healer, if any); a stationary unit drinks where it stands.
 */
function drinkAction(data: GameData, state: GameState, unit: UnitState, range: ReturnType<typeof computeMoveRange>, stationary: boolean): Action | null {
  const slot = salveSlot(data, unit);
  if (slot === null) return null;
  const origins = stationary ? [unit.pos] : stopTiles(range);
  if (canLikelyKill(data, state, unit, origins)) return null;
  const path = stationary ? [unit.pos] : (shortestPath(range, safestTile(data, state, unit, range)) ?? [unit.pos]);
  return { type: "use-item", unitId: unit.id, path, slot };
}

/** The reachable tile where the unit would take the least damage, near an allied healer if there is one. */
function safestTile(data: GameData, state: GameState, unit: UnitState, range: ReturnType<typeof computeMoveRange>): Pos {
  const threats = threatMap(data, state, unit);
  const healers = state.units.filter((u) => u.id !== unit.id && u.faction === unit.faction && isHealer(data, u));
  const nearHealer = (p: Pos) => (healers.length ? Math.min(...healers.map((h) => manhattan(h.pos, p))) : 0);
  const score = (p: Pos) => exposure(data, state, unit, p, threats) * 10 + nearHealer(p);
  return stopTiles(range).reduce((a, b) => (score(b) < score(a) ? b : a), unit.pos);
}

/**
 * A thief never fights. Empty-handed, it opens a chest it can reach or heads for the nearest
 * one; with loot (or once every chest is gone) it makes for its exit and escapes.
 */
function thiefAction(data: GameData, state: GameState, unit: UnitState, range: ReturnType<typeof computeMoveRange>): Action {
  const stay: Action = { type: "wait", unitId: unit.id, path: [unit.pos] };
  const byDistance = (ps: readonly Pos[]) => [...ps].sort((a, b) => manhattan(a, unit.pos) - manhattan(b, unit.pos));
  const chests = unit.stolen?.length ? [] : byDistance(state.chests.map((c) => c.at));
  const goals = chests.length > 0 ? chests : byDistance(unit.aiExit ?? []);
  for (const at of goals) {
    if (!range.stoppable.has(posKey(at))) continue;
    const path = shortestPath(range, at);
    if (!path) continue;
    return chests.length > 0 ? { type: "open", unitId: unit.id, path, keySlot: null, at } : { type: "escape", unitId: unit.id, path };
  }
  for (const at of goals) {
    const path = pathToward(data, state, unit, at);
    if (path) return { type: "wait", unitId: unit.id, path };
  }
  return stay;
}

/**
 * A travelling unit (an escort's charge) walks on toward its goal and never fights. It reaches
 * the goal whenever it can; otherwise it goes as far along the way as it can without stopping
 * where an enemy could reach it next phase (if nowhere on the way is safe, it stays where it
 * is, unless that isn't safe either).
 */
function travelAction(data: GameData, state: GameState, unit: UnitState, range: ReturnType<typeof computeMoveRange>): Action {
  const stay: Action = { type: "wait", unitId: unit.id, path: [unit.pos] };
  const goals = [...(unit.aiExit ?? [])].sort((a, b) => manhattan(a, unit.pos) - manhattan(b, unit.pos));
  for (const at of goals) {
    const path = range.stoppable.has(posKey(at)) ? shortestPath(range, at) : null;
    if (path) return { type: "wait", unitId: unit.id, path };
  }
  const far = computeMoveRange(data, state, unit, Infinity);
  const full = goals.map((g) => shortestPath(far, g)).find((p) => p !== null);
  if (!full) return stay;
  const leg = cutToMov(data, unit, far, full);
  const threats = [...threatMap(data, state, unit).values()];
  const threatened = (p: Pos) => threats.some((t) => t.has(posKey(p)));
  for (let i = leg.length - 1; i >= 1; i--) {
    if (far.stoppable.has(posKey(leg[i]!)) && !threatened(leg[i]!)) return { type: "wait", unitId: unit.id, path: leg.slice(0, i + 1) };
  }
  return threatened(unit.pos) && leg.length > 1 ? { type: "wait", unitId: unit.id, path: leg } : stay;
}

/** Tiles the unit can stop on this turn. */
const stopTiles = (range: ReturnType<typeof computeMoveRange>): Pos[] =>
  [...range.nodes.values()].filter((n) => range.stoppable.has(posKey(n.pos))).map((n) => n.pos);

const isHealer = (data: GameData, u: UnitState) =>
  usableStaffSlots(data, u).some((slot) => (getItem(data, u.inventory[slot]!.itemId) as StaffDef).heal !== undefined);

/**
 * A wounded unit's retreat: the reachable tile where it would take the least damage,
 * close to an allied healer if there is one. Null when it can likely kill someone this
 * turn (worth the risk) or nothing threatens it anyway.
 */
function retreatAction(data: GameData, state: GameState, unit: UnitState, range: ReturnType<typeof computeMoveRange>): Action | null {
  if (canLikelyKill(data, state, unit, stopTiles(range))) return null;
  if (exposure(data, state, unit, unit.pos, threatMap(data, state, unit)) === 0) return null;
  const path = shortestPath(range, safestTile(data, state, unit, range));
  return path ? { type: "wait", unitId: unit.id, path } : null;
}

/** For units without a weapon (healers): the reachable tile near `allies` that is safest. */
function safeNear(data: GameData, state: GameState, unit: UnitState, range: ReturnType<typeof computeMoveRange>, allies: readonly UnitState[]): Pos[] | null {
  if (allies.length === 0) return null;
  const threats = threatMap(data, state, unit);
  const near = (p: Pos) => Math.min(...allies.map((a) => manhattan(a.pos, p)));
  const score = (p: Pos) => exposure(data, state, unit, p, threats) * 10 + Math.max(0, near(p) - 2) * 3;
  const best = stopTiles(range).reduce((a, b) => (score(b) < score(a) ? b : a), unit.pos);
  return shortestPath(range, best);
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

/** Chance that the attacker kills the defender in this combat. */
export function killChance(f: Forecast): number {
  const a = f.attacker;
  const needed = a.damage > 0 ? Math.ceil(f.defender.hp / a.damage) : Infinity;
  return chanceOfHits(a.hit / 100, a.strikes, needed);
}

/**
 * Higher is better. Values expected damage dealt, strongly prefers likely kills, focuses
 * on wounded targets, discounts expected counter-damage and avoids attacks the counter
 * would likely punish with death (unless the attacker likely kills first).
 */
export function scoreAttack(f: Forecast, cautious = false): number {
  const a = f.attacker;
  const d = f.defender;
  const pHit = a.hit / 100;
  const dealt = Math.min(d.hp, a.damage * a.strikes) * pHit;
  const pKill = killChance(f);
  const taken = Math.min(a.hp, d.damage * d.strikes) * (d.hit / 100);
  const wounded = d.maxHp > 0 ? 1 - d.hp / d.maxHp : 0;
  const counterKills = d.damage > 0 ? chanceOfHits(d.hit / 100, d.strikes, Math.ceil(a.hp / d.damage)) : 0;
  const pDie = counterKills * (1 - pKill);
  // Cautious units (Hard) fear dying twice as much: they hold rather than throw themselves away.
  return dealt + 40 * pKill + 8 * wounded - 0.5 * taken - (cautious ? 60 : 30) * pDie + 0.01 * a.hit;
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
