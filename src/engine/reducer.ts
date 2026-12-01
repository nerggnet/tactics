import type { Action, GameEvent } from "./actions";
import { resolveCombat } from "./combat";
import { areAllied, getUnit } from "./grid";
import { canWield, equip, getItem, weaponReaches } from "./items";
import { validatePath } from "./movement";
import { canSeize, evaluateOutcome } from "./objectives";
import type { Faction, GameData, GameState, Pos, UnitState } from "./types";

export type ApplyResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly error: string };

const PHASE_ORDER: readonly Faction[] = ["player", "enemy", "ally"];

const fail = (error: string): ApplyResult => ({ ok: false, error });

/** The single entry point for changing game state. Pure: never mutates `state`. */
export function apply(data: GameData, state: GameState, action: Action): ApplyResult {
  if (state.outcome !== "ongoing") return fail("The battle is over");
  switch (action.type) {
    case "wait":
      return applyWait(data, state, action);
    case "attack":
      return applyAttack(data, state, action);
    case "seize":
      return applySeize(data, state, action);
    case "end-phase":
      return applyEndPhase(state);
  }
}

/** Common checks for a unit taking its action; returns the unit or an error. */
function actingUnit(
  data: GameData,
  state: GameState,
  unitId: string,
  path: readonly Pos[],
): { unit: UnitState; end: Pos } | { error: string } {
  const unit = getUnit(state, unitId);
  if (!unit) return { error: `No unit '${unitId}'` };
  if (unit.faction !== state.phase) return { error: `It is not ${unit.faction} phase` };
  if (unit.hasActed) return { error: `${unit.name} has already acted` };
  const problem = validatePath(data, state, unit, path);
  if (problem) return { error: problem };
  return { unit, end: path[path.length - 1]! };
}

function applyWait(data: GameData, state: GameState, action: Extract<Action, { type: "wait" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end } = acting;

  const units = state.units.map((u) => (u.id === unit.id ? { ...u, pos: end, hasActed: true } : u));

  const events: GameEvent[] = [];
  if (action.path.length > 1) events.push({ type: "unit-moved", unitId: unit.id, path: action.path });
  events.push({ type: "unit-waited", unitId: unit.id });
  return { ok: true, state: { ...state, units }, events };
}

function applyAttack(data: GameData, state: GameState, action: Extract<Action, { type: "attack" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end } = acting;

  const stack = unit.inventory[action.weaponSlot];
  if (!stack || !canWield(data, unit, stack)) return fail(`${unit.name} cannot attack with slot ${action.weaponSlot}`);

  const target = getUnit(state, action.targetId);
  if (!target) return fail(`No unit '${action.targetId}'`);
  if (areAllied(unit.faction, target.faction)) return fail(`${target.name} is not an enemy`);
  if (!weaponReaches(getItem(data, stack.itemId), end, target.pos)) return fail(`${target.name} is out of range`);

  const attacker = equip({ ...unit, pos: end }, action.weaponSlot);
  const result = resolveCombat(data, state, attacker, target, state.rng);
  const after = new Map<string, UnitState>([
    [unit.id, { ...result.attacker, hasActed: true }],
    [target.id, result.defender],
  ]);

  const died = [...after.values()].filter((u) => u.hp <= 0);
  const units = state.units.flatMap((u) => {
    const updated = after.get(u.id) ?? u;
    return updated.hp > 0 ? [updated] : [];
  });

  const events: GameEvent[] = [];
  if (action.path.length > 1) events.push({ type: "unit-moved", unitId: unit.id, path: action.path });
  events.push({
    type: "combat",
    attackerId: unit.id,
    defenderId: target.id,
    attackerHp: unit.hp,
    defenderHp: target.hp,
    strikes: result.strikes,
  });
  for (const u of died) events.push({ type: "unit-died", unitId: u.id });

  let next: GameState = { ...state, units, rng: result.rng };
  const outcome = evaluateOutcome(next, died);
  if (outcome !== "ongoing") {
    next = { ...next, outcome };
    events.push({ type: "battle-ended", outcome });
  }
  return { ok: true, state: next, events };
}

function applySeize(data: GameData, state: GameState, action: Extract<Action, { type: "seize" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end } = acting;
  if (!canSeize(state.objective, unit, end)) return fail(`${unit.name} cannot seize here`);

  const units = state.units.map((u) => (u.id === unit.id ? { ...u, pos: end, hasActed: true } : u));
  const events: GameEvent[] = [];
  if (action.path.length > 1) events.push({ type: "unit-moved", unitId: unit.id, path: action.path });
  events.push({ type: "battle-ended", outcome: "victory" });
  return { ok: true, state: { ...state, units, outcome: "victory" }, events };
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
  const units = state.units.map((u) => (u.hasActed ? { ...u, hasActed: false } : u));

  // Survive: the chapter is won once the last required turn is over.
  if (state.objective.type === "survive" && turn > state.objective.turns) {
    return {
      ok: true,
      state: { ...state, units, outcome: "victory" },
      events: [{ type: "battle-ended", outcome: "victory" }],
    };
  }
  return {
    ok: true,
    state: { ...state, units, phase, turn },
    events: [{ type: "phase-started", phase, turn }],
  };
}

/** True when every unit of the current phase's faction has acted. */
export function isPhaseComplete(state: GameState): boolean {
  return state.units.filter((u) => u.faction === state.phase).every((u) => u.hasActed);
}
