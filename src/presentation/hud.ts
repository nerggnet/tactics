// Map-screen HUD: unit info, terrain info, phase banner.

import { Container, Graphics, type Text } from "pixi.js";
import type { Faction, TerrainDef, UnitState } from "../engine/types";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { label, Panel } from "./ui";

export class UnitInfoWindow extends Panel {
  private readonly title = label("", { bold: true });
  private readonly className = label("", { color: PALETTE.textDim });
  private readonly hp = label("");
  private readonly bar = new Graphics();

  constructor() {
    super(86, 34);
    this.title.position.set(5, 3);
    this.className.position.set(5, 12);
    this.hp.position.set(5, 21);
    this.addChild(this.title, this.className, this.hp, this.bar);
  }

  show(unit: UnitState, className: string): void {
    this.title.text = unit.name;
    this.className.text = className;
    this.hp.text = `HP ${unit.hp}/${unit.stats.hp}`;
    const ratio = unit.stats.hp > 0 ? unit.hp / unit.stats.hp : 0;
    this.bar
      .clear()
      .rect(50, 24, 31, 4)
      .fill(PALETTE.hpBack)
      .rect(50, 24, Math.round(31 * ratio), 4)
      .fill(PALETTE.hpFill);
  }
}

export class TerrainInfoWindow extends Panel {
  private readonly title = label("", { bold: true });
  private readonly def = label("");
  private readonly avo = label("");

  constructor() {
    super(50, 34);
    this.title.position.set(5, 3);
    this.def.position.set(5, 12);
    this.avo.position.set(5, 21);
    this.addChild(this.title, this.def, this.avo);
  }

  show(terrain: TerrainDef): void {
    this.title.text = terrain.name;
    this.def.text = `DEF ${terrain.def}`;
    this.avo.text = `AVO ${terrain.avoid}`;
  }
}

const BANNER_COLORS: Readonly<Record<Faction, number>> = {
  player: PALETTE.player,
  enemy: PALETTE.enemy,
  ally: PALETTE.ally,
};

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
    const name = { player: "Player Phase", enemy: "Enemy Phase", ally: "Other Phase" }[phase];
    this.title.text = name;
    this.subtitle.text = `Turn ${turn}`;
    this.strip
      .clear()
      .rect(0, SCREEN_H / 2 - 18, SCREEN_W, 36)
      .fill({ color: BANNER_COLORS[phase], alpha: 0.85 })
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
