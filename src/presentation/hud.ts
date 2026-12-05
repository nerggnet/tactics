// Map-screen HUD: unit info, terrain info, phase banner.

import { Container, Graphics, type Text } from "pixi.js";
import type { CombatantStats, Forecast } from "../engine/combat";
import type { Faction, TerrainDef, UnitState } from "../engine/types";
import { factionColor } from "./sprites";
import { t } from "./strings";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { fitText, label, Panel } from "./ui";

const UNIT_WINDOW_W = 86;

export class UnitInfoWindow extends Panel {
  private readonly title = label("", { bold: true });
  /** A status such as "Asleep", at the right end of the name row. */
  private readonly status = label("", { color: PALETTE.staffRange });
  private readonly className = label("", { color: PALETTE.textDim });
  private readonly hp = label("");
  private readonly bar = new Graphics();

  constructor() {
    super(UNIT_WINDOW_W, 34);
    this.title.position.set(5, 3);
    this.status.anchor.set(1, 0);
    this.className.position.set(5, 12);
    this.hp.position.set(5, 21);
    this.addChild(this.title, this.status, this.className, this.hp, this.bar);
  }

  show(unit: UnitState, className: string): void {
    this.title.text = unit.name;
    this.status.text = unit.sleep ? t("battle.asleep") : "";
    this.className.text = `${className}  ${t("stat.lv")}${unit.level}`;
    // Wider than usual when a long name, status or class needs it.
    const nameRow = this.title.width + (this.status.text ? 6 + this.status.width : 0);
    const width = Math.max(UNIT_WINDOW_W, Math.ceil(Math.max(nameRow, this.className.width)) + 10);
    if (width !== this.panelWidth) this.resize(width, this.panelHeight);
    this.status.position.set(width - 5, 3);
    this.hp.text = `${t("stat.hp")} ${unit.hp}/${unit.stats.hp}`;
    const ratio = unit.stats.hp > 0 ? unit.hp / unit.stats.hp : 0;
    this.bar
      .clear()
      .rect(50, 24, width - 55, 4)
      .fill(PALETTE.hpBack)
      .rect(50, 24, Math.round((width - 55) * ratio), 4)
      .fill(PALETTE.hpFill);
  }
}

export class TerrainInfoWindow extends Panel {
  private readonly title = label("", { bold: true });
  private readonly def = label("");
  private readonly avo = label("");
  /** The turn, and the chapter's par if it has one. */
  private readonly turn = label("", { color: PALETTE.textDim });

  constructor() {
    super(50, 43);
    this.title.position.set(5, 3);
    this.def.position.set(5, 12);
    this.avo.position.set(5, 21);
    this.turn.position.set(5, 31);
    this.addChild(this.title, this.def, this.avo, this.turn);
  }

  show(terrain: TerrainDef, turn: number, par: number | null): void {
    this.title.text = terrain.name;
    this.def.text = t("battle.def", { n: terrain.def });
    this.avo.text = t("battle.avo", { n: terrain.avoid });
    this.turn.text = par ? t("battle.turnShortPar", { turn, par }) : t("battle.turnShort", { turn });
    fitText(this.turn, 50 - 8, 8, 6);
  }
}

/** Full-width strip announcing a new phase. */
export class PhaseBanner extends Container {
  private readonly strip = new Graphics();
  private readonly title: Text = label("", { size: 14, bold: true });
  private readonly subtitle: Text = label("");

  constructor() {
    super();
    this.title.anchor.set(0.5);
    this.subtitle.anchor.set(0.5);
    this.title.position.set(SCREEN_W / 2, SCREEN_H / 2 - 4);
    this.subtitle.position.set(SCREEN_W / 2, SCREEN_H / 2 + 10);
    this.addChild(this.strip, this.title, this.subtitle);
    this.visible = false;
  }

  show(phase: Faction, turn: number): void {
    const name = t(({ player: "battle.playerPhase", enemy: "battle.enemyPhase", ally: "battle.allyPhase" } as const)[phase]);
    this.showText(name, t("battle.turn", { turn }), factionColor(phase));
  }

