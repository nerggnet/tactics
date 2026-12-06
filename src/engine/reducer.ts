import { actingUnit, CONVOY_SIZE, done, fail, giveItem, readyUnit, replaceUnits, setTerrain, type ApplyResult } from "./act";
import type { Action, GameEvent } from "./actions";
import { bondsAfterFight, bondsAtPhaseEnd } from "./bonds";
import { applyDrop, applyRescue } from "./carry";
import { resolveCombat, statusHitRate } from "./combat";
import { armedAt, returnSiegeWeapon, weaponChoices } from "./siege";
import { rollPercent } from "./rng";
import { applyBuy, applyOpen, applyTalk, applyVisit } from "./field";
import { areAllied, getClass, getUnit, manhattan, samePos, terrainAt, unitAt } from "./grid";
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
import { canSeize, evaluateOutcome } from "./objectives";
import { applyEscape } from "./escape";
import { applyBreak, burnUnits, igniteAfterFight, nightOn, spreadFire } from "./terrainFx";
import { combatExp, EXP_PER_LEVEL, gainExp, gainWeaponExp } from "./progression";
import { canPromote, promote, promotionOptions } from "./promotion";
import { REGENERATE_PERCENT, staffHeal } from "./skills";
import type { Faction, GameData, GameState, Pos, Rect, StaffDef, UnitState } from "./types";

export { CONVOY_SIZE, type ApplyResult };

const PHASE_ORDER: readonly Faction[] = ["player", "enemy", "ally"];

/** Tides and storms: whether `turn` falls in the second half of its 2×`every`-turn cycle (high, blowing). */
export const secondHalf = (turn: number, every: number): boolean => Math.floor((turn - 1) / every) % 2 === 1;

/** What the tide turns flats into: sea, or shallows under someone standing there. */
export const TIDE_SEA = "sea";
export const TIDE_WET = "shallows";

/** The single entry point for changing game state. Pure: never mutates `state`. */
export function apply(data: GameData, state: GameState, action: Action): ApplyResult {
  if (state.outcome !== "ongoing") return fail("The battle is over");
  const result = crackIce(data, state, action, applyAction(data, state, action));
  // Defend is lost the moment an enemy stands on the tile; Arrive is won the moment a lord does.
  if (result.ok && result.state.outcome === "ongoing" && (state.objective.type === "defend" || state.objective.type === "arrive" || state.objective.type === "escort")) {
    const outcome = evaluateOutcome(result.state, []);
    if (outcome !== "ongoing") {
      return done({ ...result.state, outcome }, [...result.events, { type: "battle-ended", outcome }]);
    }
  }
  return result;
}

/**
 * Thin ice (3.6): the tile a unit moved off breaks (its terrain's `cracksTo`, open water), as
 * the unit leaves it: the change comes right after the move.
 */
function crackIce(data: GameData, before: GameState, action: Action, result: ApplyResult): ApplyResult {
  if (!result.ok || !("path" in action) || action.path.length < 2) return result;
  const from = action.path[0]!;
  const to = terrainAt(data, before.map, from).cracksTo;
  if (!to || result.state.units.some((u) => samePos(u.pos, from))) return result;
  const changed: GameEvent = { type: "terrain-changed", at: from, terrain: to };
  const at = result.events.findIndex((e) => e.type === "unit-moved") + 1;
  return done(setTerrain(result.state, from, to), [...result.events.slice(0, at), changed, ...result.events.slice(at)]);
}

