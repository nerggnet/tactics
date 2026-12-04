// What a unit can do from a destination tile: the action menu's entries and the targets
// of each weapon or staff. Pure functions of the game state (plus what the player can see
// in fog), so the battle scene only has to show them.

import { dropTiles, rescueTargets } from "../../engine/carry";
import { openableFrom, shopAt, talksFrom, villageAt } from "../../engine/field";
import { areAllied, manhattan } from "../../engine/grid";
import { getItem, usableStaffSlots, weaponReaches } from "../../engine/items";
import { canSeize } from "../../engine/objectives";
import { canEscape } from "../../engine/escape";
import { canSupply } from "../../engine/reducer";
import { weaponChoices } from "../../engine/siege";
import type { GameData, GameState, Pos, StaffDef, UnitState, WeaponDef } from "../../engine/types";
import { canSee } from "../../engine/vision";
import type { TargetOption } from "./modes";

/** Tiles the player can see (null = no fog). */
type Seen = ReadonlySet<string> | null;

/** Weapons (inventory or a siege weapon on the tile) with at least one visible target in reach. */
export function attackOptions(data: GameData, state: GameState, seen: Seen, unit: UnitState, from: Pos): TargetOption[] {
  const hostiles = state.units.filter((u) => !areAllied(u.faction, unit.faction));
  return weaponChoices(data, state.map, unit, from).flatMap(({ slot, weapon }) => {
    const targets = hostiles.filter((h) => weaponReaches(weapon, from, h.pos) && canSee(seen, h.pos));
    return targets.length > 0 ? [{ slot, targets }] : [];
  });
}

/** Staffs with a target: hurt allies for healing staffs, awake visible foes for sleep. */
export function staffOptions(data: GameData, state: GameState, seen: Seen, unit: UnitState, from: Pos): TargetOption[] {
  const hurt = state.units.filter((u) => u.id !== unit.id && areAllied(u.faction, unit.faction) && u.hp < u.stats.hp);
  const awakeFoes = state.units.filter((u) => !areAllied(u.faction, unit.faction) && !u.sleep && canSee(seen, u.pos));
  return usableStaffSlots(data, unit).flatMap((slot) => {
    const staff = getItem(data, unit.inventory[slot]!.itemId) as StaffDef;
    const pool = staff.sleep !== undefined ? awakeFoes : hurt;
    const targets = pool.filter((u) => weaponReaches(staff, from, u.pos));
    return targets.length > 0 ? [{ slot, targets }] : [];
  });
}

/** The weapon behind an attack option (an inventory weapon or the siege weapon on the tile). */
export function weaponFor(data: GameData, state: GameState, unit: UnitState, from: Pos, slot: number): WeaponDef {
  const choice = weaponChoices(data, state.map, unit, from).find((c) => c.slot === slot);
  if (!choice) throw new Error(`No weapon for slot ${slot}`);
  return choice.weapon;
}

/** Units of the same faction next to `from`. */
export function tradePartners(state: GameState, unit: UnitState, from: Pos): UnitState[] {
  return state.units.filter((u) => u.faction === unit.faction && u.id !== unit.id && manhattan(u.pos, from) === 1);
}

/** The action menu for `unit` after moving to `from`, in menu order (always ending with Wait). */
export function actionMenu(data: GameData, state: GameState, seen: Seen, unit: UnitState, from: Pos): string[] {
  return [
    ...(canSeize(state.objective, unit, from) ? ["Seize"] : []),
    ...(unit.faction === "player" && canEscape(state, unit, from) ? ["Escape"] : []),
    ...(talksFrom(state, unit, from).length > 0 ? ["Talk"] : []),
    ...(attackOptions(data, state, seen, unit, from).length > 0 ? ["Attack"] : []),
    ...(staffOptions(data, state, seen, unit, from).length > 0 ? ["Staff"] : []),
    ...(villageAt(state, from) ? ["Visit"] : []),
    ...(unit.faction === "player" && shopAt(state, from) ? ["Shop"] : []),
    ...(openableFrom(data, state, unit, from).length > 0 ? ["Open"] : []),
    ...(unit.carrying
      ? dropTiles(data, state, unit, from).length > 0
        ? ["Drop"]
        : []
      : rescueTargets(data, state, unit, from).length > 0
        ? ["Rescue"]
        : []),
    ...(unit.inventory.length > 0 ? ["Item"] : []),
    ...(tradePartners(state, unit, from).length > 0 ? ["Trade"] : []),
    ...(canSupply(state, unit, from) ? ["Supply"] : []),
    "Wait",
  ];
}
