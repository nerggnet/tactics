// Experience bar, level-up window and heal preview.

import { Container, Graphics, type Text } from "pixi.js";
import { STAT_KEYS } from "../engine/progression";
import type { Stats, UnitState } from "../engine/types";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { label, Panel } from "./ui";

/** "Name  EXP [████    ] 45" strip shown after combat or staff use. */
export class ExpPanel extends Panel {
  private readonly unitName = label("", { bold: true });
  private readonly value = label("");
  private readonly bar = new Graphics();

  constructor() {
    super(150, 22);
    this.unitName.position.set(6, 6);
    this.value.anchor.set(1, 0);
    this.value.position.set(144, 6);
    this.addChild(this.unitName, this.bar, this.value);
    this.position.set((SCREEN_W - 150) / 2, SCREEN_H - 30);
    this.visible = false;
  }

  show(name: string, exp: number): void {
    this.unitName.text = name;
    this.setExp(exp);
    this.visible = true;
  }

  setExp(exp: number): void {
    const shown = Math.max(0, Math.min(100, Math.floor(exp)));
    this.value.text = String(shown % 100 === 0 && exp >= 100 ? 100 : shown);
    this.bar
      .clear()
      .rect(54, 9, 70, 5)
      .fill(PALETTE.hpBack)
      .rect(54, 9, Math.round((70 * Math.min(100, exp)) / 100), 5)
      .fill(PALETTE.crit);
  }

  hide(): void {
    this.visible = false;
  }
}

const STAT_NAMES: Readonly<Record<keyof Stats, string>> = {
  hp: "HP",
  str: "Str",
  mag: "Mag",
  skl: "Skl",
  spd: "Spd",
  lck: "Lck",
  def: "Def",
  res: "Res",
  con: "Con",
};

/** Level-up summary: every stat with its new value, gains highlighted. */
export class LevelUpWindow extends Panel {
  private readonly header = label("", { bold: true, color: PALETTE.crit });
  private readonly cells: Text[] = [];

  constructor() {
    super(150, 74);
    this.header.position.set(8, 5);
    this.addChild(this.header);
    STAT_KEYS.forEach((_, i) => {
      const t = label("");
      t.position.set(8 + (i % 2) * 72, 20 + Math.floor(i / 2) * 10);
      this.cells.push(t);
      this.addChild(t);
    });
    this.position.set((SCREEN_W - 150) / 2, (SCREEN_H - 74) / 2);
    this.visible = false;
  }

  show(unit: UnitState, level: number, stats: Stats, gains: Stats, header?: string): void {
    this.header.text = header ?? `Level Up!  ${unit.name}  Lv ${level}`;
    STAT_KEYS.forEach((k, i) => {
      const cell = this.cells[i]!;
      const gained = gains[k] > 0;
      cell.text = `${STAT_NAMES[k].padEnd(3)} ${String(stats[k]).padStart(2)}${gained ? ` +${gains[k]}` : ""}`;
      cell.style.fill = gained ? PALETTE.advantage : PALETTE.textDim;
    });
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}

/** Staff target preview: "Bryn  HP 8 → 18". */
export class HealPreview extends Container {
  private readonly panel = new Panel(110, 30);
  private readonly title = label("", { bold: true });
  private readonly body = label("");

  constructor() {
    super();
    this.title.position.set(6, 4);
    this.body.position.set(6, 16);
    this.panel.addChild(this.title, this.body);
    this.addChild(this.panel);
    this.visible = false;
  }

  get panelWidth(): number {
    return this.panel.panelWidth;
  }

  /** Status staff preview, e.g. "Sleep  Hit 65%". */
  showStatus(staffName: string, target: UnitState, detail: string): void {
    this.title.text = `${staffName} → ${target.name}`;
    this.body.text = detail;
    this.visible = true;
  }

  show(staffName: string, target: UnitState, amount: number): void {
    this.title.text = `${staffName} → ${target.name}`;
    this.body.text = `HP ${target.hp} → ${target.hp + amount} / ${target.stats.hp}`;
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}

/** A short centred message ("Got Elixir", "Rook joined!"). */
export class Toast extends Panel {
  private readonly text = label("", { bold: true });

  constructor() {
    super(10, 20);
    this.text.position.set(8, 5);
    this.addChild(this.text);
    this.visible = false;
  }

  show(message: string): void {
    this.text.text = message;
    const w = Math.ceil(this.text.width) + 16;
    this.resize(w, 20);
    this.position.set(Math.round((SCREEN_W - w) / 2), Math.round(SCREEN_H / 2 - 30));
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}
