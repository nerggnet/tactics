// Preparations before a battle: choose who deploys, and move items between units
// and the convoy. Works on the prepared campaign and hands back the adjusted one.

import { Container, Graphics, type Text } from "pixi.js";
import { armoryFor, chapterTag, takeFromArmory, type CampaignState, type RosterUnit } from "../content/campaign";
import type { GameContent } from "../content/load";
import { BOND_POINTS, nextRank, supportList } from "../content/supports";
import { buyItem, sellItem, sellValue, shopStock } from "../content/shop";
import { forgeable, forgeCost, forgeItem, FORGE_GAIN, FORGE_KINDS, type ForgeKind } from "../content/forge";
import { CONVOY_SIZE } from "../engine/act";
import { forged, getItem, MAX_INVENTORY, partitionItems, stackName } from "../engine/items";
import type { ItemStack, WeaponDef } from "../engine/types";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { t, type StringKey } from "./strings";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { TransferSession } from "./transfer";
import { TransferScreen } from "./transferScreen";
import { fitText, label, Menu } from "./ui";

const ROW_H = 11;
/** The preparations menu's options: what each does, and its name in the strings table. */
type MenuChoice = "units" | "items" | "armory" | "shop" | "supports" | "fight";
const FORGE_NAMES: Readonly<Record<ForgeKind, StringKey>> = { might: "stat.mt", hit: "stat.hit", crit: "stat.crt" };

const MENU_NAMES: Readonly<Record<MenuChoice, StringKey>> = {
  units: "prep.menu.units",
  items: "prep.menu.items",
  armory: "prep.menu.armory",
  shop: "prep.menu.shop",
  supports: "prep.menu.supports",
  fight: "prep.menu.fight",
};
const LIST_TOP = 24;
const VISIBLE = 11;

type View =
  | { kind: "menu" }
  | { kind: "units"; index: number }
  | { kind: "item-unit"; index: number }
  | { kind: "item-partner"; unitId: string; index: number }
  | { kind: "armory-unit"; index: number }
  | { kind: "armory-item"; unitId: string; index: number; message: string }
  | { kind: "supports"; index: number }
  | { kind: "shop"; index: number }
  | { kind: "buy-item"; index: number; message: string }
  | { kind: "buy-to"; itemId: string; index: number }
  | { kind: "sell-from"; index: number }
  | { kind: "forge-from"; index: number }
  | { kind: "forge-item"; unitId: string | null; index: number; message: string }
  /** Which step to forge for item `slot`: Mt, Hit or Crit (A twice: `confirm` is the row chosen once). */
  | { kind: "forge-kind"; unitId: string | null; slot: number; index: number; confirm: number | null; message: string }
  /** `confirm`: the item index waiting for a second A. */
  | { kind: "sell-item"; unitId: string | null; index: number; confirm: number | null; message: string }
  | { kind: "transfer"; unitId: string; partnerId: string | null; session: TransferSession };

export class PrepScene implements Scene {
  readonly root = new Container();
  private readonly bg = new Graphics();
  private readonly title = label("", { bold: true });
  private readonly info = label("", { size: 7, color: PALETTE.textDim });
  private readonly rows: Text[] = [];
  private readonly listBg = new Graphics();
  private readonly transferScreen = new TransferScreen();
  private menu: Menu;
  /** What each option of `menu` does, in order. */
  private menuChoices: MenuChoice[] = [];
  private view: View = { kind: "menu" };
  private campaign: CampaignState;
  private deployment: string[];