function applyAction(data: GameData, state: GameState, action: Action): ApplyResult {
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
    case "visit":
      return applyVisit(data, state, action);
    case "buy":
      return applyBuy(data, state, action);
    case "open":
      return applyOpen(data, state, action);
    case "talk":
      return applyTalk(data, state, action);
    case "rescue":
      return applyRescue(data, state, action);
    case "drop":
      return applyDrop(data, state, action);
    case "seize":
      return applySeize(data, state, action);
    case "escape":
      return applyEscape(data, state, action);
    case "break":
      return applyBreak(data, state, action);
    case "end-phase":
      return applyEndPhase(data, state);
  }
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

  const choice = weaponChoices(data, state.map, unit, end).find((c) => c.slot === action.weaponSlot);
  if (!choice) return fail(`${unit.name} cannot attack with slot ${action.weaponSlot}`);
  const weapon = choice.weapon;

  const target = getUnit(state, action.targetId);
  if (!target) return fail(`No unit '${action.targetId}'`);
  if (areAllied(unit.faction, target.faction)) return fail(`${target.name} is not an enemy`);
  if (!weaponReaches(weapon, end, target.pos)) return fail(`${target.name} is out of range`);
  const targetWeapon = equippedWeapon(data, target)?.item ?? null;

  const attacker = armedAt(data, state.map, unit, end, action.weaponSlot);
  const result = resolveCombat(data, state, attacker, target, state.rng);
  let rng = result.rng;
  let a: UnitState = { ...returnSiegeWeapon(result.attacker, action.weaponSlot, weapon.id), hasActed: true };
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
      forecast: result.forecast,
      attackerPos: end,
      defenderPos: target.pos,
    },
  ];
  const died = [a, d].filter((u) => u.hp <= 0);
  for (const u of died) events.push({ type: "unit-died", unitId: u.id });
  // A fallen player unit's items (as they are now) go to the convoy, as far as it has room.
  // In Casual mode the unit keeps them instead, for when it returns after the chapter.
  let convoy = state.convoy;
  let fallenItems = state.fallenItems;
  for (const u of died.filter((x) => x.faction === "player" && x.inventory.length > 0)) {
    if (state.casual) {
      fallenItems = [...(fallenItems ?? []), { unitId: u.id, items: u.inventory }];
      continue;
    }
    const room = Math.max(0, CONVOY_SIZE - convoy.length);
    const kept = u.inventory.slice(0, room);
    convoy = [...convoy, ...kept];
    events.push({ type: "items-to-convoy", unitId: u.id, itemIds: kept.map((s) => s.itemId), lost: u.inventory.slice(room).map((s) => s.itemId) });
  }

  // A defeated thief's loot goes to whoever defeated it (or the convoy, if its hands are full).
  for (const [thief, victor] of [[d, a], [a, d]] as const) {
    if (thief.hp > 0 || victor.hp <= 0 || victor.faction !== "player" || !thief.stolen?.length) continue;
    let winner = victor;
    for (const stack of thief.stolen) {
      const g = giveItem({ ...state, convoy }, winner, stack);
      winner = g.unit;
      convoy = g.convoy;
      events.push({ type: "item-gained", unitId: victor.id, itemId: stack.itemId, toConvoy: g.toConvoy });
    }
    if (victor === a) a = winner;
    else d = winner;
  }

  // Weapon and character experience for survivors.
  const struck = (id: string) => result.strikes.some((s) => s.strikerId === id);
  const landed = (id: string) => result.strikes.some((s) => s.strikerId === id && s.hit);
  if (a.hp > 0 && struck(a.id)) a = gainWeaponExp(a, weapon.kind, weapon.wexp);
  if (d.hp > 0 && targetWeapon && struck(d.id)) d = gainWeaponExp(d, targetWeapon.kind, targetWeapon.wexp);
  const award = (u: UnitState, other: UnitState): UnitState => {
    if (u.hp <= 0) return u;
    const r = gainExp(data, u, expGain(state, u, combatExp(u, other, landed(u.id), other.hp <= 0)), rng);
    rng = r.rng;
    events.push(...r.events);
    return r.unit;
  };
  const aFinal = award(a, d);
  const dFinal = award(d, a);

  let next: GameState = {
    ...state,
    units: replaceUnits(state, [aFinal, dFinal]),
    rng,
    convoy,
    ...(fallenItems ? { fallenItems } : {}),
    ...tallied(state.tally, [
      [a, d],
      [d, a],
    ]),
  };
  next = { ...next, ...bondsAfterFight(next, [a.id, d.id]) };
  // Fire (4.2): a hit with an igniting weapon sets the struck unit's tile alight.
  const lit = igniteAfterFight(data, next, {
    strikes: result.strikes,
    sides: [
      { unit: a, weaponId: weapon.id, pos: end, opponentPos: target.pos },
      { unit: d, weaponId: targetWeapon?.id ?? null, pos: target.pos, opponentPos: end },
    ],
  });
  next = lit.state;
  events.push(...lit.events);
  const outcome = evaluateOutcome(next, died);
  if (outcome !== "ongoing") {
    next = { ...next, outcome };
    events.push({ type: "battle-ended", outcome });
  }
  return done(next, events);
}

