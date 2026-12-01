// Interaction logic for the Trade and Supply (convoy) screens. No rendering here,
// so it can be unit tested; transferScreen.ts draws it.
//
// Items are tracked as indexes into [...left, ...right] (the engine's `keep`
// format). Trade swaps: pick an item, then a slot on the other side. Supply moves
// an item straight to the other side with one press.

import type { ItemStack } from "../engine/types";
import type { Button } from "./input";

export type Side = 0 | 1;
export type TransferResult = "continue" | "commit" | "cancel";

export type TransferOptions = {
  readonly mode: "swap" | "move";
  readonly capacity: readonly [number, number];
};

export class TransferSession {
  readonly combined: readonly ItemStack[];
  readonly lists: [number[], number[]];
  cursor: { side: Side; row: number } = { side: 0, row: 0 };
  held: { side: Side; row: number } | null = null;
  private readonly initial: string;

  constructor(
    left: readonly ItemStack[],
    right: readonly ItemStack[],
    readonly options: TransferOptions,
  ) {
    this.combined = [...left, ...right];
    this.lists = [left.map((_, i) => i), right.map((_, i) => left.length + i)];
    this.initial = JSON.stringify(this.lists);
    if (this.lists[0].length === 0 && this.lists[1].length > 0) this.cursor = { side: 1, row: 0 };
  }

  /** Indexes (into `combined`) that end up on the left, in order. */
  get keep(): readonly number[] {
    return this.lists[0];
  }

  get changed(): boolean {
    return JSON.stringify(this.lists) !== this.initial;
  }

  stackAt(side: Side, row: number): ItemStack | undefined {
    const idx = this.lists[side][row];
    return idx === undefined ? undefined : this.combined[idx];
  }

  handle(button: Button): TransferResult {
    switch (button) {
      case "up":
      case "down":
        this.moveRow(button === "up" ? -1 : 1);
        return "continue";
      case "left":
      case "right":
        this.cursor = { side: button === "left" ? 0 : 1, row: this.cursor.row };
        this.clampRow();
        return "continue";
      case "a":
        if (this.options.mode === "move") this.moveItem();
        else this.swapStep();
        return "continue";
      case "b":
        if (this.held) {
          this.held = null;
          return "continue";
        }
        return this.changed ? "commit" : "cancel";
      default:
        return "continue";
    }
  }

  /** A tap on a row: the cursor goes there and acts on it (like A); rows past the end are ignored. */
  tapRow(side: Side, row: number): TransferResult {
    if (row < 0 || row >= this.rowCount(side)) return "continue";
    this.cursor = { side, row };
    return this.handle("a");
  }

  /** Rows the cursor may visit on a side: the items, plus one empty slot while holding (trade). */
  private rowCount(side: Side): number {
    const n = this.lists[side].length;
    const canDropHere = this.held !== null && this.held.side !== side && n < this.options.capacity[side];
    return Math.max(1, canDropHere ? n + 1 : n);
  }

  private moveRow(delta: number): void {
    const n = this.rowCount(this.cursor.side);
    this.cursor = { side: this.cursor.side, row: (this.cursor.row + delta + n) % n };
  }

  private clampRow(): void {
    this.cursor.row = Math.min(this.cursor.row, this.rowCount(this.cursor.side) - 1);
  }

  private moveItem(): void {
    const { side, row } = this.cursor;
    const other: Side = side === 0 ? 1 : 0;
    const idx = this.lists[side][row];
    if (idx === undefined || this.lists[other].length >= this.options.capacity[other]) return;
    this.lists[side].splice(row, 1);
    this.lists[other].push(idx);
    this.clampRow();
  }

  private swapStep(): void {
    const { side, row } = this.cursor;
    if (!this.held) {
      if (this.lists[side][row] !== undefined) this.held = { side, row };
      return;
    }
    const from = this.held;
    this.held = null;
    if (from.side === side) return; // picking on the same side just cancels the selection
    const src = this.lists[from.side];
    const dst = this.lists[side];
    const moving = src[from.row]!;
    if (row < dst.length) {
      src[from.row] = dst[row]!;
      dst[row] = moving;
    } else {
      src.splice(from.row, 1);
      dst.push(moving);
    }
    this.clampRow();
  }
}
