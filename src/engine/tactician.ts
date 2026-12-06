// The tactician (4.1): a careful player's move for one of the player's units, and why.
// The campaign simulation plays every battle with it, and the battle scene offers it as
// advice (map menu → Advice). It never changes the state: it only suggests an action.
//
// - the lord takes a seize/arrive goal when reachable, otherwise stays out of enemy reach;
// - others make only attacks they survive (scored by damage, kills and risk), retreat and
//   drink when wounded, heal, visit villages, and advance only as far as they can survive;
// - escape, escort, defend and survive maps each have their own policy.

import { decideAction, killChance } from "./ai";
import { forecast } from "./combat";
import { exposure as dangerAt, threatMap } from "./danger";
import { getUnit, manhattan, posKey, samePos } from "./grid";
import { canWield, getItem, isConsumable, weaponReaches } from "./items";
import { computeMoveRange, shortestPath } from "./movement";
import { escortees } from "./objectives";
import { armedAt, weaponChoices } from "./siege";
import { fireFront } from "./terrainFx";
import type { Action } from "./actions";
import type { GameData, GameState, Pos, UnitState } from "./types";

/** Why the tactician suggests what it does (the presentation words it). */
export type AdviceReason =
  /** Take the seize point. */
  | { readonly kind: "seize" }
  /** Reach the goal tile (arrive maps). */
  | { readonly kind: "arrive" }
  /** Leave the map by an exit. */
  | { readonly kind: "escape" }
  /** Heal (or otherwise staff) `targetId`. */
  | { readonly kind: "staff"; readonly targetId: string }
  /** Badly hurt: fall back and drink. */
  | { readonly kind: "drink" }
  /** Visit a village while it still stands. */
  | { readonly kind: "visit" }
  /**
   * Attack `targetId`: `kill` is the chance (0–100) to defeat it, `counter` whether it strikes
   * back, `safe` whether no other enemy could reach the unit afterwards.
   */
  | { readonly kind: "attack"; readonly targetId: string; readonly kill: number; readonly counter: boolean; readonly safe: boolean }
  /** The lord keeps out of reach (no goal to take this turn). */
  | { readonly kind: "shelter" }
  /** Wounded or too exposed: fall back to safer ground. */
  | { readonly kind: "retreat" }
  /** Move up as far as is safe, toward the goal or the enemy. */
  | { readonly kind: "advance"; readonly toward: "goal" | "enemy" }
  /** Hold the line (defend and survive maps): stay put. */
  | { readonly kind: "hold" }
  /** Nothing worth doing. */
  | { readonly kind: "rest" };

export type Advice = { readonly action: Action; readonly reason: AdviceReason };

/**
 * What the tactician remembers within one battle: where each lord started (where it falls
 * back to) and walking distances, cached per map. Make a new one for every battle.
 */
export type TacticianMemory = {
  readonly home: Map<string, Pos>;
  distances: WeakMap<GameState["map"], Map<string, Map<string, number>>>;
};

export const newTacticianMemory = (): TacticianMemory => ({ home: new Map(), distances: new WeakMap() });

/** The tactician's advice for the player unit `unitId` (which must be able to act). */
export function advise(data: GameData, state: GameState, unitId: string, memory: TacticianMemory): Advice {
  const u = getUnit(state, unitId);
  if (!u) throw new Error(`advise: no unit ${unitId}`);
  const obj = state.objective.type;
  if (u.isLord) return lordAdvice(data, state, u, memory);
  if (obj === "escape") return escapeAdvice(data, state, u, memory) ?? carefulAdvice(data, state, u, memory, { goal: nearestExit(state, u) });
  if (obj === "escort") return carefulAdvice(data, state, u, memory, { goal: escortee(state)?.pos ?? null });
  if (obj === "defend" && defendPolicy(data, state, u).hold) return carefulAdvice(data, state, u, memory, defendPolicy(data, state, u));
  if (obj === "defend" || obj === "survive") return holdAdvice(data, state, u);
  return carefulAdvice(data, state, u, memory, defendPolicy(data, state, u));
}

/**
 * The lord: takes a seize/arrive goal when reachable, otherwise plays very carefully; on
 * defend and survive maps it stays back (by the defended tile, or where it started).
 */
