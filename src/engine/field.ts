// Map events a unit can trigger: visiting villages, opening doors and chests, talking.

import { actingUnit, done, fail, giveItem, replaceUnits, setTerrain, type ApplyResult } from "./act";
import type { Action, GameEvent } from "./actions";
import { getClass, getUnit, manhattan, samePos, terrainAt } from "./grid";
import { getItem, spendUse } from "./items";
import type { Chest, ConsumableDef, GameData, GameState, Pos, Talk, UnitState, Village } from "./types";

export const villageAt = (state: GameState, p: Pos): Village | undefined =>
  state.villages.find((v) => !v.visited && samePos(v.at, p));

export const chestAt = (state: GameState, p: Pos): Chest | undefined => state.chests.find((c) => samePos(c.at, p));

/** Talks `unit` could start with someone adjacent to `at`. */
export function talksFrom(state: GameState, unit: UnitState, at: Pos): Talk[] {
  return state.talks.filter((t) => {
    const target = getUnit(state, t.toId);
    return t.fromId === unit.id && target !== undefined && manhattan(target.pos, at) === 1;
  });
}

/** Inventory slots holding a key for `lock`. */
export function keySlots(data: GameData, unit: UnitState, lock: "door" | "chest"): number[] {
  return unit.inventory.flatMap((s, i) => {
    const item = getItem(data, s.itemId);
    return item.kind === "consumable" && (item as ConsumableDef).opens?.includes(lock) ? [i] : [];
  });
}

export const picksLocks = (data: GameData, unit: UnitState): boolean => getClass(data, unit.classId).picksLocks === true;

/** Locked tiles the unit could open from `at`: doors next to it, a chest under it (with a matching key). */
export function openableFrom(data: GameData, state: GameState, unit: UnitState, at: Pos): Pos[] {
  const candidates: Pos[] = [at, { x: at.x + 1, y: at.y }, { x: at.x - 1, y: at.y }, { x: at.x, y: at.y + 1 }, { x: at.x, y: at.y - 1 }];
  return candidates.filter((p) => {
    if (p.x < 0 || p.y < 0 || p.x >= state.map.width || p.y >= state.map.height) return false;
    const lock = terrainAt(data, state.map, p).lock;
    if (!lock || (!picksLocks(data, unit) && keySlots(data, unit, lock).length === 0)) return false;
    return lock === "chest" ? samePos(p, at) : !samePos(p, at);
  });
}

export function applyVisit(data: GameData, state: GameState, action: Extract<Action, { type: "visit" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  if (unit.faction !== "player") return fail("Only player units visit villages");
  const village = villageAt(state, end);
  if (!village) return fail("There is no village to visit here");

  let next: GameState = { ...state, villages: state.villages.map((v) => (v === village ? { ...v, visited: true } : v)) };
  let visitor: UnitState = { ...unit, pos: end, hasActed: true };
  const events: GameEvent[] = [...moved];
  if (village.lines.length > 0) events.push({ type: "dialogue", lines: village.lines });
  if (village.item) {
    const g = giveItem(next, visitor, { itemId: village.item, uses: getItem(data, village.item).uses });
    visitor = g.unit;
    next = { ...next, convoy: g.convoy };
    events.push({ type: "item-gained", unitId: unit.id, itemId: village.item, toConvoy: g.toConvoy });
  }
  return done({ ...next, units: replaceUnits(next, [visitor]) }, events);
}

export function applyOpen(data: GameData, state: GameState, action: Extract<Action, { type: "open" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;

  if (!openableFrom(data, state, unit, end).some((p) => samePos(p, action.at))) return fail("Nothing to open there");
  const terrain = terrainAt(data, state.map, action.at);
  if (action.keySlot === null) {
    if (!picksLocks(data, unit)) return fail(`${unit.name} needs a key`);
  } else if (!keySlots(data, unit, terrain.lock!).includes(action.keySlot)) {
    return fail("That item is not a matching key");
  }

  const spent = action.keySlot === null ? { inventory: [...unit.inventory], broke: false } : spendUse(unit.inventory, action.keySlot);
  let opener: UnitState = { ...unit, pos: end, inventory: spent.inventory, hasActed: true };
  let next = setTerrain(state, action.at, terrain.opensTo ?? "plains");
  const events: GameEvent[] = [...moved, { type: "terrain-changed", at: action.at, terrain: terrain.opensTo ?? "plains" }];
  if (spent.broke && action.keySlot !== null) events.push({ type: "item-broke", unitId: unit.id, itemId: unit.inventory[action.keySlot]!.itemId });

  const chest = terrain.lock === "chest" ? chestAt(state, action.at) : undefined;
  if (chest) {
    next = { ...next, chests: next.chests.filter((c) => c !== chest) };
    const g = giveItem(next, opener, { itemId: chest.item, uses: getItem(data, chest.item).uses });
    opener = g.unit;
    next = { ...next, convoy: g.convoy };
    events.push({ type: "item-gained", unitId: unit.id, itemId: chest.item, toConvoy: g.toConvoy });
  }
  return done({ ...next, units: replaceUnits(next, [opener]) }, events);
}

export function applyTalk(data: GameData, state: GameState, action: Extract<Action, { type: "talk" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  const talk = talksFrom(state, unit, end).find((t) => t.toId === action.targetId);
  if (!talk) return fail("Nobody to talk to there");
  const target = getUnit(state, talk.toId)!;

  const events: GameEvent[] = [...moved, { type: "dialogue", lines: talk.lines }];
  let units = replaceUnits(state, [{ ...unit, pos: end, hasActed: true }]);
  if (talk.recruitAs) {
    // The recruit changes sides under its character id, keeping its current HP and items.
    const { id, growths, weaponRanks } = talk.recruitAs;
    const recruit: UnitState = { ...target, id, faction: "player", growths, weaponRanks, hasActed: true, exp: 0 };
    delete (recruit as { ai?: unknown }).ai;
    delete (recruit as { aiZone?: unknown }).aiZone;
    delete (recruit as { aiTriggered?: unknown }).aiTriggered;
    delete (recruit as { isBoss?: unknown }).isBoss;
    units = units.map((u) => (u.id === target.id ? recruit : u));
    events.push({ type: "recruited", unitId: id, fromId: target.id });
  }
  const talks = state.talks.filter((t) => t !== talk && t.toId !== target.id);
  return done({ ...state, units, talks }, events);
}
