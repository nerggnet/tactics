import type { Action, GameEvent } from "./actions";
import { resolveCombat } from "./combat";
import { areAllied, getUnit, manhattan } from "./grid";
import {
  canUseStaff,
  canWield,
  equip,
  equippedWeapon,
  getItem,
  isConsumable,
  MAX_INVENTORY,
  partitionItems,
  spendUse,
  weaponInSlot,
  weaponReaches,
} from "./items";
import { validatePath } from "./movement";
import { canSeize, evaluateOutcome } from "./objectives";
import { combatExp, gainExp, gainWeaponExp } from "./progression";
import type { Faction, GameData, GameState, Pos, StaffDef, UnitState } from "./types";

export type ApplyResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly error: string };

const PHASE_ORDER: readonly Faction[] = ["player", "enemy", "ally"];
export const CONVOY_SIZE = 100;

const fail = (error: string): ApplyResult => ({ ok: false, error });
const done = (state: GameState, events: GameEvent[]): ApplyResult => ({ ok: true, state, events });

/** The single entry point for changing game state. Pure: never mutates `state`. */
export function apply(data: GameData, state: GameState, action: Action): ApplyResult {
  if (state.outcome !== "ongoing") return fail("The battle is over");
  switch (action.type) {
    case "wait":
      return applyWait(data, state, action);
    case "attack":
      return applyAttack(data, state, action);
    case "staff":
      return applyStaff(data, state, action);
    case "use-item":
      return applyUseItem(data, state, action);
    case "equip":
      return applyEquip(data, state, action);
    case "discard":
      return applyDiscard(state, action);
    case "trade":
      return applyTrade(data, state, action);
    case "supply":
      return applySupply(data, state, action);
    case "seize":
      return applySeize(data, state, action);
    case "end-phase":
      return applyEndPhase(state);
  }
}

/** A unit of the current phase that has not acted yet. */
function readyUnit(state: GameState, unitId: string): UnitState | { error: string } {
  const unit = getUnit(state, unitId);
  if (!unit) return { error: `No unit '${unitId}'` };
  if (unit.faction !== state.phase) return { error: `It is not ${unit.faction} phase` };
  if (unit.hasActed) return { error: `${unit.name} has already acted` };
  return unit;
}

/** Common checks for a unit moving along `path` before acting. */
function actingUnit(
  data: GameData,
  state: GameState,
  unitId: string,
  path: readonly Pos[],
): { unit: UnitState; end: Pos; moved: GameEvent[] } | { error: string } {
  const unit = readyUnit(state, unitId);
  if ("error" in unit) return unit;
  if (unit.hasMoved && path.length > 1) return { error: `${unit.name} has already moved` };
  const problem = validatePath(data, state, unit, path);
  if (problem) return { error: problem };
  const moved: GameEvent[] = path.length > 1 ? [{ type: "unit-moved", unitId: unit.id, path }] : [];
  return { unit, end: path[path.length - 1]!, moved };
}

/** Replaces the given units by id and drops any that died. */
function replaceUnits(state: GameState, updated: readonly UnitState[]): UnitState[] {
  const byId = new Map(updated.map((u) => [u.id, u]));
  return state.units.flatMap((u) => {
    const next = byId.get(u.id) ?? u;
    return next.hp > 0 ? [next] : [];
  });
}