  constructor(
    private readonly content: GameContent,
    prepared: CampaignState,
    private readonly slots: number,
    initialDeployment: readonly string[],
    private readonly onFight: (prepared: CampaignState) => void,
    /**
     * A support conversation was chosen: the campaign as prepared so far (with the
     * deployment) and the pair's key. Null where conversations can't be watched.
     */
    private readonly onSupport: ((prepared: CampaignState, key: string) => void) | null = null,
    /** Open on the supports list (coming back from a conversation). */
    startOnSupports = false,
  ) {
    this.campaign = prepared;
    this.deployment = [...initialDeployment];
    if (startOnSupports) this.view = { kind: "supports", index: 0 };
    const chapterId = prepared.chapterId!;
    const skirmish = prepared.skirmish ? content.chapters[prepared.skirmish.at] : undefined;
    this.title.text = prepared.skirmish?.floor !== undefined
      ? t("prep.titleTrials", { floor: prepared.skirmish.floor })
      : skirmish
      ? t("prep.titleSkirmish", { title: skirmish.title })
      : t(prepared.replay ? "prep.titleReplay" : "prep.title", { tag: chapterTag(content, chapterId), title: content.chapters[chapterId]!.title });
    fitText(this.title, SCREEN_W - 12, this.title.style.fontSize as number);
    this.title.position.set(6, 5);
    this.info.anchor.set(0.5, 1);
    this.info.position.set(SCREEN_W / 2, SCREEN_H - 3);
    this.bg.rect(0, 0, SCREEN_W, SCREEN_H).fill(0x0c1430).rect(0, 18, SCREEN_W, 1).fill(PALETTE.panelBorder);
    this.root.addChild(this.bg, this.title, this.listBg);
    for (let i = 0; i < VISIBLE; i++) {
      const t = label("");
      t.position.set(14, LIST_TOP + i * ROW_H + 1);
      this.rows.push(t);
      this.root.addChild(t);
    }
    this.menu = this.makeMenu();
    this.root.addChild(this.menu, this.info, this.transferScreen);
    this.render();
  }

  /** What is on screen, for end-to-end tests (?e2e): the view, the menu and the list rows. */
  debugInfo(): Record<string, unknown> {
    return {
      view: this.view.kind,
      menu: this.menu.options,
      rows: this.rows.map((t) => t.text).filter((t) => t !== ""),
      hint: this.info.text,
      gold: this.campaign.gold ?? 0,
      inventories: Object.fromEntries(this.alive().map((u) => [u.id, u.inventory.map((s) => s.itemId)])),
    };
  }

  private alive(): RosterUnit[] {
    return this.campaign.roster.filter((u) => u.status === "alive");
  }

  private makeMenu(): Menu {
    const supports: MenuChoice[] = this.onSupport ? ["supports"] : [];
    // Frugal (a challenge rule): no shop and no free Armory.
    const buying: MenuChoice[] = this.campaign.rules?.frugal ? [] : ["armory", "shop"];
    this.menuChoices = ["units", "items", ...buying, ...supports, "fight"];
    // The Supports option says when a conversation is ready.
    const ready = this.onSupport !== null && supportList(this.content, this.campaign).some((s) => s.ready);
    const m = new Menu(this.menuChoices.map((c) => t(c === "supports" && ready ? "prep.menu.supportsNew" : MENU_NAMES[c])));
    m.position.set((SCREEN_W - m.panelWidth) / 2, 56);
    return m;
  }

  update(_dt: number, buttons: readonly Button[]): void {
    for (const b of buttons) this.handle(b);
  }

