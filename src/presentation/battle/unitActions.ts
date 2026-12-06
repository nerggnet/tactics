// A unit's action menu after it moves (Attack, Staff, Talk, Open, Rescue, … Wait), the
// weapon and staff menus, and choosing targets. Part of the battle scene, which provides
// the host (state, mode changes, performing actions).

import type { Action } from "../../engine/actions";
import { dropTiles, rescueTargets } from "../../engine/carry";
import { keySlots, openableFrom, picksLocks, talksFrom } from "../../engine/field";
import { breakableFrom } from "../../engine/terrainFx";
import { getItem, stackName } from "../../engine/items";
import { getUnit, samePos, terrainAt } from "../../engine/grid";
import { SIEGE_SLOT } from "../../engine/siege";
import type { GameData, GameState, Pos } from "../../engine/types";
import type { Cursor } from "../cursor";
import { t } from "../strings";
import { Menu } from "../ui";
import type { ItemMenus } from "./itemMenus";
import { itemLabel } from "./itemMenus";
import type { MapView } from "./mapView";
import { destination, type Mode, type PendingMove, type TargetOption } from "./modes";
import { ACTION_NAMES, actionMenu, attackOptions, staffOptions, tradePartners, type ActionId } from "./options";

/** What the unit's menus need from the battle scene. */
export type UnitActionHost = {
  readonly data: GameData;
  state(): GameState;
  readonly map: MapView;
  readonly cursor: Cursor;
  readonly items: ItemMenus;
  enterMode(mode: Mode): void;
  /** Applies an action and plays it back (see BattleScene.perform). */
  perform(action: Action, alreadyMoved: string | null, then: () => void): void;
  afterPlayerAction(): void;
};

export class UnitActions {
  /** The enemy last chosen as a target: target selection starts on it while it's in reach. */
  private lastTargetId: string | null = null;

  constructor(private readonly host: UnitActionHost) {}

  /** Remembers the enemy just attacked, for the next target selection. */
  attacked(targetId: string): void {
    this.lastTargetId = targetId;
  }

  private get state(): GameState {
    return this.host.state();
  }

  openActionMenu(move: PendingMove): void {
    const dest = destination(move);
    this.host.map.placeSprite(move.unit.id, dest);
    const actions = actionMenu(this.host.data, this.state, this.host.map.seen, move.unit, dest);
    this.host.enterMode({ kind: "action-menu", move, menu: new Menu(actions.map((a) => t(ACTION_NAMES[a]))), actions });
  }

  openWeaponMenu(move: PendingMove): void {
    const options = attackOptions(this.host.data, this.state, this.host.map.seen, move.unit, destination(move));
    const labels = options.map(({ slot }) => {
      if (slot === SIEGE_SLOT) return t("battle.ballista");
      const stack = move.unit.inventory[slot]!;
      return `${stackName(this.host.data, stack).padEnd(11)} ${String(stack.uses).padStart(2)}`;
    });
    this.host.enterMode({ kind: "weapon-menu", move, menu: new Menu(labels), options });
  }

  openStaffMenu(move: PendingMove): void {
    const options = staffOptions(this.host.data, this.state, this.host.map.seen, move.unit, destination(move));
    const labels = options.map(({ slot }) => itemLabel(this.host.data, move.unit.inventory[slot]!).trimStart());
    this.host.enterMode({ kind: "staff-menu", move, menu: new Menu(labels), options });
  }

  selectTarget(move: PendingMove, option: TargetOption, viaWeaponMenu: boolean): void {
    const index = Math.max(0, option.targets.findIndex((u) => u.id === this.lastTargetId));
    this.host.cursor.setTile(option.targets[index]!.pos);
    this.host.enterMode({ kind: "target-select", move, option, index, viaWeaponMenu });
  }

  selectStaffTarget(move: PendingMove, option: TargetOption, viaStaffMenu: boolean): void {
    this.host.cursor.setTile(option.targets[0]!.pos);
    this.host.enterMode({ kind: "staff-select", move, option, index: 0, viaStaffMenu });
  }

  /** Carries out the action menu's `choice`, or opens the menu or target choice it leads to. */
  choose(move: PendingMove, choice: ActionId): void {
    const { data, items } = this.host;
    const state = this.state;
    const dest = destination(move);
    const { unit, path } = move;
    const act = (action: Action) => this.host.perform(action, unit.id, () => this.host.afterPlayerAction());
    switch (choice) {
      case "Attack": {
        const options = attackOptions(data, state, this.host.map.seen, unit, dest);
        if (options.length === 1) this.selectTarget(move, options[0]!, false);
        else this.openWeaponMenu(move);
        return;
      }
      case "Staff": {
        const options = staffOptions(data, state, this.host.map.seen, unit, dest);
        if (options.length === 1) this.selectStaffTarget(move, options[0]!, false);
        else this.openStaffMenu(move);
        return;
      }
      case "Item":
        return items.openItemMenu(move);
      case "Talk": {
        const targets = talksFrom(state, unit, dest).map((t) => getUnit(state, t.toId)!);
        return this.pickTile(move, targets.map((t) => t.pos), (p) => {
          act({ type: "talk", unitId: unit.id, path, targetId: targets.find((t) => samePos(t.pos, p))!.id });
        });
      }
      case "Visit":
        return act({ type: "visit", unitId: unit.id, path });
      case "Shop":
        return items.openShop(move);
      case "Open":
        return this.pickTile(move, openableFrom(data, state, unit, dest), (p) => {
          const lock = terrainAt(data, state.map, p).lock!;
          // Thieves pick the lock; others use their first matching key.
          const keySlot = picksLocks(data, unit) ? null : keySlots(data, unit, lock)[0]!;
          act({ type: "open", unitId: unit.id, path, keySlot, at: p });
        });
      case "Break":
        return this.pickTile(move, breakableFrom(data, state, unit, dest), (at) => act({ type: "break", unitId: unit.id, path, at }));
      case "Rescue": {
        const targets = rescueTargets(data, state, unit, dest);
        return this.pickTile(move, targets.map((t) => t.pos), (p) => {
          act({ type: "rescue", unitId: unit.id, path, targetId: targets.find((t) => samePos(t.pos, p))!.id });
        });
      }
      case "Drop":
        return this.pickTile(move, dropTiles(data, state, unit, dest), (at) => act({ type: "drop", unitId: unit.id, path, at }));
      case "Trade": {
        const partners = tradePartners(state, unit, dest);
        if (partners.length === 1) return items.openTrade(move, partners[0]!);
        this.host.cursor.setTile(partners[0]!.pos);
        return this.host.enterMode({ kind: "trade-select", move, partners, index: 0 });
      }
      case "Supply":
        return items.openSupply(move);
      case "Seize":
        return act({ type: "seize", unitId: unit.id, path });
      case "Escape":
        return act({ type: "escape", unitId: unit.id, path });
      case "Wait":
        return act({ type: "wait", unitId: unit.id, path });
    }
  }

  /** Runs `onPick` right away for a single choice, otherwise lets the player pick a tile. */
  private pickTile(move: PendingMove, tiles: readonly Pos[], onPick: (p: Pos) => void): void {
    if (tiles.length === 1) {
      onPick(tiles[0]!);
      return;
    }
    this.host.cursor.setTile(tiles[0]!);
    this.host.enterMode({ kind: "pick", move, tiles, index: 0, onPick });
  }
}
