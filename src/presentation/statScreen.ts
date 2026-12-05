// Full-screen unit stat page (R on a unit). Up/Down cycles units of the same faction.

import { RALLY, REGENERATE_PERCENT, skillOf } from "../engine/skills";
import { Container, Graphics, Sprite, type Text } from "pixi.js";
import { art } from "./art";
import { battleStats } from "../engine/combat";
import { getClass } from "../engine/grid";
import { equippedWeapon, getItem, rankFor, stackName } from "../engine/items";
import type { GameData, RankType, Stats, UnitState } from "../engine/types";
import { factionColor } from "./sprites";
import { t, type StringKey } from "./strings";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { fitText, label } from "./ui";

const STAT_ROWS: ReadonlyArray<readonly [keyof Stats, StringKey]> = [
  ["str", "stat.str"],
  ["mag", "stat.mag"],
  ["skl", "stat.skl"],
  ["spd", "stat.spd"],
  ["lck", "stat.lck"],
  ["def", "stat.def"],
  ["res", "stat.res"],
];
const rankName = (type: RankType): string => t(`rank.${type}`);

/** Bars are drawn relative to this value (roughly a tier-1 stat cap). */
const BAR_MAX = 20;

export class StatScreen extends Container {
  private readonly bg = new Graphics();
  private readonly portrait = new Graphics();
  private readonly initials = label("", { size: 14, bold: true });
  private readonly picture = new Sprite();
  private readonly unitName = label("", { size: 11, bold: true });
  private readonly className = label("", { color: PALETTE.textDim });
  private readonly level = label("");
  private readonly hp = label("");
  private readonly bars = new Graphics();
  private readonly statTexts: Text[] = [];
  private readonly extra = label("");
  private readonly ranks = label("", { color: PALETTE.textDim });
  private readonly itemsTitle = label(t("stat.items"), { color: PALETTE.textDim });
  private readonly itemTexts: Text[] = [];
  private readonly combat = label("");
  /** The skill's description, under the weapon ranks. */
  private readonly skillText = label("", { size: 7, color: PALETTE.textDim });
  private readonly hint = label(t("stat.hint"), { size: 7, color: PALETTE.textDim });

  constructor() {
    super();
    this.initials.anchor.set(0.5);
    this.initials.position.set(22, 22);
    this.unitName.position.set(44, 6);
    this.className.position.set(44, 20);
    this.level.position.set(150, 8);
    this.hp.position.set(150, 20);
    this.extra.position.set(8, 120);
    this.ranks.position.set(8, 130);
    this.itemsTitle.position.set(126, 42);
    this.combat.position.set(126, 112);
    this.hint.anchor.set(1, 1);
    this.hint.position.set(SCREEN_W - 4, SCREEN_H - 2);
    this.skillText.position.set(8, 142); // a full-width line between the ranks and the hint
    this.picture.position.set(6, 6);
    this.addChild(this.bg, this.portrait, this.picture, this.initials, this.unitName, this.className, this.level, this.hp, this.bars);

    STAT_ROWS.forEach((_, i) => {
      const t = label("");
      t.position.set(8, 42 + i * 11);
      this.statTexts.push(t);
      this.addChild(t);
    });
    for (let i = 0; i < 5; i++) {
      const t = label("");
      t.position.set(126, 54 + i * 10);
      this.itemTexts.push(t);
      this.addChild(t);
    }
    this.addChild(this.extra, this.ranks, this.itemsTitle, this.combat, this.skillText, this.hint);
    this.visible = false;
  }

  show(data: GameData, unit: UnitState): void {
    const cls = getClass(data, unit.classId);
    const color = factionColor(unit.faction);

    this.bg
      .clear()
      .rect(0, 0, SCREEN_W, SCREEN_H)
      .fill(PALETTE.panelShadow)
      .rect(0, 0, SCREEN_W, 36)
      .fill({ color, alpha: 0.85 })
      .rect(0, 36, SCREEN_W, 1)
      .fill(PALETTE.panelBorder)
      .rect(118, 40, 1, 98)
      .fill({ color: PALETTE.panelBorder, alpha: 0.4 });
    this.portrait.clear().rect(5, 5, 34, 34).fill(PALETTE.panelBorder).rect(6, 6, 32, 32).fill(PALETTE.panelFill);
    this.initials.text = unit.name.slice(0, 2);
    const portrait = art.portrait(unit.id) ?? art.portrait(unit.name);
    this.picture.visible = portrait !== null;
    this.initials.visible = portrait === null;
    if (portrait) {
      this.picture.texture = portrait;
      this.picture.scale.set(Math.min(32 / portrait.width, 32 / portrait.height));
    }

    this.unitName.text = unit.name;
    // Skills are the player's (enemies of the same class don't have them, except skilled ones on
    // Hard); a boss's trait shows in the same place.
    const skill = skillOf(data, unit);
    const trait = unit.trait === "rally" ? RALLY : unit.trait === "regenerate" ? { name: t("stat.regenerate"), text: t("stat.regenerateText", { n: REGENERATE_PERCENT }) } : null;
    const shown = [skill, trait].filter((x) => x !== null && x !== undefined);
    this.className.text = [cls.name, ...shown.map((x) => x!.name)].join(" · ");
    this.skillText.text = shown.map((x) => x!.text).join(" · ");
    fitText(this.skillText, SCREEN_W - 16, 7, 6);
    this.level.text = unit.growths ? `${t("stat.lv")} ${unit.level}  E ${unit.exp}` : `${t("stat.lv")} ${unit.level}`;
    this.hp.text = `${t("stat.hp")} ${unit.hp}/${unit.stats.hp}`;

    const g = this.bars.clear();
    STAT_ROWS.forEach(([key, name], i) => {
      const value = unit.stats[key];
      this.statTexts[i]!.text = `${t(name)} ${String(value).padStart(2)}`;
      const y = 45 + i * 11;
      g.rect(52, y, 56, 4).fill(PALETTE.hpBack);
      g.rect(52, y, Math.round((56 * Math.min(value, BAR_MAX)) / BAR_MAX), 4).fill(PALETTE.hpFill);
    });
    this.extra.text = `${t("stat.con")} ${unit.stats.con}  ${t("stat.mov")} ${cls.mov}`;
    this.ranks.text = cls.weaponTypes
      .map((type) => `${rankName(type)} ${rankFor(unit.weaponRanks[type] ?? 0) ?? "-"}`)
      .join("  ");

    const equipped = equippedWeapon(data, unit);
    for (let i = 0; i < this.itemTexts.length; i++) {
      const stack = unit.inventory[i];
      const row = this.itemTexts[i]!;
      if (!stack) {
        row.text = "";
        continue;
      }
      const marker = equipped?.slot === i ? "E" : " ";
      row.text = `${marker} ${stackName(data, stack).padEnd(11)} ${String(stack.uses).padStart(2)}`;
      row.style.fill = equipped?.slot === i ? PALETTE.text : PALETTE.textDim;
    }

    const b = battleStats(data, unit);
    const n = (v: number | null) => (v === null ? "--" : String(v)).padStart(3);
    this.combat.text = `${t("stat.atk")} ${n(b.atk)}  ${t("stat.hit")} ${n(b.hit)}\n${t("stat.avo")} ${n(b.avoid)}  ${t("stat.crt")} ${n(b.crit)}`;
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}
