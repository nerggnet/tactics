// A unit's Item, Trade and Supply menus: item actions (use, equip, discard) and the
// transfer screen for trading with a neighbour or with the convoy. Part of the battle
// scene, which provides the host (state, mode changes, performing actions).

import type { Action } from "../../engine/actions";
import { shopAt } from "../../engine/field";
import { getClass, getUnit } from "../../engine/grid";
import { canWield, equippedWeapon, getItem, isConsumable, MAX_INVENTORY, stackName } from "../../engine/items";
import { computeMoveRange } from "../../engine/movement";
import { canPromote, promotionOptions } from "../../engine/promotion";
import { classSkill } from "../../engine/skills";
import { CONVOY_SIZE } from "../../engine/reducer";
import { unitThreat } from "../../engine/threat";
import type { GameData, GameState, ItemStack, RankType, UnitState } from "../../engine/types";
import type { Button } from "../input";
import { TransferSession } from "../transfer";
import type { TransferScreen } from "../transferScreen";
import { t, type StringKey } from "../strings";
import { Menu } from "../ui";
import type { ItemActionId, Mode, PendingMove } from "./modes";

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
  /** Shows a short description over the map (the promotion choice), until the next input. */
  showInfo(text: string, tag: string): void;
};

const ITEM_ACTION_NAMES: Readonly<Record<ItemActionId, StringKey>> = { use: "item.use", equip: "item.equip", discard: "item.discard" };

const weaponName = (type: RankType): string => t(`weapon.${type}`);

/** "Paladin: Sword, Lance, Mov 8. Charge: +3 damage ..." for the promotion choice. */
export function classDescription(data: GameData, classId: string): string {
  const cls = getClass(data, classId);
  const skill = classSkill(data, classId);
  const weapons = cls.weaponTypes.map(weaponName).join(", ");
  return `${t("item.class", { class: cls.name, weapons, mov: cls.mov })}${skill ? t("item.skill", { name: skill.name, text: skill.text }) : ""}`;
}

