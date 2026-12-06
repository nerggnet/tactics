// Generic UI building blocks: text, framed panels, and vertical menus.

import { Container, Graphics, Text } from "pixi.js";
import { FONT, PALETTE } from "./theme";

export type LabelOptions = { size?: number; color?: number; bold?: boolean };

let large = false;
/** Options → Text size: Large makes the reading-heavy screens use bigger text. */
export const setLargeText = (on: boolean): void => {
  large = on;
};
/** Font size for running text (dialogue, messages, tips): 8 normally, `big` with large text. */
export const readingSize = (big = 10): number => (large ? big : 8);

export function label(text: string, opts: LabelOptions = {}): Text {
  return new Text({
    text,
    style: {
      fontFamily: FONT,
      fontSize: opts.size ?? 8,
      fill: opts.color ?? PALETTE.text,
      fontWeight: opts.bold ? "bold" : "normal",
    },
  });
}

/**
 * Shrinks `text`'s font, a point at a time down to `minSize`, until it is at most `maxWidth`
 * wide: for one-line titles that come from content, such as chapter names. Starts again from
 * `size`, so a shorter text set later gets its full size back. If even `minSize` is too wide,
 * the text is cut short with "…", so it never spills out of its window.
 */
export function fitText(text: Text, maxWidth: number, size: number, minSize = 7): void {
  text.style.fontSize = size;
  while (text.width > maxWidth && (text.style.fontSize as number) > minSize) text.style.fontSize = (text.style.fontSize as number) - 1;
  if (text.width <= maxWidth) return;
  const full = text.text;
  let n = full.length;
  while (n > 1 && text.width > maxWidth) text.text = `${full.slice(0, --n).trimEnd()}…`;
}

/** A GBA-style framed window. Add content as children after construction. */
export class Panel extends Container {
  private readonly frame = new Graphics();
  panelWidth = 0;
  panelHeight = 0;
  /** How opaque the window's fill is (1: solid; the title screen lets its picture show through). */
  private fillAlpha = 1;

  constructor(width: number, height: number) {
    super();
    this.addChild(this.frame);
    this.resize(width, height);
  }

  resize(width: number, height: number): void {
    this.panelWidth = width;
    this.panelHeight = height;
    // Shadow and border as edges only, so a see-through fill shows the picture, not them.
    this.frame
      .clear()
      .rect(width, 1, 1, height)
      .rect(1, height, width - 1, 1)
      .fill({ color: PALETTE.panelShadow, alpha: 0.6 })
      .rect(0, 0, width, 1)
      .rect(0, height - 1, width, 1)
      .rect(0, 1, 1, height - 2)
      .rect(width - 1, 1, 1, height - 2)
      .fill(PALETTE.panelBorder)
      .rect(1, 1, width - 2, height - 2)
      .fill({ color: PALETTE.panelFill, alpha: this.fillAlpha });
  }

  /** Lets what is behind the window show through its fill (`alpha` below 1). */
  seeThrough(alpha: number): void {
    this.fillAlpha = alpha;
    this.resize(this.panelWidth, this.panelHeight);
  }
}

const ROW_H = 11;
const PAD = 4;

/** Vertical list of options with a highlighted selection. */
export class Menu extends Panel {
  private readonly highlight = new Graphics();
  private readonly pointer = new Graphics();
  private index = 0;

  constructor(
    readonly options: readonly string[],
    /** Greyed-out entries (still selectable; the caller decides what that means). */
    disabled: readonly boolean[] = [],
  ) {
    super(1, 1);
    if (options.length === 0) throw new Error("Menu needs at least one option");
    this.addChild(this.highlight);
    const texts = options.map((o, i) => {
      const t = label(o, disabled[i] ? { color: PALETTE.textDim } : {});
      t.position.set(PAD + 6, PAD + i * ROW_H + 1);
      return t;
    });
    this.addChild(...texts, this.pointer);
    const width = Math.ceil(Math.max(...texts.map((t) => t.width))) + PAD * 2 + 8;
    this.resize(width, options.length * ROW_H + PAD * 2);
    this.redrawSelection();
  }

  get selected(): string {
    return this.options[this.index]!;
  }

  get selectedIndex(): number {
    return this.index;
  }

  move(delta: number): void {
    const n = this.options.length;
    this.index = (this.index + delta + n) % n;
    this.redrawSelection();
  }

  select(index: number): void {
    this.index = Math.max(0, Math.min(this.options.length - 1, index));
    this.redrawSelection();
  }

  /** The option under a point in screen (stage) coordinates, or -1 outside the menu. */
  indexAt(x: number, y: number): number {
    if (!this.visible || !this.parent) return -1;
    const p = this.toLocal({ x, y });
    if (p.x < 0 || p.x >= this.panelWidth || p.y < PAD || p.y >= PAD + this.options.length * ROW_H) return -1;
    return Math.floor((p.y - PAD) / ROW_H);
  }

  private redrawSelection(): void {
    const y = PAD + this.index * ROW_H;
    this.highlight.clear().rect(2, y, this.panelWidth - 4, ROW_H).fill(PALETTE.highlight);
    this.pointer
      .clear()
      .poly([PAD, y + 3, PAD + 4, y + 5.5, PAD, y + 8])
      .fill(PALETTE.cursor);
  }
}