function applyWait(data: GameData, state: GameState, action: Extract<Action, { type: "wait" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  const units = replaceUnits(state, [{ ...unit, pos: end, hasActed: true }]);
  return done({ ...state, units }, [...moved, { type: "unit-waited", unitId: unit.id }]);
}

function applyAttack(data: GameData, state: GameState, action: Extract<Action, { type: "attack" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;

  const stack = unit.inventory[action.weaponSlot];
  if (!stack || !canWield(data, unit, stack)) return fail(`${unit.name} cannot attack with slot ${action.weaponSlot}`);
  const weapon = weaponInSlot(data, unit, action.weaponSlot);

  const target = getUnit(state, action.targetId);
  if (!target) return fail(`No unit '${action.targetId}'`);
  if (areAllied(unit.faction, target.faction)) return fail(`${target.name} is not an enemy`);
  if (!weaponReaches(weapon, end, target.pos)) return fail(`${target.name} is out of range`);
  const targetWeapon = equippedWeapon(data, target)?.item ?? null;

  const attacker = equip({ ...unit, pos: end }, action.weaponSlot);
  const result = resolveCombat(data, state, attacker, target, state.rng);
  let rng = result.rng;
  let a: UnitState = { ...result.attacker, hasActed: true };
  let d: UnitState = result.defender;

  const events: GameEvent[] = [
    ...moved,
    {
      type: "combat",
      attackerId: unit.id,
      defenderId: target.id,
      attackerHp: unit.hp,
      defenderHp: target.hp,
      strikes: result.strikes,
    },
  ];
  const died = [a, d].filter((u) => u.hp <= 0);
  for (const u of died) events.push({ type: "unit-died", unitId: u.id });

  // Weapon and character experience for survivors.
  const struck = (id: string) => result.strikes.some((s) => s.strikerId === id);
  const landed = (id: string) => result.strikes.some((s) => s.strikerId === id && s.hit);
  if (a.hp > 0 && struck(a.id)) a = gainWeaponExp(a, weapon.kind, weapon.wexp);
  if (d.hp > 0 && targetWeapon && struck(d.id)) d = gainWeaponExp(d, targetWeapon.kind, targetWeapon.wexp);
  const award = (u: UnitState, other: UnitState): UnitState => {
    if (u.hp <= 0) return u;
    const r = gainExp(data, u, combatExp(u, other, landed(u.id), other.hp <= 0), rng);
    rng = r.rng;
    events.push(...r.events);
    return r.unit;
  };
  const aFinal = award(a, d);
  const dFinal = award(d, a);

  let next: GameState = { ...state, units: replaceUnits(state, [aFinal, dFinal]), rng };
  const outcome = evaluateOutcome(next, died);
  if (outcome !== "ongoing") {
    next = { ...next, outcome };
    events.push({ type: "battle-ended", outcome });
  }
  return done(next, events);
}

function applyStaff(data: GameData, state: GameState, action: Extract<Action, { type: "staff" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;

  const stack = unit.inventory[action.slot];
  if (!stack || !canUseStaff(data, unit, stack)) return fail(`${unit.name} cannot use a staff from slot ${action.slot}`);
  const staff = getItem(data, stack.itemId) as StaffDef;

  const target = getUnit(state, action.targetId);
  if (!target || target.id === unit.id) return fail("Invalid staff target");
  if (!areAllied(unit.faction, target.faction)) return fail(`${target.name} is not an ally`);
  if (target.hp >= target.stats.hp) return fail(`${target.name} is not hurt`);
  if (!weaponReaches(staff, end, target.pos)) return fail(`${target.name} is out of range`);

  const amount = Math.min(target.stats.hp - target.hp, unit.stats.mag + staff.heal);
  const spent = spendUse(unit.inventory, action.slot);
  const events: GameEvent[] = [
    ...moved,
    { type: "healed", unitId: target.id, byId: unit.id, amount, hpAfter: target.hp + amount },
  ];
  if (spent.broke) events.push({ type: "item-broke", unitId: unit.id, itemId: staff.id });

  const healer = gainWeaponExp({ ...unit, pos: end, inventory: spent.inventory, hasActed: true }, "staff", staff.wexp);
  const r = gainExp(data, healer, staff.exp, state.rng);
  events.push(...r.events);
  const units = replaceUnits(state, [r.unit, { ...target, hp: target.hp + amount }]);
  return done({ ...state, units, rng: r.rng }, events);
}

function applyUseItem(data: GameData, state: GameState, action: Extract<Action, { type: "use-item" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;

  const stack = unit.inventory[action.slot];
  const item = stack ? getItem(data, stack.itemId) : undefined;
  if (!item || !isConsumable(item)) return fail(`${unit.name} has nothing usable in slot ${action.slot}`);
  if (unit.hp >= unit.stats.hp) return fail(`${unit.name} is not hurt`);

  const amount = Math.min(unit.stats.hp - unit.hp, item.heal);
  const spent = spendUse(unit.inventory, action.slot);
  const events: GameEvent[] = [
    ...moved,
    { type: "healed", unitId: unit.id, byId: unit.id, amount, hpAfter: unit.hp + amount },
  ];
  if (spent.broke) events.push({ type: "item-broke", unitId: unit.id, itemId: item.id });
  const units = replaceUnits(state, [
    { ...unit, pos: end, hp: unit.hp + amount, inventory: spent.inventory, hasActed: true },
  ]);
  return done({ ...state, units }, events);
}

function applyEquip(data: GameData, state: GameState, action: Extract<Action, { type: "equip" }>): ApplyResult {
  const unit = readyUnit(state, action.unitId);
  if ("error" in unit) return fail(unit.error);
  const stack = unit.inventory[action.slot];
  if (!stack || !canWield(data, unit, stack)) return fail(`${unit.name} cannot equip slot ${action.slot}`);
  return done({ ...state, units: replaceUnits(state, [equip(unit, action.slot)]) }, []);
}

function applyDiscard(state: GameState, action: Extract<Action, { type: "discard" }>): ApplyResult {
  const unit = readyUnit(state, action.unitId);
  if ("error" in unit) return fail(unit.error);
  if (!unit.inventory[action.slot]) return fail(`${unit.name} has no item in slot ${action.slot}`);
  const inventory = unit.inventory.filter((_, i) => i !== action.slot);
  return done({ ...state, units: replaceUnits(state, [{ ...unit, inventory }]) }, []);
}

function applyTrade(data: GameData, state: GameState, action: Extract<Action, { type: "trade" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;

  const target = getUnit(state, action.targetId);
  if (!target || target.id === unit.id || target.faction !== unit.faction) return fail("Invalid trade partner");
  if (manhattan(end, target.pos) !== 1) return fail(`${target.name} is not adjacent`);

  const split = partitionItems(unit.inventory, target.inventory, action.keep, MAX_INVENTORY, MAX_INVENTORY);
  if ("error" in split) return fail(split.error);
  const units = replaceUnits(state, [
    { ...unit, pos: end, hasMoved: true, inventory: split.a },
    { ...target, inventory: split.b },
  ]);
  return done({ ...state, units }, moved);
}

/** A lord can always use the convoy; other player units when standing next to a lord. */
export function canSupply(state: GameState, unit: UnitState, at: Pos): boolean {
  if (unit.faction !== "player") return false;
  if (unit.isLord) return true;
  return state.units.some((u) => u.faction === "player" && u.isLord && u.id !== unit.id && manhattan(u.pos, at) === 1);
}

function applySupply(data: GameData, state: GameState, action: Extract<Action, { type: "supply" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  if (!canSupply(state, unit, end)) return fail(`${unit.name} cannot reach the convoy here`);

  const split = partitionItems(unit.inventory, state.convoy, action.keep, MAX_INVENTORY, CONVOY_SIZE);
  if ("error" in split) return fail(split.error);
  const units = replaceUnits(state, [{ ...unit, pos: end, hasMoved: true, inventory: split.a }]);
  return done({ ...state, units, convoy: split.b }, moved);
}

function applySeize(data: GameData, state: GameState, action: Extract<Action, { type: "seize" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  if (!canSeize(state.objective, unit, end)) return fail(`${unit.name} cannot seize here`);

  const units = replaceUnits(state, [{ ...unit, pos: end, hasActed: true }]);
  return done({ ...state, units, outcome: "victory" }, [...moved, { type: "battle-ended", outcome: "victory" }]);
}

/** Next faction (in phase order) that has living units, wrapping around to a new turn. */
export function nextPhase(state: GameState): { phase: Faction; turn: number } {
  const start = PHASE_ORDER.indexOf(state.phase);
  for (let step = 1; step <= PHASE_ORDER.length; step++) {
    const idx = (start + step) % PHASE_ORDER.length;
    const phase = PHASE_ORDER[idx]!;
    const wrapped = start + step >= PHASE_ORDER.length;
    if (phase === "player" || state.units.some((u) => u.faction === phase)) {
      return { phase, turn: wrapped ? state.turn + 1 : state.turn };
    }
  }
  return { phase: state.phase, turn: state.turn };
}

function applyEndPhase(state: GameState): ApplyResult {
  const { phase, turn } = nextPhase(state);
  // At every phase change all units return to their ready state (GBA behaviour:
  // player units un-grey when the enemy phase begins).
  const units = state.units.map((u) => (u.hasActed || u.hasMoved ? { ...u, hasActed: false, hasMoved: false } : u));

  // Survive: the chapter is won once the last required turn is over.
  if (state.objective.type === "survive" && turn > state.objective.turns) {
    return done({ ...state, units, outcome: "victory" }, [{ type: "battle-ended", outcome: "victory" }]);
  }
  return done({ ...state, units, phase, turn }, [{ type: "phase-started", phase, turn }]);
}

/** True when every unit of the current phase's faction has acted. */
export function isPhaseComplete(state: GameState): boolean {
  return state.units.filter((u) => u.faction === state.phase).every((u) => u.hasActed);
}