  /** Any title card, e.g. a chapter name. */
  showText(title: string, subtitle: string, color: number): void {
    this.title.text = title;
    fitText(this.title, SCREEN_W - 16, 14);
    this.subtitle.text = subtitle;
    this.strip
      .clear()
      .rect(0, SCREEN_H / 2 - 18, SCREEN_W, 36)
      .fill({ color, alpha: 0.85 })
      .rect(0, SCREEN_H / 2 - 18, SCREEN_W, 1)
      .fill(PALETTE.panelBorder)
      .rect(0, SCREEN_H / 2 + 17, SCREEN_W, 1)
      .fill(PALETTE.panelBorder);
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}

// ---------------------------------------------------------------------------
// Combat
// ---------------------------------------------------------------------------

const FC_W = 104;
const FC_ROW = 9;

/**
 * Combat forecast: attacker values on the left, target values on the right,
 * stat labels in the middle.
 */
export class ForecastWindow extends Panel {
  private readonly header = new Graphics();
  private readonly leftName = label("", { bold: true });
  private readonly rightName = label("", { bold: true });
  private readonly leftWeapon = label("", { size: 7, color: PALETTE.textDim });
  private readonly rightWeapon = label("", { size: 7, color: PALETTE.textDim });
  private readonly rows: Array<{ left: Text; mid: Text; right: Text }> = [];
  /** Skills in effect on each side (their numbers are already in the rows above). */
  private readonly leftSkills = label("", { size: 7, color: PALETTE.advantage });
  private readonly rightSkills = label("", { size: 7, color: PALETTE.advantage });

  constructor() {
    super(FC_W, 30 + 5 * FC_ROW);
    this.leftSkills.position.set(4, 24 + 4 * FC_ROW);
    this.rightSkills.anchor.set(1, 0);
    this.rightSkills.position.set(FC_W - 4, 24 + 4 * FC_ROW);
    this.addChild(this.leftSkills, this.rightSkills);
    this.leftName.position.set(4, 2);
    this.rightName.anchor.set(1, 0);
    this.rightName.position.set(FC_W - 4, 2);
    this.leftWeapon.position.set(4, 12);
    this.rightWeapon.anchor.set(1, 0);
    this.rightWeapon.position.set(FC_W - 4, 12);
    this.addChild(this.header, this.leftName, this.rightName, this.leftWeapon, this.rightWeapon);

    for (const [i, name] of [t("stat.hp"), t("forecast.mt"), t("forecast.hit"), t("forecast.crt")].entries()) {
      const y = 23 + i * FC_ROW;
      const left = label("");
      const mid = label(name, { color: PALETTE.textDim });
      const right = label("");
      left.anchor.set(1, 0);
      left.position.set(38, y);
      mid.anchor.set(0.5, 0);
      mid.position.set(FC_W / 2, y);
      right.anchor.set(0, 0);
      right.position.set(FC_W - 38, y);
      this.rows.push({ left, mid, right });
      this.addChild(left, mid, right);
    }
  }

  show(f: Forecast, attacker: UnitState, defender: UnitState): void {
    this.header
      .clear()
      .rect(1, 1, FC_W / 2 - 1, 20)
      .fill({ color: factionColor(attacker.faction), alpha: 0.8 })
      .rect(FC_W / 2, 1, FC_W / 2 - 1, 20)
      .fill({ color: factionColor(defender.faction), alpha: 0.8 });
    this.leftName.text = attacker.name;
    this.rightName.text = defender.name;
    this.leftWeapon.text = f.attacker.weapon?.name ?? "";
    this.rightWeapon.text = f.defender.weapon?.name ?? "—";
    this.fillColumn(f.attacker, "left");
    this.fillColumn(f.defender, "right");
    this.leftSkills.text = skillsLine(f.attacker.skills);
    this.rightSkills.text = skillsLine(f.defender.skills);
  }

  private fillColumn(c: CombatantStats, side: "left" | "right"): void {
    const cells = this.rows.map((r) => r[side]);
    const [hp, mt, hit, crt] = cells as [Text, Text, Text, Text];
    hp.text = String(c.hp);
    if (!c.canStrike) {
      mt.text = hit.text = crt.text = "--";
      mt.style.fill = hit.style.fill = PALETTE.text;
      return;
    }
    mt.text = c.strikes > 1 ? `${c.damage} ×${c.strikes}` : String(c.damage);
    mt.style.fill = c.effective || c.triangle > 0 ? PALETTE.advantage : c.triangle < 0 ? PALETTE.disadvantage : PALETTE.text;
    hit.text = String(c.hit);
    hit.style.fill = c.bond > 0 ? PALETTE.bond : PALETTE.text;
    crt.text = String(c.crit);
  }
}

/** "Charge", or "Charge+" when more skills are in effect (the window is narrow). */
const skillsLine = (names: readonly string[]): string => (names.length === 0 ? "" : names.length === 1 ? names[0]! : `${names[0]}+`);

/** HP readout for both combatants while a fight plays out. */
export class CombatPanel extends Container {
  private readonly bg = new Graphics();
  private readonly sides: Array<{ name: Text; hp: Text; bar: Graphics; maxHp: number }> = [];

