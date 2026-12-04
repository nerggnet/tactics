// A tip for new players, shown over the map (away from the cursor) until the next input.

import { Container, Graphics } from "pixi.js";
import { t } from "../strings";
import { PALETTE, SCREEN_H, SCREEN_W } from "../theme";
import { label, readingSize } from "../ui";

const WIDTH = SCREEN_W - 40;

export class HintPanel extends Container {
  private readonly bg = new Graphics();
  private readonly text = label("", { size: readingSize(9) > 8 ? 9 : 7, color: PALETTE.text });
  private readonly tag = label(t("battle.tip"), { size: 7, bold: true, color: PALETTE.crit });

  constructor() {
    super();
    this.text.style.wordWrap = true;
    this.text.style.wordWrapWidth = WIDTH - 16;
    this.tag.position.set(6, 4);
    this.text.position.set(8, 14);
    this.addChild(this.bg, this.tag, this.text);
    this.visible = false;
  }

  /** The tip on screen, or null. */
  get current(): string | null {
    return this.visible ? this.text.text : null;
  }

  /** Shows a tip at the top of the screen, or the bottom when `atBottom`, under the label `tag`. */
  show(text: string, atBottom: boolean, tag = t("battle.tip")): void {
    this.text.text = text;
    this.tag.text = tag;
    const h = Math.ceil(this.text.height) + 20;
    this.bg.clear().roundRect(0, 0, WIDTH, h, 3).fill({ color: 0x0c1430, alpha: 0.94 }).stroke({ width: 1, color: PALETTE.crit });
    this.position.set((SCREEN_W - WIDTH) / 2, atBottom ? SCREEN_H - h - 4 : 4);
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
  }
}