  private handle(b: Button): void {
    const v = this.view;
    switch (v.kind) {
      case "menu":
        if (b === "up" || b === "down") this.menu.move(b === "up" ? -1 : 1);
        else if (b === "start") return this.fight();
        else if (b === "a") {
          const choice = this.menuChoices[this.menu.selectedIndex];
          if (choice === "fight") return this.fight();
          if (choice === "supports") {
            this.view = { kind: "supports", index: 0 };
            break;
          }
          if (choice === "shop") {
            this.view = { kind: "shop", index: 0 };
            break;
          }
          this.view =
            choice === "units" ? { kind: "units", index: 0 } : choice === "armory" ? { kind: "armory-unit", index: 0 } : { kind: "item-unit", index: 0 };
        }
        break;

      case "units": {
        const units = this.alive();
        if (b === "up" || b === "down") v.index = (v.index + (b === "up" ? -1 : 1) + units.length) % units.length;
        else if (b === "a") this.toggle(units[v.index]!);
        else if (b === "b" || b === "start") this.view = { kind: "menu" };
        break;
      }

      case "item-unit": {
        const units = this.alive();
        if (b === "up" || b === "down") v.index = (v.index + (b === "up" ? -1 : 1) + units.length) % units.length;
        else if (b === "a") this.view = { kind: "item-partner", unitId: units[v.index]!.id, index: 0 };
        else if (b === "b") this.view = { kind: "menu" };
        break;
      }

      case "item-partner": {
        const partners = this.partners(v.unitId);
        if (b === "up" || b === "down") v.index = (v.index + (b === "up" ? -1 : 1) + partners.length) % partners.length;
        else if (b === "a") this.openTransfer(v.unitId, partners[v.index]!.id);
        else if (b === "b") this.view = { kind: "item-unit", index: Math.max(0, this.alive().findIndex((u) => u.id === v.unitId)) };
        break;
      }

      case "armory-unit": {
        const units = this.alive();
        if (b === "up" || b === "down") v.index = (v.index + (b === "up" ? -1 : 1) + units.length) % units.length;
        else if (b === "a") this.view = { kind: "armory-item", unitId: units[v.index]!.id, index: 0, message: "" };
        else if (b === "b") this.view = { kind: "menu" };
        break;
      }

      case "armory-item": {
        const items = armoryFor(this.content, this.unitById(v.unitId));
        if (b === "up" || b === "down") v.index = (v.index + (b === "up" ? -1 : 1) + items.length) % items.length;
        else if (b === "a" && items[v.index]) {
          const r = takeFromArmory(this.content, this.campaign, v.unitId, items[v.index]!);
          if (typeof r === "string") v.message = r;
          else {
            this.campaign = r;
            v.message = t("prep.took", { item: getItem(this.content.data, items[v.index]!).name });
          }
        } else if (b === "b") this.view = { kind: "armory-unit", index: Math.max(0, this.alive().findIndex((u) => u.id === v.unitId)) };
        break;
      }

      case "supports": {
        const list = supportList(this.content, this.campaign);
        if ((b === "up" || b === "down") && list.length > 0) v.index = (v.index + (b === "up" ? -1 : 1) + list.length) % list.length;
        else if (b === "a" && list[v.index]?.ready) return this.onSupport?.(this.withDeployment(), list[v.index]!.support.key);
        else if (b === "b") this.view = { kind: "menu" };
        break;
      }

      case "shop":
        if (b === "up" || b === "down") v.index = (v.index + (b === "up" ? -1 : 1) + 3) % 3;
        else if (b === "a")
          this.view = v.index === 0 ? { kind: "buy-item", index: 0, message: "" } : v.index === 1 ? { kind: "sell-from", index: 0 } : { kind: "forge-from", index: 0 };
        else if (b === "b") this.view = { kind: "menu" };
        break;

      case "forge-from": {
        const owners = this.owners();
        if (b === "up" || b === "down") v.index = (v.index + (b === "up" ? -1 : 1) + owners.length) % owners.length;
        else if (b === "a") this.view = { kind: "forge-item", unitId: owners[v.index]!.id, index: 0, message: "" };
        else if (b === "b") this.view = { kind: "shop", index: 2 };
        break;
      }

      case "forge-item": {
        const items = this.itemsOf(v.unitId);
        if ((b === "up" || b === "down") && items.length > 0) {
          v.index = (v.index + (b === "up" ? -1 : 1) + items.length) % items.length;
          v.message = "";
        } else if (b === "a" && items[v.index]) {
          const stack = items[v.index]!;
          if (!forgeable(this.content, stack)) v.message = t("prep.forgeOnlyWeapons");
          else if (forgeCost(this.content, stack) === null) v.message = t("prep.forgeMax");
          else this.view = { kind: "forge-kind", unitId: v.unitId, slot: v.index, index: 0, confirm: null, message: "" };
        } else if (b === "b") this.view = { kind: "forge-from", index: Math.max(0, this.owners().findIndex((o) => o.id === v.unitId)) };
        break;
      }

      case "forge-kind": {
        const back = (message = ""): View => ({ kind: "forge-item", unitId: v.unitId, index: v.slot, message });
        if (b === "up" || b === "down") {
          v.index = (v.index + (b === "up" ? -1 : 1) + FORGE_KINDS.length) % FORGE_KINDS.length;
          v.confirm = null;
          v.message = "";
        } else if (b === "a") {
          const stack = this.itemsOf(v.unitId)[v.slot]!;
          const cost = forgeCost(this.content, stack) ?? 0;
          if (cost > (this.campaign.gold ?? 0)) v.message = t("prep.notEnoughGold");
          else if (v.confirm !== v.index) {
            v.confirm = v.index;
            v.message = t("prep.forgeFor", { cost });
          } else {
            const r = forgeItem(this.content, this.campaign, v.unitId, v.slot, FORGE_KINDS[v.index]!);
            if (typeof r === "string") v.message = r;
            else {
              this.campaign = r;
              const forged = this.itemsOf(v.unitId)[v.slot]!;
              if (forgeCost(this.content, forged) === null) this.view = back(t("prep.forged", { item: stackName(this.content.data, forged) }));
              else v.message = t("prep.forged", { item: stackName(this.content.data, forged) });
            }
            v.confirm = null;
          }
        } else if (b === "b") this.view = back();
        break;
      }

      case "buy-item": {
        const stock = shopStock(this.content, this.campaign);
        if ((b === "up" || b === "down") && stock.length > 0) {
          v.index = (v.index + (b === "up" ? -1 : 1) + stock.length) % stock.length;
          v.message = "";
        } else if (b === "a" && stock[v.index]) {
          const price = getItem(this.content.data, stock[v.index]!).price ?? 0;
          if (price > (this.campaign.gold ?? 0)) v.message = t("prep.notEnoughGold");
          else this.view = { kind: "buy-to", itemId: stock[v.index]!, index: 0 };
        } else if (b === "b") this.view = { kind: "shop", index: 0 };
        break;
      }

      case "buy-to": {
        const owners = this.owners();
        const back = (message: string): View => ({ kind: "buy-item", index: Math.max(0, shopStock(this.content, this.campaign).indexOf(v.itemId)), message });
        if (b === "up" || b === "down") v.index = (v.index + (b === "up" ? -1 : 1) + owners.length) % owners.length;
        else if (b === "a") {
          const r = buyItem(this.content, this.campaign, v.itemId, owners[v.index]!.id);
          if (typeof r === "string") this.view = back(r);
          else {
            this.campaign = r;
            const name = getItem(this.content.data, v.itemId).name;
            this.view = back(owners[v.index]!.id ? t("prep.got", { name: owners[v.index]!.name, item: name }) : t("prep.sentToConvoy", { item: name }));
          }
        } else if (b === "b") this.view = back("");
        break;
      }

      case "sell-from": {
        const owners = this.owners();
        if (b === "up" || b === "down") v.index = (v.index + (b === "up" ? -1 : 1) + owners.length) % owners.length;
        else if (b === "a") this.view = { kind: "sell-item", unitId: owners[v.index]!.id, index: 0, confirm: null, message: "" };
        else if (b === "b") this.view = { kind: "shop", index: 1 };
        break;
      }

      case "sell-item": {
        const items = this.itemsOf(v.unitId);
        if ((b === "up" || b === "down") && items.length > 0) {
          v.index = (v.index + (b === "up" ? -1 : 1) + items.length) % items.length;
          v.confirm = null;
          v.message = "";
        } else if (b === "a" && items[v.index]) {
          const value = sellValue(this.content, items[v.index]!);
          if (value === null) v.message = t("prep.wontBuy");
          else if (v.confirm !== v.index) {
            v.confirm = v.index;
            v.message = t("prep.sellFor", { value });
          } else {
            const r = sellItem(this.content, this.campaign, v.unitId, v.index);
            if (typeof r === "string") v.message = r;
            else {
              this.campaign = r;
              v.message = t("prep.sold", { item: stackName(this.content.data, items[v.index]!), value });
              v.index = Math.max(0, Math.min(v.index, this.itemsOf(v.unitId).length - 1));
            }
            v.confirm = null;
          }
        } else if (b === "b") this.view = { kind: "sell-from", index: Math.max(0, this.owners().findIndex((o) => o.id === v.unitId)) };
        break;
      }

      case "transfer":
        this.afterTransfer(v, v.session.handle(b));
        break;
    }
    this.render();
  }