function lordAdvice(data: GameData, state: GameState, lord: UnitState, memory: TacticianMemory): Advice {
  const obj = state.objective;
  if (state.turn === 1 && !memory.home.has(lord.id)) memory.home.set(lord.id, lord.pos);
  const out = escapeAdvice(data, state, lord, memory);
  if (out) return out;
  const goal = obj.type === "seize" || obj.type === "arrive" ? obj.at : obj.type === "escape" ? nearestExit(state, lord) : escortee(state)?.pos ?? null;
  if (goal) {
    const range = computeMoveRange(data, state, lord);
    const path = range.stoppable.has(posKey(goal)) ? shortestPath(range, goal) : null;
    if (path) {
      return obj.type === "seize"
        ? { action: { type: "seize", unitId: lord.id, path }, reason: { kind: "seize" } }
        : { action: { type: "wait", unitId: lord.id, path }, reason: obj.type === "arrive" ? { kind: "arrive" } : { kind: "advance", toward: "goal" } };
    }
  }
  const home = memory.home.get(lord.id) ?? lord.pos;
  const holding = obj.type === "defend" || obj.type === "survive";
  return carefulAdvice(data, state, lord, memory, {
    reserve: lord.stats.hp * 0.3,
    goal: goal ?? home,
    worst: true,
    turtle: !goal,
    leash: holding ? { at: home, radius: 2 } : null,
    tolerance: 0.35,
  });
}

/** The escorted unit still on its way (the first, if several are). */
function escortee(state: GameState): UnitState | undefined {
  const o = state.objective;
  if (o.type !== "escort") return undefined;
  const walking = escortees(o).map((id) => state.units.find((u) => u.id === id)).filter((u): u is UnitState => u !== undefined);
  return walking.find((u) => !o.at.some((p) => p.x === u.pos.x && p.y === u.pos.y)) ?? walking[0];
}

/** Escape maps: the exit tile nearest to `unit` (as the crow flies). */
function nearestExit(state: GameState, unit: UnitState): Pos | null {
  if (state.objective.type !== "escape") return null;
  return [...state.objective.at].sort((a, b) => manhattan(a, unit.pos) - manhattan(b, unit.pos))[0] ?? null;
}

/** Escape maps: leave by an exit the unit can reach this turn. */
function escapeAdvice(data: GameData, state: GameState, unit: UnitState, _memory: TacticianMemory): Advice | null {
  if (state.objective.type !== "escape") return null;
  const range = computeMoveRange(data, state, unit);
  for (const exit of state.objective.at) {
    const path = range.stoppable.has(posKey(exit)) ? shortestPath(range, exit) : null;
    if (path) return { action: { type: "escape", unitId: unit.id, path }, reason: { kind: "escape" } };
  }
  return null;
}

/**
 * Walking distance (move cost, around walls and enemies) from every tile to the nearest of
 * `sources`, for `unit`'s way of moving. Cached per map, class, sources and the other sides'
 * positions (a key without the map and the enemies let one battle's distances leak into
 * another, so results depended on what had been simulated before).
 */
function walkDistance(data: GameData, state: GameState, unit: UnitState, sources: readonly Pos[], memory: TacticianMemory): Map<string, number> {
  const others = state.units.filter((u) => u.id !== unit.id && u.faction !== "player");
  const key = `${unit.classId}:${sources.map(posKey).join(";")}:${others.map((u) => posKey(u.pos)).join(";")}`;
  let cache = memory.distances.get(state.map);
  if (!cache) memory.distances.set(state.map, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) return hit;
  const out = new Map<string, number>();
  for (const src of sources) {
    const probe = { ...unit, pos: src };
    const r = computeMoveRange(data, { ...state, units: [...others.filter((u) => !samePos(u.pos, src)), probe] }, probe, 999);
    for (const [k, n] of r.nodes) out.set(k, Math.min(out.get(k) ?? Infinity, n.cost));
  }
  if (cache.size > 2000) cache.clear();
  cache.set(key, out);
  return out;
}

const exposure = (data: GameData, state: GameState, unit: UnitState, tile: Pos, threats: ReadonlyMap<string, Set<string>>, ignore?: string, worst = false) =>
  dangerAt(data, state, unit, tile, threats, { ignore, worst });

const healSlotOf = (data: GameData, unit: UnitState) =>
  unit.inventory.findIndex((s) => {
    const it = getItem(data, s.itemId);
    return isConsumable(it) && it.heal !== undefined && s.uses > 0;
  });