  constructor() {
    super();
    this.addChild(this.bg);
    for (const i of [0, 1]) {
      const x = i * (SCREEN_W / 2);
      const name = label("", { bold: true });
      const hp = label("", { size: 10, bold: true });
      const bar = new Graphics();
      name.position.set(x + 6, 3);
      hp.anchor.set(1, 0);
      hp.position.set(x + SCREEN_W / 2 - 6, 2);
      bar.position.set(x + 6, 16);
      this.sides.push({ name, hp, bar, maxHp: 1 });
      this.addChild(name, hp, bar);
    }
    this.visible = false;
  }

  show(left: UnitState, right: UnitState, leftHp: number, rightHp: number, atTop: boolean): void {
    const h = 24;
    this.position.set(0, atTop ? 0 : SCREEN_H - h);
    this.bg
      .clear()
      .rect(0, 0, SCREEN_W / 2, h)
      .fill({ color: factionColor(left.faction), alpha: 0.9 })
      .rect(SCREEN_W / 2, 0, SCREEN_W / 2, h)
      .fill({ color: factionColor(right.faction), alpha: 0.9 })
      .rect(0, atTop ? h - 1 : 0, SCREEN_W, 1)
      .fill(PALETTE.panelBorder)
      .rect(SCREEN_W / 2, 0, 1, h)
      .fill(PALETTE.panelBorder);
    [left, right].forEach((u, i) => {
      this.sides[i]!.name.text = u.name;
      this.sides[i]!.maxHp = u.stats.hp;
    });
    this.setHp(0, leftHp);
    this.setHp(1, rightHp);
    this.visible = true;
  }

  setHp(side: 0 | 1, hp: number): void {
    const s = this.sides[side]!;
    s.hp.text = String(hp);
    const w = SCREEN_W / 2 - 12;
    s.bar
      .clear()
      .rect(0, 0, w, 4)
      .fill(PALETTE.hpBack)
      .rect(0, 0, Math.round((w * Math.max(0, hp)) / s.maxHp), 4)
      .fill(PALETTE.hpFill);
  }

  hide(): void {
    this.visible = false;
  }
}

/** Victory / Game Over overlay. */
export class EndScreen extends Container {
  private readonly dim = new Graphics();
  private readonly title = label("", { size: 18, bold: true });
  private readonly hint = label("", { color: PALETTE.textDim });

  constructor() {
    super();
    this.dim.rect(0, 0, SCREEN_W, SCREEN_H).fill({ color: 0x000000, alpha: 0.6 });
    this.title.anchor.set(0.5);
    this.title.position.set(SCREEN_W / 2, SCREEN_H / 2 - 8);
    this.hint.anchor.set(0.5);
    this.hint.position.set(SCREEN_W / 2, SCREEN_H / 2 + 14);
    this.addChild(this.dim, this.title, this.hint);
    this.visible = false;
  }

  show(outcome: "victory" | "defeat", hint: string): void {
    this.hint.text = hint;
    this.title.text = t(outcome === "victory" ? "battle.victory" : "battle.gameOver");
    this.title.style.fill = outcome === "victory" ? PALETTE.crit : PALETTE.disadvantage;
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}

/** Chapter goal, shown from the map menu. */
export class ObjectivePanel extends Panel {
  private readonly title = label("", { bold: true });
  private readonly goal = label("");
  private readonly turn = label("", { color: PALETTE.textDim });

  constructor() {
    super(170, 44);
    this.title.position.set(6, 4);
    this.goal.position.set(6, 17);
    this.turn.position.set(6, 29);
    this.addChild(this.title, this.goal, this.turn);
    this.position.set((SCREEN_W - 170) / 2, (SCREEN_H - 44) / 2);
    this.visible = false;
  }

  /** `par`: the chapter's par in turns (none in a skirmish). */
  show(chapterTitle: string, goal: string, turn: number, note = "", par: number | null = null): void {
    this.title.text = chapterTitle;
    fitText(this.title, 170 - 12, 8);
    this.goal.text = goal;
    fitText(this.goal, 170 - 12, 8, 6);
    const turnText = par ? t("battle.turnPar", { turn, par }) : t("battle.turn", { turn });
    this.turn.text = note ? t("battle.turnNote", { turn: turnText, note }) : turnText;
    fitText(this.turn, 170 - 12, 8, 6);
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}