  private afterTransfer(v: Extract<View, { kind: "transfer" }>, result: ReturnType<TransferSession["handle"]>): void {
    if (result === "commit") this.applyTransfer(v);
    if (result !== "continue") this.view = { kind: "item-partner", unitId: v.unitId, index: 0 };
  }

  /**
   * Taps: a menu option or list row is chosen right away (a deployment row toggles);
   * tapping outside a list goes back. In the item exchange, tapping an item sends or takes
   * it (or picks it up and places it when trading); tapping outside the lists is done.
   */
  tap(x: number, y: number): void {
    const v = this.view;
    if (v.kind === "menu") {
      const i = this.menu.indexAt(x, y);
      if (i < 0) return;
      this.menu.select(i);
      return this.handle("a");
    }
    if (v.kind === "transfer") {
      const hit = this.transferScreen.rowAt(x, y);
      if (!hit) return this.handle("b");
      this.afterTransfer(v, v.session.tapRow(hit.side, hit.row));
      return this.render();
    }
    const count =
      v.kind === "item-partner"
        ? this.partners(v.unitId).length
        : v.kind === "armory-item"
          ? armoryFor(this.content, this.unitById(v.unitId)).length
          : v.kind === "supports"
            ? supportList(this.content, this.campaign).length
            : v.kind === "shop"
              ? 3
              : v.kind === "forge-kind"
                ? FORGE_KINDS.length
              : v.kind === "buy-item"
                ? shopStock(this.content, this.campaign).length
                : v.kind === "buy-to" || v.kind === "sell-from" || v.kind === "forge-from"
                  ? this.owners().length
                  : v.kind === "sell-item" || v.kind === "forge-item"
                    ? this.itemsOf(v.unitId).length
                    : this.alive().length;
    const r = Math.floor((y - LIST_TOP) / ROW_H);
    const row = Math.max(0, v.index - VISIBLE + 1) + r;
    if (y < LIST_TOP || r >= VISIBLE || row >= count) return this.handle("b");
    v.index = row;
    this.handle("a");
  }