/**
 * A careful player's move for a non-lord unit: survivable attacks only (scored by damage,
 * kills and risk), wounded units retreat and drink, healers heal, villages get visited,
 * and otherwise advance only as far as the unit can survive.
 */
function carefulAdvice(
  data: GameData,
  state: GameState,
  unit: UnitState,
  memory: TacticianMemory,
  {
    reserve = 0,
    goal = null as Pos | null,
    worst = false,
    hold = null as Pos | null,
    turtle = false,
    leash = null as { at: Pos; radius: number } | null,
    /** Share of its HP a unit may risk on the tile it moves to. */
    tolerance = 0.6,
  } = {},
): Advice {
  const range = computeMoveRange(data, state, unit);
  // Only the lord may stop on the objective tile (others would block the seize).
  const obj = state.objective;
  const reserved =
    (!unit.isLord && (obj.type === "seize" || obj.type === "arrive")) || (obj.type === "defend" && !hold) ? posKey(obj.at) : null;
  const holding = hold !== null && range.stoppable.has(posKey(hold));
  const reachable = [...range.stoppable]
    .filter((k) => k !== reserved && (!holding || k === posKey(hold!)))
    .map((k) => {
      const [x, y] = k.split(",").map(Number) as [number, number];
      return { x, y };
    })
    .filter((t) => !leash || manhattan(t, leash.at) <= leash.radius || samePos(t, unit.pos));
  // Keep out of fire (4.2): tiles burning now, or catching fire next turn.
  const hot = new Set([...fireFront(data, state), ...(state.fire?.burning ?? []).map((f) => f.at)].map(posKey));
  const cool = reachable.filter((t) => !hot.has(posKey(t)));
  const tiles = cool.length > 0 ? cool : reachable;
  const threats = threatMap(data, state, unit);
  const pathTo = (p: Pos) => shortestPath(range, p) ?? [unit.pos];
  const wait = (p: Pos, reason: AdviceReason): Advice => ({ action: { type: "wait", unitId: unit.id, path: pathTo(p) }, reason });

  // Staff users: the AI's healing is fine.
  const ai = decideAction(data, state, unit.id);
  if (ai.type === "staff") return { action: ai, reason: { kind: "staff", targetId: ai.targetId } };

  // Wounded: retreat to the safest tile and drink if possible.
  const healSlot = healSlotOf(data, unit);
  const safest = () => tiles.reduce((best, t) => (exposure(data, state, unit, t, threats, undefined, worst) < exposure(data, state, unit, best, threats, undefined, worst) ? t : best), unit.pos);
  if (unit.hp <= unit.stats.hp * 0.45 && healSlot >= 0) {
    return { action: { type: "use-item", unitId: unit.id, path: pathTo(safest()), slot: healSlot }, reason: { kind: "drink" } };
  }

  // Villages within reach (not for the unit holding a defended tile).
  for (const v of hold ? [] : state.villages) {
    if (!v.visited && range.stoppable.has(posKey(v.at)) && exposure(data, state, unit, v.at, threats, undefined, worst) < unit.hp) {
      return { action: { type: "visit", unitId: unit.id, path: pathTo(v.at) }, reason: { kind: "visit" } };
    }
  }

  // Attacks the unit survives.
  let best: { score: number; advice: Advice } | null = null;
  for (const origin of tiles) {
    for (const { slot, weapon } of weaponChoices(data, state.map, unit, origin)) {
      for (const target of state.units) {
        if (target.faction !== "enemy" || !weaponReaches(weapon, origin, target.pos)) continue;
        const me = armedAt(data, state.map, unit, origin, slot);
        const f = forecast(data, state, me, target);
        const dealt = Math.min(target.hp, f.attacker.damage * f.attacker.strikes);
        const expDealt = dealt * (f.attacker.hit / 100);
        const kill = dealt >= target.hp ? (f.attacker.hit / 100) ** Math.max(1, Math.ceil(target.hp / Math.max(1, f.attacker.damage))) : 0;
        const counter = f.defender.canStrike ? f.defender.damage * f.defender.strikes : 0;
        const expTaken = counter * (f.defender.hit / 100) * (1 - kill);
        if (counter >= unit.hp && f.defender.hit > 15 && kill < 0.9) continue; // could die on the counter
        const after = exposure(data, state, unit, origin, threats, kill > 0.5 ? target.id : undefined, worst);
        if (unit.hp - expTaken - after <= reserve) continue; // would not survive the enemy phase
        if (dealt === 0) continue;
        const score = expDealt + kill * 25 + (target.isBoss ? 5 : 0) - expTaken * 0.8 - after * 0.5;
        if (!best || score > best.score) {
          best = {
            score,
            advice: {
              action: { type: "attack", unitId: unit.id, path: pathTo(origin), weaponSlot: slot, targetId: target.id },
              reason: { kind: "attack", targetId: target.id, kill: Math.round(killChance(f) * 100), counter: f.defender.canStrike, safe: after === 0 },
            },
          };
        }
      }
    }
  }
  // Any attack the unit survives beats waiting (chip damage adds up; healers patch it up).
  if (best) return best.advice;
  if (turtle) {
    const risk = (t: Pos) => exposure(data, state, unit, t, threats, undefined, worst) * 100 + (goal ? manhattan(t, goal) : 0);
    return wait(tiles.reduce((a, b) => (risk(b) < risk(a) ? b : a), tiles[0] ?? unit.pos), { kind: "shelter" });
  }

  // Otherwise: wounded units fall back; the rest advance as far as they can survive.
  const hereRisk = exposure(data, state, unit, unit.pos, threats, undefined, worst);
  if ((unit.hp < unit.stats.hp * 0.5 && hereRisk > 0) || hereRisk > unit.hp - reserve) return wait(safest(), { kind: "retreat" });
  const enemies = state.units.filter((u) => u.faction === "enemy");
  if (enemies.length === 0 && !goal) return { action: { type: "wait", unitId: unit.id, path: [unit.pos] }, reason: { kind: "rest" } };
  const walk = walkDistance(data, state, unit, goal ? [goal] : enemies.map((e) => e.pos), memory);
  const distance = (p: Pos) => walk.get(posKey(p)) ?? 1000 + manhattan(p, goal ?? enemies[0]!.pos);
  const ok = tiles.filter((t) => exposure(data, state, unit, t, threats, undefined, worst) < Math.min(unit.hp * tolerance, unit.hp - reserve));
  const dest = (ok.length ? ok : [unit.pos]).reduce((a, b) => (distance(b) < distance(a) ? b : a));
  if (hold && samePos(dest, hold)) return wait(dest, { kind: "hold" });
  return wait(dest, samePos(dest, unit.pos) ? { kind: "rest" } : { kind: "advance", toward: goal ? "goal" : "enemy" });
}