/**
 * The battle's tally after a fight: each player unit in it gets a fight, and a kill if the
 * other side fell. `pairs` lists [unit, opponent] as they left the fight.
 */
function tallied(tally: GameState["tally"], pairs: ReadonlyArray<readonly [UnitState, UnitState]>): Pick<GameState, "tally"> {
  const players = pairs.filter(([u]) => u.faction === "player");
  if (players.length === 0) return tally ? { tally } : {};
  const next = { ...tally };
  for (const [u, other] of players) {
    const t = next[u.id] ?? { combats: 0, kills: 0 };
    next[u.id] = { combats: t.combats + 1, kills: t.kills + (other.hp <= 0 ? 1 : 0) };
  }
  return { tally: next };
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
  if (!weaponReaches(staff, end, target.pos)) return fail(`${target.name} is out of range`);
  if (staff.sleep !== undefined) return applySleep(data, state, unit, end, moved, action.slot, staff, target);
  if (!areAllied(unit.faction, target.faction)) return fail(`${target.name} is not an ally`);
  if (target.hp >= target.stats.hp) return fail(`${target.name} is not hurt`);

  const amount = Math.min(target.stats.hp - target.hp, staffHeal(data, unit, staff));
  const spent = spendUse(unit.inventory, action.slot);
  const events: GameEvent[] = [
    ...moved,
    { type: "healed", unitId: target.id, byId: unit.id, amount, hpAfter: target.hp + amount },
  ];
  if (spent.broke) events.push({ type: "item-broke", unitId: unit.id, itemId: staff.id });

  const healer = gainWeaponExp({ ...unit, pos: end, inventory: spent.inventory, hasActed: true }, "staff", staff.wexp);
  const r = gainExp(data, healer, expGain(state, healer, staff.exp), state.rng);
  events.push(...r.events);
  const units = replaceUnits(state, [r.unit, { ...target, hp: target.hp + amount }]);
  return done({ ...state, units, rng: r.rng }, events);
}

/** EXP from an action; with the `instantlevel` cheat at least enough for the next level. */
const expGain = (state: GameState, unit: UnitState, amount: number): number =>
  state.instantLevel && amount > 0 ? Math.max(amount, EXP_PER_LEVEL - unit.exp) : amount;

/** Sleep staff: on a hit, the hostile target sleeps through its next `staff.sleep` phases. */
function applySleep(
  data: GameData,
  state: GameState,
  unit: UnitState,
  end: Pos,
  moved: GameEvent[],
  slot: number,
  staff: StaffDef,
  target: UnitState,
): ApplyResult {
  if (areAllied(unit.faction, target.faction)) return fail(`${target.name} is not an enemy`);
  if (target.sleep) return fail(`${target.name} is already asleep`);

  const [hit, rng] = rollPercent(state.rng, statusHitRate(unit, target));
  const spent = spendUse(unit.inventory, slot);
  const events: GameEvent[] = [...moved, { type: "status", unitId: target.id, byId: unit.id, status: "sleep", hit }];
  if (spent.broke) events.push({ type: "item-broke", unitId: unit.id, itemId: staff.id });

  const caster = gainWeaponExp({ ...unit, pos: end, inventory: spent.inventory, hasActed: true }, "staff", staff.wexp);
  const r = gainExp(data, caster, expGain(state, caster, hit ? staff.exp : 1), rng);
  events.push(...r.events);
  const sleeper: UnitState = hit ? { ...target, sleep: staff.sleep! } : target;
  return done({ ...state, units: replaceUnits(state, [r.unit, sleeper]), rng: r.rng }, events);
}

