import { getClass, inBounds, manhattan, posKey } from "./grid";
import {
  RANK_THRESHOLDS,
  RANKS,
  type ConsumableDef,
  type Forge,
  type GameData,
  type ItemDef,
  type ItemStack,
  type MapState,
  type Pos,
  type Rank,
  type RankType,
  type StaffDef,
  type UnitState,
  type WeaponDef,
} from "./types";

export const MAX_INVENTORY = 5;

export function getItem(data: GameData, id: string): ItemDef {
  const item = data.items[id];
  if (!item) throw new Error(`Unknown item '${id}'`);
  return item;
}

export const isWeapon = (item: ItemDef): item is WeaponDef => item.kind !== "staff" && item.kind !== "consumable";
export const isStaff = (item: ItemDef): item is StaffDef => item.kind === "staff";
export const isConsumable = (item: ItemDef): item is ConsumableDef => item.kind === "consumable";

/** The highest rank reached with `exp` weapon experience, or null below E. */
export function rankFor(exp: number): Rank | null {
  let best: Rank | null = null;
  for (const r of RANKS) if (exp >= RANK_THRESHOLDS[r]) best = r;
  return best;
}

/** Whether the unit's class and weapon rank allow using a weapon or staff. */
export function meetsRank(data: GameData, unit: UnitState, kind: RankType, rank: Rank): boolean {
  if (!getClass(data, unit.classId).weaponTypes.includes(kind)) return false;
  return (unit.weaponRanks[kind] ?? 0) >= RANK_THRESHOLDS[rank];
}

/** Can attack with this stack: a weapon the unit's class and rank allow, with uses left. */
export function canWield(data: GameData, unit: UnitState, stack: ItemStack): boolean {
  const item = getItem(data, stack.itemId);
  return stack.uses > 0 && isWeapon(item) && meetsRank(data, unit, item.kind, item.rank);
}

export function canUseStaff(data: GameData, unit: UnitState, stack: ItemStack): boolean {
  const item = getItem(data, stack.itemId);
  return stack.uses > 0 && isStaff(item) && meetsRank(data, unit, "staff", item.rank);
}

/** Inventory slots holding weapons the unit can currently use, in inventory order. */
export function usableWeaponSlots(data: GameData, unit: UnitState): number[] {
  return unit.inventory.flatMap((stack, slot) => (canWield(data, unit, stack) ? [slot] : []));
}

export function usableStaffSlots(data: GameData, unit: UnitState): number[] {
  return unit.inventory.flatMap((stack, slot) => (canUseStaff(data, unit, stack) ? [slot] : []));
}

/** The weapon in `slot`; throws if that slot does not hold a weapon. */
export function weaponInSlot(data: GameData, unit: UnitState, slot: number): WeaponDef {
  const stack = unit.inventory[slot];
  const item = stack ? getItem(data, stack.itemId) : undefined;
  if (!item || !isWeapon(item)) throw new Error(`${unit.name} has no weapon in slot ${slot}`);
  return forged(item, stack!);
}

/** How many steps of forging a weapon has had (Mt +1, Hit +5 and Crit +5 are a step each). */
export const forgeSteps = (forge: Forge | undefined): number => (forge ? forge.might + forge.hit / 5 + forge.crit / 5 : 0);

/** A weapon as forged in `stack`: its numbers raised, and "+n" after its name for n steps. */
export function forged(item: WeaponDef, stack: ItemStack): WeaponDef {
  const f = stack.forge;
  if (!f || forgeSteps(f) === 0) return item;
  return { ...item, name: `${item.name}+${forgeSteps(f)}`, might: item.might + f.might, hit: item.hit + f.hit, crit: item.crit + f.crit };
}

/** The name an item shows in lists: a forged weapon's with its "+n". */
export function stackName(data: GameData, stack: ItemStack): string {
  const item = getItem(data, stack.itemId);
  return isWeapon(item) ? forged(item, stack).name : item.name;
}

export type Equipped = { readonly slot: number; readonly stack: ItemStack; readonly item: WeaponDef };

/** The equipped weapon is the first usable weapon in the inventory. */
export function equippedWeapon(data: GameData, unit: UnitState): Equipped | null {
  const slot = usableWeaponSlots(data, unit)[0];
  if (slot === undefined) return null;
  const stack = unit.inventory[slot]!;
  return { slot, stack, item: forged(getItem(data, stack.itemId) as WeaponDef, stack) };
}

/** Moves the item in `slot` to the top of the inventory, making it the equipped weapon. */
export function equip(unit: UnitState, slot: number): UnitState {
  const stack = unit.inventory[slot];
  if (!stack || slot === 0) return unit;
  const rest = unit.inventory.filter((_, i) => i !== slot);
  return { ...unit, inventory: [stack, ...rest] };
}

/** Spends one use of the item in `slot`; returns the new inventory and whether it broke. */
export function spendUse(inventory: readonly ItemStack[], slot: number): { inventory: ItemStack[]; broke: boolean } {
  const stack = inventory[slot];
  if (!stack) return { inventory: [...inventory], broke: false };
  const uses = stack.uses - 1;
  return uses > 0
    ? { inventory: inventory.map((s, i) => (i === slot ? { ...s, uses } : s)), broke: false }
    : { inventory: inventory.filter((_, i) => i !== slot), broke: true };
}

export const inWeaponRange = (item: { range: readonly [number, number] }, distance: number): boolean =>
  distance >= item.range[0] && distance <= item.range[1];

export function weaponReaches(item: { range: readonly [number, number] }, from: Pos, to: Pos): boolean {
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
  const ranges = usableWeaponSlots(data, unit).map((slot) => weaponInSlot(data, unit, slot).range);
  // A siege weapon on the tile (see siege.ts) adds its range.
  const siegeId = data.terrain[map.terrain[from.y * map.width + from.x] ?? ""]?.siege;
  const siege = siegeId ? data.items[siegeId] : undefined;
  if (siege && isWeapon(siege) && getClass(data, unit.classId).weaponTypes.includes(siege.kind)) ranges.push(siege.range);
  for (const range of ranges) for (const p of tilesInRange(map, from, range)) out.add(posKey(p));
  return out;
}

/**
 * Validates an item exchange expressed as indexes into `[...a, ...b]`: `keep`
 * lists (in order) what ends up in `a`; everything else goes to `b` in original
 * order. Returns the two new lists, or an error.
 */
export function partitionItems(
  a: readonly ItemStack[],
  b: readonly ItemStack[],
  keep: readonly number[],
  maxA: number,
  maxB: number,
): { a: ItemStack[]; b: ItemStack[] } | { error: string } {
  const all = [...a, ...b];
  const chosen = new Set(keep);
  if (chosen.size !== keep.length) return { error: "an item was listed twice" };
  if (keep.some((i) => !Number.isInteger(i) || i < 0 || i >= all.length)) return { error: "unknown item index" };
  if (keep.length > maxA) return { error: `can hold at most ${maxA} items` };
  const rest = all.filter((_, i) => !chosen.has(i));
  if (rest.length > maxB) return { error: `can hold at most ${maxB} items` };
  return { a: keep.map((i) => all[i]!), b: rest };
}
