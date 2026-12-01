// A unit's Item, Trade and Supply menus: item actions (use, equip, discard) and the
// transfer screen for trading with a neighbour or with the convoy. Part of the battle
// scene, which provides the host (state, mode changes, performing actions).

import type { Action } from "../../engine/actions";
import { getClass, getUnit } from "../../engine/grid";
import { canWield, equippedWeapon, getItem, isConsumable, MAX_INVENTORY } from "../../engine/items";
import { computeMoveRange } from "../../engine/movement";
import { canPromote } from "../../engine/promotion";
import { CONVOY_SIZE } from "../../engine/reducer";
import { unitThreat } from "../../engine/threat";
import type { GameData, GameState, ItemStack, UnitState } from "../../engine/types";
import type { Button } from "../input";
import { TransferSession } from "../transfer";
import type { TransferScreen } from "../transferScreen";
import { Menu } from "../ui";
import type { Mode, PendingMove } from "./modes";

/** What the menus need from the battle scene. */
export type ItemMenuHost = {
  readonly data: GameData;
  state(): GameState;
  readonly transferScreen: TransferScreen;
  enterMode(mode: Mode): void;
  /** Applies an action and plays it back (see BattleScene.perform). */
  perform(action: Action, alreadyMoved: string | null, then: () => void): void;
  openActionMenu(move: PendingMove): void;
  afterPlayerAction(): void;
};

/** An inventory line: name and uses, with "E" marking the equipped weapon. */
export const itemLabel = (data: GameData, stack: ItemStack, equipped = false): string =>
  `${equipped ? "E" : " "} ${getItem(data, stack.itemId).name.padEnd(11)} ${String(stack.uses).padStart(2)}`;

export class ItemMenus {
  constructor(private readonly host: ItemMenuHost) {}

  openItemMenu(move: PendingMove): void {
    if (move.unit.inventory.length === 0) {
      this.host.openActionMenu(move);
      return;
    }
    const equippedSlot = equippedWeapon(this.host.data, move.unit)?.slot;
    const labels = move.unit.inventory.map((stack, i) => itemLabel(this.host.data, stack, i === equippedSlot));
    this.host.enterMode({ kind: "item-menu", move, menu: new Menu(labels) });
  }

  openItemActions(move: PendingMove, slot: number): void {
    const stack = move.unit.inventory[slot]!;
    const item = getItem(this.host.data, stack.itemId);
    const options: string[] = [];
    const enabled: boolean[] = [];
    if (isConsumable(item)) {
      options.push("Use");
      enabled.push(
        item.heal !== undefined
          ? move.unit.hp < move.unit.stats.hp
          : item.boost !== undefined
            ? move.unit.stats[item.boost.stat] < getClass(this.host.data, move.unit.classId).caps[item.boost.stat]
            : item.promotes === true && canPromote(this.host.data, move.unit),
      );
    } else if (item.kind !== "staff") {
      options.push("Equip");
      enabled.push(canWield(this.host.data, move.unit, stack) && equippedWeapon(this.host.data, move.unit)?.slot !== slot);
    }
    options.push("Discard");
    enabled.push(true);
    const menu = new Menu(options, enabled.map((e) => !e));
    this.host.enterMode({ kind: "item-action", move, slot, menu, enabled });
  }

  chooseItemAction(mode: Extract<Mode, { kind: "item-action" }>): void {
    const { move, slot } = mode;
    const refresh = () => {
      move.unit = getUnit(this.host.state(), move.unit.id)!;
      this.openItemMenu(move);
    };
    switch (mode.menu.selected) {
      case "Use":
        this.host.perform({ type: "use-item", unitId: move.unit.id, path: move.path, slot }, move.unit.id, () => this.host.afterPlayerAction());
        return;
      case "Equip":
        this.host.perform({ type: "equip", unitId: move.unit.id, slot }, null, refresh);
        return;
      case "Discard":
        this.host.perform({ type: "discard", unitId: move.unit.id, slot }, null, refresh);
        return;
    }
  }

  openTrade(move: PendingMove, partner: UnitState): void {
    const unit = getUnit(this.host.state(), move.unit.id)!;
    const session = new TransferSession(unit.inventory, partner.inventory, { mode: "swap", capacity: [MAX_INVENTORY, MAX_INVENTORY] });
    this.host.enterMode({ kind: "transfer", move, session, partnerId: partner.id });
  }

  openSupply(move: PendingMove): void {
    const unit = getUnit(this.host.state(), move.unit.id)!;
    const session = new TransferSession(unit.inventory, this.host.state().convoy, { mode: "move", capacity: [MAX_INVENTORY, CONVOY_SIZE] });
    this.host.enterMode({ kind: "transfer", move, session, partnerId: null });
  }

  renderTransfer(mode: Extract<Mode, { kind: "transfer" }>): void {
    const partner = mode.partnerId ? getUnit(this.host.state(), mode.partnerId) : undefined;
    const titles = [mode.move.unit.name, partner ? partner.name : "Convoy"] as const;
    const hint = partner ? "A pick / place   B done" : "A send / take   ←→ switch   B done";
    this.host.transferScreen.show(mode.session, titles, (st) => itemLabel(this.host.data, st).trimStart(), mode.session.options.capacity, hint);
  }

  handleTransfer(mode: Extract<Mode, { kind: "transfer" }>, button: Button, tapped?: { side: 0 | 1; row: number }): void {
    const result = tapped ? mode.session.tapRow(tapped.side, tapped.row) : mode.session.handle(button);
    if (result === "continue") {
      this.renderTransfer(mode);
      return;
    }
    if (result === "cancel") {
      this.host.openActionMenu(mode.move);
      return;
    }
    const { move, session, partnerId } = mode;
    const action: Action = partnerId
      ? { type: "trade", unitId: move.unit.id, path: move.path, targetId: partnerId, keep: session.keep }
      : { type: "supply", unitId: move.unit.id, path: move.path, keep: session.keep };
    this.host.perform(action, move.unit.id, () => {
      // The move is now committed: the unit can still act, but not move again.
      const unit = getUnit(this.host.state(), move.unit.id)!;
      move.unit = unit;
      move.path = [unit.pos];
      move.range = computeMoveRange(this.host.data, this.host.state(), unit, 0);
      move.threat = unitThreat(this.host.data, this.host.state(), unit, move.range);
      move.locked = true;
      this.host.openActionMenu(move);
    });
  }
}
