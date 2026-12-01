import { getClass, inBounds, manhattan, posKey } from "./grid";
import type { GameData, ItemDef, ItemStack, MapState, Pos, UnitState } from "./types";

export function getItem(data: GameData, id: string): ItemDef {
  const item = data.items[id];
  if (!item) throw new Error(`Unknown item '${id}'`);
  return item;
}

export function canWield(data: GameData, unit: UnitState, stack: ItemStack): boolean {
  if (stack.uses <= 0) return false;
  return getClass(data, unit.classId).weaponTypes.includes(getItem(data, stack.itemId).kind);
}

/** Inventory slots holding weapons the unit can currently use, in inventory order. */
export function usableWeaponSlots(data: GameData, unit: UnitState): number[] {
  return unit.inventory.flatMap((stack, slot) => (canWield(data, unit, stack) ? [slot] : []));
}

export type Equipped = { readonly slot: number; readonly stack: ItemStack; readonly item: ItemDef };

/** The equipped weapon is the first usable weapon in the inventory. */
export function equippedWeapon(data: GameData, unit: UnitState): Equipped | null {
  const slot = usableWeaponSlots(data, unit)[0];
  if (slot === undefined) return null;
  const stack = unit.inventory[slot]!;
  return { slot, stack, item: getItem(data, stack.itemId) };
}

/** Moves the item in `slot` to the top of the inventory, making it the equipped weapon. */
export function equip(unit: UnitState, slot: number): UnitState {
  const stack = unit.inventory[slot];
  if (!stack || slot === 0) return unit;
  const rest = unit.inventory.filter((_, i) => i !== slot);
  return { ...unit, inventory: [stack, ...rest] };
}

export const inWeaponRange = (item: ItemDef, distance: number): boolean =>
  distance >= item.range[0] && distance <= item.range[1];

export function weaponReaches(item: ItemDef, from: Pos, to: Pos): boolean {
  return inWeaponRange(item, manhattan(from, to));
}

/** Tiles at a Manhattan distance within [min, max] of `from`. */
export function tilesInRange(map: MapState, from: Pos, [min, max]: readonly [number, number]): Pos[] {
  const out: Pos[] = [];
  for (let dy = -max; dy <= max; dy++) {
    for (let dx = -max; dx <= max; dx++) {
      const d = Math.abs(dx) + Math.abs(dy);
      const p = { x: from.x + dx, y: from.y + dy };
      if (d >= min && d <= max && inBounds(map, p)) out.push(p);
    }
  }
  return out;
}

/** Keys of all tiles the unit could hit from `from` with any usable weapon. */
export function attackTilesFrom(data: GameData, map: MapState, unit: UnitState, from: Pos): Set<string> {
  const out = new Set<string>();
  for (const slot of usableWeaponSlots(data, unit)) {
    const item = getItem(data, unit.inventory[slot]!.itemId);
    for (const p of tilesInRange(map, from, item.range)) out.add(posKey(p));
  }
  return out;
}