/** An inventory line: name and uses, with "E" marking the equipped weapon. */
export const itemLabel = (data: GameData, stack: ItemStack, equipped = false): string =>
  `${equipped ? "E" : " "} ${stackName(data, stack).padEnd(11)} ${String(stack.uses).padStart(2)}`;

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
    const options: ItemActionId[] = [];
    const enabled: boolean[] = [];
    if (isConsumable(item)) {
      options.push("use");
      enabled.push(
        item.heal !== undefined
          ? move.unit.hp < move.unit.stats.hp
          : item.boost !== undefined
            ? move.unit.stats[item.boost.stat] < getClass(this.host.data, move.unit.classId).caps[item.boost.stat]
            : item.promotes === true && canPromote(this.host.data, move.unit),
      );
    } else if (item.kind !== "staff") {
      options.push("equip");
      enabled.push(canWield(this.host.data, move.unit, stack) && equippedWeapon(this.host.data, move.unit)?.slot !== slot);
    }
    options.push("discard");
    enabled.push(true);
    const menu = new Menu(
      options.map((o) => t(ITEM_ACTION_NAMES[o])),
      enabled.map((e) => !e),
    );
    this.host.enterMode({ kind: "item-action", move, slot, menu, actions: options, enabled });
  }

  chooseItemAction(mode: Extract<Mode, { kind: "item-action" }>): void {
    const { move, slot } = mode;
    const refresh = () => {
      move.unit = getUnit(this.host.state(), move.unit.id)!;
      this.openItemMenu(move);
    };
    switch (mode.actions[mode.menu.selectedIndex]) {
      case "use": {
        const item = getItem(this.host.data, move.unit.inventory[slot]!.itemId);
        const options = promotionOptions(this.host.data, move.unit);
        if (isConsumable(item) && item.promotes && options.length > 1) return this.openPromoteMenu(move, slot, options);
        this.host.perform({ type: "use-item", unitId: move.unit.id, path: move.path, slot }, move.unit.id, () => this.host.afterPlayerAction());
        return;
      }
      case "equip":
        this.host.perform({ type: "equip", unitId: move.unit.id, slot }, null, refresh);
        return;
      case "discard":
        this.host.perform({ type: "discard", unitId: move.unit.id, slot }, null, refresh);
        return;
    }
  }

  /** A Mentor Crest with two classes to choose from: the menu, with the highlighted class described. */
  openPromoteMenu(move: PendingMove, slot: number, options: readonly string[]): void {
    const menu = new Menu(options.map((id) => getClass(this.host.data, id).name));
    this.host.enterMode({ kind: "promote-menu", move, slot, menu, options });
    this.describePromotion(menu, options);
  }

  describePromotion(menu: Menu, options: readonly string[]): void {
    this.host.showInfo(classDescription(this.host.data, options[menu.selectedIndex]!), t("battle.promoteTo"));
  }

  handlePromoteMenu(mode: Extract<Mode, { kind: "promote-menu" }>, button: Button): void {
    const { move, slot, menu, options } = mode;
    if (button === "up" || button === "down") {
      menu.move(button === "up" ? -1 : 1);
      this.describePromotion(menu, options);
    } else if (button === "a") {
      const promoteTo = options[menu.selectedIndex]!;
      this.host.perform({ type: "use-item", unitId: move.unit.id, path: move.path, slot, promoteTo }, move.unit.id, () => this.host.afterPlayerAction());
    } else if (button === "b") this.openItemActions(move, slot);
    else this.describePromotion(menu, options);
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
    const titles = [mode.move.unit.name, partner ? partner.name : t("battle.convoy")] as const;
    const hint = t(partner ? "battle.tradeHint" : "battle.supplyHint");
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
      this.commitMove(move);
      this.host.openActionMenu(move);
    });
  }

  /** After a trade, supply or purchase the move is committed: the unit can still act, but not move again. */
  private commitMove(move: PendingMove): void {
    const unit = getUnit(this.host.state(), move.unit.id)!;
    move.unit = unit;
    move.path = [unit.pos];
    move.range = computeMoveRange(this.host.data, this.host.state(), unit, 0);
    move.threat = unitThreat(this.host.data, this.host.state(), unit, move.range);
    move.locked = true;
  }

  /** The shop under the unit: its stock with prices (greyed when the purse is short), and the purse. */
  openShop(move: PendingMove, index = 0): void {
    const state = this.host.state();
    const shop = shopAt(state, move.path[move.path.length - 1]!);
    if (!shop) return this.host.openActionMenu(move);
    const gold = state.gold ?? 0;
    const prices = shop.items.map((id) => getItem(this.host.data, id).price ?? 0);
    const labels = [...shop.items.map((id, i) => `${getItem(this.host.data, id).name.padEnd(11)} ${String(prices[i]).padStart(5)}`), `${t("battle.gold")} ${String(gold).padStart(12)}`];
    const affordable = [...prices.map((p) => p <= gold), false];
    const menu = new Menu(labels, affordable.map((a) => !a));
    menu.select(Math.min(index, shop.items.length - 1));
    this.host.enterMode({ kind: "shop-menu", move, menu, items: shop.items, affordable });
  }

  handleShop(mode: Extract<Mode, { kind: "shop-menu" }>, button: Button): void {
    const { move, menu } = mode;
    if (button === "up" || button === "down") menu.move(button === "up" ? -1 : 1);
    else if (button === "b") this.host.openActionMenu(move);
    else if (button === "a") {
      const i = menu.selectedIndex;
      if (!mode.affordable[i]) return;
      const action: Action = { type: "buy", unitId: move.unit.id, path: move.path, itemId: mode.items[i]! };
      this.host.perform(action, move.unit.id, () => {
        this.commitMove(move);
        this.openShop(move, i);
      });
    }
  }
}
