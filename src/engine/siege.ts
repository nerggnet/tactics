// Siege weapons (ballistae): a terrain tile with `siege` names a weapon that any unit
// standing on it may fire, if its class can use that weapon type (bows, for ballistae).
// The weapon isn't an inventory item; for an attack it is lent to the unit as a temporary
// first inventory slot, so the normal combat rules apply unchanged.

import { getClass, terrainAt } from "./grid";
import { equip, getItem, isWeapon, usableWeaponSlots, weaponInSlot } from "./items";
import type { GameData, MapState, Pos, UnitState, WeaponDef } from "./types";

/** The weapon slot number meaning "the siege weapon on this tile". */
export const SIEGE_SLOT = -1;

/** The siege weapon the unit could fire from `at`, if any. */
export function siegeWeaponAt(data: GameData, map: MapState, unit: UnitState, at: Pos): WeaponDef | null {
  const id = terrainAt(data, map, at).siege;
  if (!id) return null;
  const item = getItem(data, id);
  return isWeapon(item) && getClass(data, unit.classId).weaponTypes.includes(item.kind) ? item : null;
}

export type WeaponChoice = { readonly slot: number; readonly weapon: WeaponDef };

/** Everything the unit could attack with from `at`: its usable weapons, plus a siege weapon there. */
export function weaponChoices(data: GameData, map: MapState, unit: UnitState, at: Pos): WeaponChoice[] {
  const own = usableWeaponSlots(data, unit).map((slot) => ({ slot, weapon: weaponInSlot(data, unit, slot) }));
  const siege = siegeWeaponAt(data, map, unit, at);
  return siege ? [...own, { slot: SIEGE_SLOT, weapon: siege }] : own;
}

/** The unit on `at` with the chosen weapon equipped (a siege weapon is lent as the first slot). */
export function armedAt(data: GameData, map: MapState, unit: UnitState, at: Pos, slot: number): UnitState {
  const placed = { ...unit, pos: at };
  if (slot !== SIEGE_SLOT) return equip(placed, slot);
  const siege = siegeWeaponAt(data, map, unit, at);
  return siege ? { ...placed, inventory: [{ itemId: siege.id, uses: siege.uses }, ...placed.inventory] } : placed;
}

/** Takes a lent siege weapon back after the attack. */
export function returnSiegeWeapon(unit: UnitState, slot: number, siegeId: string): UnitState {
  if (slot !== SIEGE_SLOT || unit.inventory[0]?.itemId !== siegeId) return unit;
  return { ...unit, inventory: unit.inventory.slice(1) };
}
