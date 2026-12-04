// Map events a unit can trigger: visiting villages, opening doors and chests, talking.

import { actingUnit, done, fail, giveItem, replaceUnits, setTerrain, type ApplyResult } from "./act";
import type { Action, GameEvent } from "./actions";
import { getClass, getUnit, manhattan, samePos, terrainAt } from "./grid";
import { getItem, spendUse } from "./items";
import type { Chest, ConsumableDef, GameData, GameState, Pos, Shop, Talk, UnitState, Village } from "./types";

export const villageAt = (state: GameState, p: Pos): Village | undefined =>
  state.villages.find((v) => !v.visited && samePos(v.at, p));

export const shopAt = (state: GameState, p: Pos): Shop | undefined => state.shops?.find((s) => samePos(s.at, p));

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

/** Thieves (the AI profile) break open chests without a key, whatever their class. */
const breaksChests = (unit: UnitState): boolean => unit.faction === "enemy" && unit.ai === "thief";

/** Locked tiles the unit could open from `at`: doors next to it, a chest under it (with a matching key). */
export function openableFrom(data: GameData, state: GameState, unit: UnitState, at: Pos): Pos[] {
  const candidates: Pos[] = [at, { x: at.x + 1, y: at.y }, { x: at.x - 1, y: at.y }, { x: at.x, y: at.y + 1 }, { x: at.x, y: at.y - 1 }];
  return candidates.filter((p) => {
    if (p.x < 0 || p.y < 0 || p.x >= state.map.width || p.y >= state.map.height) return false;
    const lock = terrainAt(data, state.map, p).lock;
    if (!lock || (!picksLocks(data, unit) && !(lock === "chest" && breaksChests(unit)) && keySlots(data, unit, lock).length === 0)) return false;
    return lock === "chest" ? samePos(p, at) : !samePos(p, at);
  });
}

export function applyVisit(data: GameData, state: GameState, action: Extract<Action, { type: "visit" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  const village = villageAt(state, end);
  if (!village) return fail("There is no village to visit here");
  if (unit.faction === "enemy") return razeVillage(data, state, unit, end, village, moved);
  if (unit.faction !== "player") return fail("Only player units visit villages");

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
  if (village.gold) {
    const total = (next.gold ?? 0) + village.gold;
    next = { ...next, gold: total };
    events.push({ type: "gold-gained", unitId: unit.id, amount: village.gold, total });
  }
  return done({ ...next, units: replaceUnits(next, [visitor]) }, events);
}

/** Whether `unit` is an enemy that burns villages. */
export const razes = (data: GameData, unit: UnitState): boolean =>
  unit.faction === "enemy" && getClass(data, unit.classId).razesVillages === true;

/** Raiders "visit" a village by burning it: its reward is lost and the tile becomes ruins. */
function razeVillage(data: GameData, state: GameState, unit: UnitState, at: Pos, village: Village, moved: GameEvent[]): ApplyResult {
  if (!razes(data, unit)) return fail(`${unit.name} does not raze villages`);
  const ruins = terrainAt(data, state.map, at).razesTo;
  let next: GameState = { ...state, villages: state.villages.map((v) => (v === village ? { ...v, visited: true, razed: true } : v)) };
  const events: GameEvent[] = [...moved, { type: "village-razed", at }];
  if (ruins) {
    next = setTerrain(next, at, ruins);
    events.push({ type: "terrain-changed", at, terrain: ruins });
  }
  return done({ ...next, units: replaceUnits(next, [{ ...unit, pos: at, hasActed: true }]) }, events);
}

export function applyOpen(data: GameData, state: GameState, action: Extract<Action, { type: "open" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;

  if (!openableFrom(data, state, unit, end).some((p) => samePos(p, action.at))) return fail("Nothing to open there");
  const terrain = terrainAt(data, state.map, action.at);
  if (action.keySlot === null) {
    if (!picksLocks(data, unit) && !(terrain.lock === "chest" && breaksChests(unit))) return fail(`${unit.name} needs a key`);
  } else if (!keySlots(data, unit, terrain.lock!).includes(action.keySlot)) {
    return fail("That item is not a matching key");
  }

  const spent = action.keySlot === null ? { inventory: [...unit.inventory], broke: false } : spendUse(unit.inventory, action.keySlot);
  let opener: UnitState = { ...unit, pos: end, inventory: spent.inventory, hasActed: true };
  let next = setTerrain(state, action.at, terrain.opensTo ?? "plains");
  const events: GameEvent[] = [...moved, { type: "terrain-changed", at: action.at, terrain: terrain.opensTo ?? "plains" }];
  if (spent.broke && action.keySlot !== null) events.push({ type: "item-broke", unitId: unit.id, itemId: unit.inventory[action.keySlot]!.itemId });

  const chest = terrain.lock === "chest" ? chestAt(state, action.at) : undefined;
  if (chest && unit.faction === "enemy") {
    // A thief keeps what it steals apart from its own items: it runs off with it.
    next = { ...next, chests: next.chests.filter((c) => c !== chest) };
    opener = { ...opener, stolen: [...(opener.stolen ?? []), { itemId: chest.item, uses: getItem(data, chest.item).uses }] };
    events.push({ type: "item-stolen", unitId: unit.id, itemId: chest.item });
  } else if (chest) {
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

export function applyBuy(data: GameData, state: GameState, action: Extract<Action, { type: "buy" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  if (unit.faction !== "player") return fail("Only player units buy at shops");
  const shop = shopAt(state, end);
  if (!shop) return fail("There is no shop here");
  if (!shop.items.includes(action.itemId)) return fail("The shop does not sell that");
  const item = getItem(data, action.itemId);
  const price = item.price ?? 0;
  const gold = state.gold ?? 0;
  if (!item.price || price > gold) return fail("Not enough gold");
  const g = giveItem(state, { ...unit, pos: end, hasMoved: true }, { itemId: item.id, uses: item.uses });
  const total = gold - price;
  const next: GameState = { ...state, gold: total, convoy: g.convoy };
  return done({ ...next, units: replaceUnits(next, [g.unit]) }, [
    ...moved,
    { type: "item-bought", unitId: unit.id, itemId: item.id, price, total, toConvoy: g.toConvoy },
  ]);
}