function applyUseItem(data: GameData, state: GameState, action: Extract<Action, { type: "use-item" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;

  const stack = unit.inventory[action.slot];
  const item = stack ? getItem(data, stack.itemId) : undefined;
  if (!item || !isConsumable(item)) return fail(`${unit.name} has nothing usable in slot ${action.slot}`);

  if (item.promotes) {
    if (!canPromote(data, unit)) return fail(`${unit.name} cannot promote yet`);
    const options = promotionOptions(data, unit);
    const to = action.promoteTo ?? (options.length === 1 ? options[0]! : undefined);
    if (!to) return fail(`Choose what ${unit.name} becomes`);
    if (!options.includes(to)) return fail(`${unit.name} can't become that`);
    const spent = spendUse(unit.inventory, action.slot);
    const p = promote(data, { ...unit, inventory: spent.inventory }, to);
    const promoted: UnitState = { ...p.unit, pos: end, hasActed: true };
    const events: GameEvent[] = [
      ...moved,
      { type: "promoted", unitId: unit.id, classFrom: unit.classId, classTo: promoted.classId, gains: p.gains, stats: promoted.stats },
    ];
    return done({ ...state, units: replaceUnits(state, [promoted]) }, events);
  }
  if (item.boost) {
    const { stat, amount } = item.boost;
    const cap = getClass(data, unit.classId).caps[stat];
    const gain = Math.max(0, Math.min(amount, cap - unit.stats[stat]));
    if (gain === 0) return fail(`${unit.name}'s ${stat} is already at its limit`);
    const spent = spendUse(unit.inventory, action.slot);
    const boosted: UnitState = {
      ...unit,
      pos: end,
      stats: { ...unit.stats, [stat]: unit.stats[stat] + gain },
      hp: stat === "hp" ? unit.hp + gain : unit.hp,
      inventory: spent.inventory,
      hasActed: true,
    };
    return done({ ...state, units: replaceUnits(state, [boosted]) }, [...moved, { type: "stat-boosted", unitId: unit.id, stat, amount: gain }]);
  }
  if (item.heal === undefined) return fail(`${item.name} cannot be used like that`);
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

/**
 * Next faction (in phase order) that has living units, wrapping around to a new turn. The
 * enemy phase also comes when reinforcements are due, even with no enemy left on the map:
 * they arrive at its start (skipping it left them waiting for ever once the map was cleared).
 */
export function nextPhase(state: GameState): { phase: Faction; turn: number } {
  const start = PHASE_ORDER.indexOf(state.phase);
  for (let step = 1; step <= PHASE_ORDER.length; step++) {
    const idx = (start + step) % PHASE_ORDER.length;
    const phase = PHASE_ORDER[idx]!;
    const wrapped = start + step >= PHASE_ORDER.length;
    const turn = wrapped ? state.turn + 1 : state.turn;
    const arriving = phase === "enemy" && state.reinforcements.some((r) => r.turn <= turn);
    if (phase === "player" || arriving || state.units.some((u) => u.faction === phase)) {
      return { phase, turn };
    }
  }
  return { phase: state.phase, turn: state.turn };
}

const inRect = (r: Rect, p: Pos) => p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h;

function applyEndPhase(data: GameData, stateBefore: GameState): ApplyResult {
  // Bonded pairs side by side as the player phase ends grow closer.
  const state = stateBefore.phase === "player" ? { ...stateBefore, ...bondsAtPhaseEnd(stateBefore) } : stateBefore;
  const { phase, turn } = nextPhase(state);
  const events: GameEvent[] = [];
  // At every phase change all units return to their ready state (GBA behaviour:
  // player units un-grey when the enemy phase begins).
  let units = state.units.map((u) => (u.hasActed || u.hasMoved ? { ...u, hasActed: false, hasMoved: false } : u));
  // Healing terrain (oases), and a boss's Regenerate, restore units of the faction whose phase begins.
  units = units.map((u) => {
    const heal = u.faction === phase ? Math.max(terrainAt(data, state.map, u.pos).heal ?? 0, u.trait === "regenerate" ? REGENERATE_PERCENT : 0) || undefined : undefined;
    if (!heal || u.hp >= u.stats.hp) return u;
    const amount = Math.min(u.stats.hp - u.hp, Math.ceil((u.stats.hp * heal) / 100));
    events.push({ type: "healed", unitId: u.id, byId: u.id, amount, hpAfter: u.hp + amount });
    return { ...u, hp: u.hp + amount };
  });
  // Fire (4.2) burns units of the faction whose phase begins.
  const burned = burnUnits(data, state, units, phase);
  units = burned.units;
  events.push(...burned.events);
  // Sleepers of the faction whose phase begins spend it asleep.
  units = units.map((u) => {
    if (u.faction !== phase || !u.sleep) return u;
    const { sleep, ...rest } = u;
    return sleep > 1 ? { ...rest, sleep: sleep - 1, hasActed: true } : { ...rest, hasActed: true };
  });
  let reinforcements = state.reinforcements;

  if (phase === "enemy") {
    // Reinforcements arrive; one whose tile is taken waits for a later turn.
    const stillPending: typeof reinforcements[number][] = [];
    for (const r of reinforcements) {
      const blocked = units.some((u) => u.pos.x === r.unit.pos.x && u.pos.y === r.unit.pos.y);
      if (r.turn <= turn && !blocked) {
        units = [...units, r.unit];
        events.push({ type: "unit-spawned", unitId: r.unit.id });
      } else {
        stillPending.push(r);
      }
    }
    reinforcements = stillPending;

    // Zone units wake up for good once a hostile stands in their zone or they have been hurt.
    units = units.map((u) => {
      if (u.ai !== "zone" || u.aiTriggered || !u.aiZone) return u;
      const zone = u.aiZone;
      const intruder = units.some((o) => !areAllied(o.faction, u.faction) && inRect(zone, o.pos));
      return intruder || u.hp < u.stats.hp ? { ...u, aiTriggered: true } : u;
    });
  }

  // The tide turns, and sandstorms rise and fall, at the start of a turn.
  let map = state.map;
  let tide = state.tide;
  let storm = state.storm;
  const newTurn = phase === "player" && turn !== state.turn;
  if (storm && newTurn && secondHalf(turn, storm.every) !== storm.blowing) {
    storm = { ...storm, blowing: !storm.blowing };
    events.push({ type: "storm", blowing: storm.blowing });
  }
  if (tide && newTurn) {
    const high = secondHalf(turn, tide.every);
    if (high !== tide.high) {
      tide = { ...tide, high };
      const terrain = [...map.terrain];
      tide.tiles.forEach((p, i) => {
        const occupied = units.some((u) => u.pos.x === p.x && u.pos.y === p.y);
        const to = high ? (occupied ? TIDE_WET : TIDE_SEA) : tide!.low[i]!;
        terrain[p.y * map.width + p.x] = to;
        events.push({ type: "terrain-changed", at: p, terrain: to });
      });
      map = { ...map, terrain };
      events.unshift({ type: "tide", rising: high });
    }
  }

  // Night falls or day breaks (4.2), and fires spread and burn out, at the start of a turn.
  let daylight = state.daylight;
  if (daylight && newTurn && nightOn(daylight, turn) !== daylight.night) {
    daylight = { ...daylight, night: !daylight.night };
    events.push({ type: "daylight", night: daylight.night });
  }
  let fire = state.fire;
  if (fire && newTurn) {
    const spread = spreadFire(data, { ...state, map, units });
    map = spread.state.map;
    fire = spread.state.fire;
    events.push(...spread.events);
  }

  // A puzzle (4.3) is lost once its last turn is over without a win.
  if (state.limit && turn > state.limit.turns) {
    return done({ ...state, units, outcome: "defeat" }, [{ type: "battle-ended", outcome: "defeat" }]);
  }
  // Survive / Defend: the chapter is won once the last required turn is over.
  if ((state.objective.type === "survive" || state.objective.type === "defend") && turn > state.objective.turns) {
    return done({ ...state, units, outcome: "victory" }, [{ type: "battle-ended", outcome: "victory" }]);
  }
  return done(
    { ...state, units, phase, turn, reinforcements, map, ...(tide ? { tide } : {}), ...(storm ? { storm } : {}), ...(fire ? { fire } : {}), ...(daylight ? { daylight } : {}) },
    [{ type: "phase-started", phase, turn }, ...events],
  );
}

/** True when every unit of the current phase's faction has acted. */
export function isPhaseComplete(state: GameState): boolean {
  return state.units.filter((u) => u.faction === state.phase).every((u) => u.hasActed);
}