  /** Convoy first, then every living unit (who a purchase goes to, or whose items to sell). */
  private owners(): Array<{ id: string | null; name: string }> {
    return [{ id: null, name: t("prep.convoy") }, ...this.alive().map((u) => ({ id: u.id, name: u.name }))];
  }

  private itemsOf(unitId: string | null): readonly ItemStack[] {
    return unitId === null ? this.campaign.convoy : this.unitById(unitId).inventory;
  }

  /** Convoy first, then the other living units. */
  private partners(unitId: string): Array<{ id: string | null; name: string }> {
    return [{ id: null, name: t("prep.convoy") }, ...this.alive().filter((u) => u.id !== unitId).map((u) => ({ id: u.id, name: u.name }))];
  }

  private toggle(u: RosterUnit): void {
    if (u.isLord) return; // lords always fight
    if (this.deployment.includes(u.id)) this.deployment = this.deployment.filter((id) => id !== u.id);
    else if (this.deployment.length < this.slots) this.deployment = [...this.deployment, u.id];
  }

  private unitById(id: string): RosterUnit {
    return this.campaign.roster.find((u) => u.id === id)!;
  }

  private openTransfer(unitId: string, partnerId: string | null): void {
    const unit = this.unitById(unitId);
    const right = partnerId ? this.unitById(partnerId).inventory : this.campaign.convoy;
    const session = new TransferSession(unit.inventory, right, {
      mode: partnerId ? "swap" : "move",
      capacity: [MAX_INVENTORY, partnerId ? MAX_INVENTORY : CONVOY_SIZE],
    });
    this.view = { kind: "transfer", unitId, partnerId, session };
  }

  private applyTransfer(v: Extract<View, { kind: "transfer" }>): void {
    const unit = this.unitById(v.unitId);
    const right = v.partnerId ? this.unitById(v.partnerId).inventory : this.campaign.convoy;
    const split = partitionItems(unit.inventory, right, v.session.keep, MAX_INVENTORY, v.partnerId ? MAX_INVENTORY : CONVOY_SIZE);
    if ("error" in split) return;
    const roster = this.campaign.roster.map((u) =>
      u.id === v.unitId ? { ...u, inventory: split.a } : u.id === v.partnerId ? { ...u, inventory: split.b } : u,
    );
    this.campaign = { ...this.campaign, roster, ...(v.partnerId ? {} : { convoy: split.b }) };
  }

  private fight(): void {
    this.onFight(this.withDeployment());
  }

  /** The campaign as prepared, with the deployment: lords first, then the chosen units in roster order. */
  private withDeployment(): CampaignState {
    const alive = this.alive();
    const order = [...alive.filter((u) => u.isLord), ...alive.filter((u) => !u.isLord)].filter((u) => this.deployment.includes(u.id));
    return { ...this.campaign, deployment: order.map((u) => u.id) };
  }

  private gold = (): string => t("prep.gold", { n: this.campaign.gold ?? 0 });

  private itemLabel = (s: ItemStack) => `${stackName(this.content.data, s).padEnd(11)} ${String(s.uses).padStart(2)}`;