/** Defend maps: the sturdiest non-lord unit holds the defended tile, the others guard near it. */
function defendPolicy(data: GameData, state: GameState, unit: UnitState): { goal?: Pos; hold?: Pos } {
  const obj = state.objective;
  if (obj.type !== "defend") return {};
  const sturdiness = (u: UnitState) => u.stats.hp + u.stats.def * 2;
  const guards = state.units.filter((u) => u.faction === "player" && !u.isLord && u.inventory.some((s) => canWield(data, u, s)));
  const holder = guards.sort((a, b) => sturdiness(b) - sturdiness(a))[0];
  if (holder?.id === unit.id) return { hold: obj.at, goal: obj.at };
  return { goal: obj.at };
}

/** Defend/survive maps: hold the line — attack whatever comes into reach, never advance. */
function holdAdvice(data: GameData, state: GameState, unit: UnitState): Advice {
  const held = { ...state, units: state.units.map((u) => (u.id === unit.id ? { ...u, ai: "stationary" as const } : u)) };
  const a = decideAction(data, held, unit.id);
  // Drink when badly hurt rather than trading blows.
  const slot = healSlotOf(data, unit);
  if (unit.hp <= unit.stats.hp * 0.4 && slot >= 0 && a.type !== "staff") {
    return { action: { type: "use-item", unitId: unit.id, path: [unit.pos], slot }, reason: { kind: "drink" } };
  }
  if (a.type === "staff") return { action: a, reason: { kind: "staff", targetId: a.targetId } };
  if (a.type === "attack") {
    const target = getUnit(state, a.targetId)!;
    const origin = a.path[a.path.length - 1]!;
    const f = forecast(data, state, armedAt(data, state.map, unit, origin, a.weaponSlot), target);
    return { action: a, reason: { kind: "attack", targetId: target.id, kill: Math.round(killChance(f) * 100), counter: f.defender.canStrike, safe: false } };
  }
  return { action: a, reason: { kind: "hold" } };
}
