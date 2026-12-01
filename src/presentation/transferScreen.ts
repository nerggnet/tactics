// Full-screen view for Trade and Supply.

import { Container, Graphics, type Text } from "pixi.js";
import type { ItemStack } from "../engine/types";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import type { Side, TransferSession } from "./transfer";
import { label } from "./ui";

const COL_W = SCREEN_W / 2;
const ROW_H = 11;
const TOP = 22;
const VISIBLE_ROWS = 11;

export class TransferScreen extends Container {
  private readonly bg = new Graphics();
  private readonly titles: [Text, Text] = [label("", { bold: true }), label("", { bold: true })];
  private readonly rows: [Text[], Text[]] = [[], []];
  private readonly hint = label("", { size: 7, color: PALETTE.textDim });
  private scroll: [number, number] = [0, 0];

  /** The item row under a screen point: its side and row (taking scrolling into account), or null. */
  rowAt(x: number, y: number): { side: Side; row: number } | null {
    if (!this.visible || y < TOP || y >= TOP + VISIBLE_ROWS * ROW_H || x < 0 || x >= SCREEN_W) return null;
    const side = (x < COL_W ? 0 : 1) as Side;
    return { side, row: this.scroll[side] + Math.floor((y - TOP) / ROW_H) };
  }

  constructor() {
    super();
    this.addChild(this.bg);
    for (const side of [0, 1] as const) {
      this.titles[side].position.set(side * COL_W + 8, 5);
      this.addChild(this.titles[side]);
      for (let r = 0; r < VISIBLE_ROWS; r++) {
        const t = label("");
        t.position.set(side * COL_W + 12, TOP + 2 + r * ROW_H);
        this.rows[side].push(t);
        this.addChild(t);
      }
    }
    this.hint.anchor.set(0.5, 1);
    this.hint.position.set(SCREEN_W / 2, SCREEN_H - 2);
    this.addChild(this.hint);
    this.visible = false;
  }

  show(
    session: TransferSession,
    titles: readonly [string, string],
    itemLabel: (stack: ItemStack) => string,
    capacity: readonly [number, number],
    hint: string,
  ): void {
    const g = this.bg.clear().rect(0, 0, SCREEN_W, SCREEN_H).fill(PALETTE.panelShadow);
    for (const side of [0, 1] as const) {
      const x = side * COL_W;
      g.rect(x + 2, 2, COL_W - 4, 16).fill(PALETTE.panelFill).rect(x + 2, 18, COL_W - 4, 1).fill(PALETTE.panelBorder);
      this.titles[side].text = titles[side];

      const count = session.lists[side].length;
      const cap = Math.min(capacity[side], 99);
      this.titles[side].text = `${titles[side]}  ${count}/${cap}`;

      // Keep the cursor row visible on long lists (the convoy).
      if (session.cursor.side === side) {
        const row = session.cursor.row;
        if (row < this.scroll[side]) this.scroll[side] = row;
        if (row >= this.scroll[side] + VISIBLE_ROWS) this.scroll[side] = row - VISIBLE_ROWS + 1;
      }
      for (let r = 0; r < VISIBLE_ROWS; r++) {
        const row = this.scroll[side] + r;
        const y = TOP + r * ROW_H;
        const isCursor = session.cursor.side === side && session.cursor.row === row;
        const isHeld = session.held?.side === side && session.held.row === row;
        if (isHeld) g.rect(x + 4, y, COL_W - 8, ROW_H).fill({ color: PALETTE.crit, alpha: 0.35 });
        if (isCursor) {
          g.rect(x + 4, y, COL_W - 8, ROW_H).fill({ color: PALETTE.highlight, alpha: 0.9 });
          g.poly([x + 5, y + 3, x + 9, y + 5.5, x + 5, y + 8]).fill(PALETTE.cursor);
        }
        const stack = session.stackAt(side as Side, row);
        this.rows[side][r]!.text = stack ? itemLabel(stack) : row < capacity[side] && r < 5 && capacity[side] <= 5 ? "  -" : "";
        this.rows[side][r]!.style.fill = stack ? PALETTE.text : PALETTE.textDim;
      }
    }
    g.rect(COL_W, 2, 1, SCREEN_H - 14).fill({ color: PALETTE.panelBorder, alpha: 0.4 });
    this.hint.text = hint;
    this.visible = true;
  }

  hide(): void {
    this.visible = false;
    this.scroll = [0, 0];
  }
}