  private render(): void {
    const v = this.view;
    this.menu.visible = v.kind === "menu";
    if (v.kind === "transfer") {
      const titles = [this.unitById(v.unitId).name, v.partnerId ? this.unitById(v.partnerId).name : t("prep.convoy")] as const;
      this.transferScreen.show(v.session, titles, this.itemLabel, v.session.options.capacity, t(v.partnerId ? "prep.transferSwapHint" : "prep.transferMoveHint"));
      return;
    }
    this.transferScreen.hide();

    let lines: string[] = [];
    let index = -1;
    let hint = "";
    if (v.kind === "menu") {
      hint = t("prep.menuHint", { deployed: this.deployment.length, slots: this.slots, gold: this.gold() });
    } else if (v.kind === "units") {
      lines = this.alive().map((u) => {
        const mark = this.deployment.includes(u.id) ? "✓" : " ";
        const cls = this.content.data.classes[u.classId]!.name;
        return `${mark} ${u.name.padEnd(7)} ${cls.padEnd(11)} ${t("stat.lv")}${String(u.level).padStart(2)}${u.isLord ? t("prep.lord") : ""}`;
      });
      index = v.index;
      // The highlighted unit's records, once it has fought a chapter.
      const r = this.alive()[v.index]?.records;
      const records = r ? t(r.chapters === 1 ? "prep.recordsOne" : "prep.recordsMany", { n: r.chapters, kills: r.kills }) : null;
      const deploy = t("prep.deploy", { deployed: this.deployment.length, slots: this.slots });
      hint = `${deploy}  ·  ${records ? t("prep.unitRecords", { name: this.alive()[v.index]!.name, records }) : t("prep.toggleHint")}`;
    } else if (v.kind === "item-unit") {
      lines = this.alive().map((u) => `${u.name.padEnd(7)} ${u.inventory.map((s) => stackName(this.content.data, s)).join(", ")}`);
      index = v.index;
      hint = t("prep.whoseItems");
    } else if (v.kind === "armory-unit") {
      lines = this.alive().map((u) => `${u.name.padEnd(7)} ${u.inventory.length}/${MAX_INVENTORY}  ${u.inventory.map((s) => stackName(this.content.data, s)).join(", ")}`);
      index = v.index;
      hint = t("prep.armoryWho");
    } else if (v.kind === "armory-item") {
      const unit = this.unitById(v.unitId);
      lines = armoryFor(this.content, unit).map((id) => {
        const item = getItem(this.content.data, id);
        return `${item.name.padEnd(12)} ${t("prep.uses", { n: String(item.uses).padStart(2) })}`;
      });
      index = v.index;
      hint = `${unit.name} ${unit.inventory.length}/${MAX_INVENTORY}${v.message ? `  ·  ${v.message}` : ""}  ·  ${t("prep.armoryHint")}`;
    } else if (v.kind === "shop") {
      lines = [t("prep.buy"), t("prep.sell"), t("prep.forge")];
      index = v.index;
      hint = `${this.gold()}  ·  ${t("prep.back")}`;
    } else if (v.kind === "buy-item") {
      const stock = shopStock(this.content, this.campaign);
      lines = stock.map((id) => {
        const item = getItem(this.content.data, id);
        return `${item.name.padEnd(13)} ${String(item.uses).padStart(2)} ${t(item.uses === 1 ? "prep.use" : "prep.usesShort")} ${String(item.price ?? 0).padStart(6)}`;
      });
      index = stock.length > 0 ? v.index : -1;
      hint = stock.length === 0 ? t("prep.nothingForSale") : `${this.gold()}  ·  ${v.message || t("prep.buyHint")}`;
    } else if (v.kind === "buy-to") {
      lines = this.owners().map((o) => (o.id ? `${o.name.padEnd(8)} ${this.unitById(o.id).inventory.length}/${MAX_INVENTORY}` : t("prep.convoyCount", { n: this.campaign.convoy.length, size: CONVOY_SIZE })));
      index = v.index;
      hint = t("prep.whoGets", { item: getItem(this.content.data, v.itemId).name });
    } else if (v.kind === "sell-from") {
      lines = this.owners().map((o) => (o.id ? `${o.name.padEnd(8)} ${t("prep.items", { n: this.unitById(o.id).inventory.length })}` : t("prep.convoyItems", { n: this.campaign.convoy.length })));
      index = v.index;
      hint = t("prep.sellWhose", { gold: this.gold() });
    } else if (v.kind === "sell-item") {
      const items = this.itemsOf(v.unitId);
      lines = items.map((s) => {
        const value = sellValue(this.content, s);
        return `${this.itemLabel(s)}  ${value === null ? "     -" : String(value).padStart(6)}`;
      });
      index = items.length > 0 ? v.index : -1;
      hint = items.length === 0 ? t("prep.nothingToSell") : `${this.gold()}  ·  ${v.message || t("prep.sellHint")}`;
    } else if (v.kind === "forge-from") {
      lines = this.owners().map((o) => {
        const weapons = this.itemsOf(o.id).filter((s) => forgeable(this.content, s)).length;
        return o.id ? `${o.name.padEnd(8)} ${t("prep.weapons", { n: weapons })}` : `${t("prep.convoy").padEnd(8)} ${t("prep.weapons", { n: weapons })}`;
      });
      index = v.index;
      hint = t("prep.forgeWhose", { gold: this.gold() });
    } else if (v.kind === "forge-item") {
      const items = this.itemsOf(v.unitId);
      lines = items.map((s) => {
        const cost = forgeable(this.content, s) ? forgeCost(this.content, s) : undefined;
        return `${stackName(this.content.data, s).padEnd(14)} ${cost === undefined ? "     -" : cost === null ? t("prep.forgeDone") : String(cost).padStart(6)}`;
      });
      index = items.length > 0 ? v.index : -1;
      hint = items.length === 0 ? t("prep.nothingToForge") : `${this.gold()}  ·  ${v.message || t("prep.forgeHint")}`;
    } else if (v.kind === "forge-kind") {
      const stack = this.itemsOf(v.unitId)[v.slot]!;
      const weapon = forged(getItem(this.content.data, stack.itemId) as WeaponDef, stack);
      const now: Record<ForgeKind, number> = { might: weapon.might, hit: weapon.hit, crit: weapon.crit };
      lines = FORGE_KINDS.map((k) => `${t(FORGE_NAMES[k]).padEnd(4)} +${FORGE_GAIN[k]}   ${String(now[k]).padStart(3)} → ${String(now[k] + FORGE_GAIN[k]).padStart(3)}`);
      index = v.index;
      hint = `${weapon.name}  ·  ${t("prep.gold", { n: this.campaign.gold ?? 0 })}  ·  ${v.message || t("prep.forgeCost", { cost: forgeCost(this.content, stack) ?? 0 })}`;
    } else if (v.kind === "supports") {
      const list = supportList(this.content, this.campaign);
      const name = (id: string) => this.unitById(id).name;
      lines = list.map((s) => {
        const next = nextRank(s.rank);
        const state = s.ready ? t("prep.readyFor", { rank: s.ready }) : s.blocked ? t("prep.aTaken") : next ? `${s.points}/${BOND_POINTS[next]}` : "";
        return `${`${name(s.support.units[0])} & ${name(s.support.units[1])}`.padEnd(16)} ${(s.rank ?? "-").padEnd(2)} ${state}`;
      });
      index = list.length > 0 ? v.index : -1;
      hint =
        list.length === 0
          ? t("prep.noPairs")
          : list[v.index]?.ready
            ? t("prep.watchHint")
            : list[v.index]?.blocked
              ? t("prep.blockedHint")
              : t("prep.growHint");
    } else if (v.kind === "item-partner") {
      lines = this.partners(v.unitId).map((p) => (p.id ? t("prep.tradeWith", { name: p.name }) : t("prep.convoyWith", { n: this.campaign.convoy.length })));
      index = v.index;
      hint = t("prep.exchange", { name: this.unitById(v.unitId).name });
    }

    const scroll = Math.max(0, index - VISIBLE + 1);
    this.listBg.clear();
    this.rows.forEach((t, i) => {
      const line = lines[scroll + i];
      t.text = line === undefined ? "" : line.slice(0, 40);
      if (scroll + i === index) {
        const y = LIST_TOP + i * ROW_H;
        this.listBg.rect(4, y, SCREEN_W - 8, ROW_H).fill(PALETTE.highlight).poly([6, y + 3, 10, y + 5.5, 6, y + 8]).fill(PALETTE.cursor);
      }
    });
    this.info.text = hint;
  }
}
