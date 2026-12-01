// Title screen, save-slot picker and a simple message screen.

import { Container, Graphics, type Text } from "pixi.js";
import { chapterNumber } from "../content/campaign";
import type { GameContent } from "../content/load";
import type { SlotId } from "../platform/saveFormat";
import type { SlotSummary } from "../platform/saves";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { label, Menu, Panel } from "./ui";

function backdrop(): Graphics {
  const g = new Graphics().rect(0, 0, SCREEN_W, SCREEN_H).fill(0x0c1430);
  for (let y = 0; y < SCREEN_H; y += 16) g.rect(0, y, SCREEN_W, 1).fill({ color: 0x1c2c6c, alpha: 0.5 });
  for (let x = 0; x < SCREEN_W; x += 16) g.rect(x, 0, 1, SCREEN_H).fill({ color: 0x1c2c6c, alpha: 0.5 });
  return g;
}

export type TitleChoice = "resume" | "continue" | "new" | "options";

export class TitleScene implements Scene {
  readonly root = new Container();
  private readonly menu: Menu;
  private readonly choices: TitleChoice[];

  constructor(
    opts: { canResume: boolean; canContinue: boolean; notice?: string },
    private readonly onChoice: (c: TitleChoice) => void,
  ) {
    this.choices = [
      ...(opts.canResume ? (["resume"] as const) : []),
      ...(opts.canContinue ? (["continue"] as const) : []),
      "new",
      "options",
    ];
    const names: Record<TitleChoice, string> = { resume: "Resume Chapter", continue: "Continue", new: "New Game", options: "Options" };
    this.menu = new Menu(this.choices.map((c) => names[c]));

    const title = label("TACTICS", { size: 28, bold: true, color: PALETTE.crit });
    title.anchor.set(0.5);
    title.position.set(SCREEN_W / 2, 38);
    const subtitle = label("a turn-based tactics game  ·  working title", { size: 7, color: PALETTE.textDim });
    subtitle.anchor.set(0.5);
    subtitle.position.set(SCREEN_W / 2, 60);
    this.menu.position.set((SCREEN_W - this.menu.panelWidth) / 2, 82);
    this.root.addChild(backdrop(), title, subtitle, this.menu);

    if (opts.notice) {
      const notice = label(opts.notice, { size: 7, color: PALETTE.disadvantage });
      notice.style.wordWrap = true;
      notice.style.wordWrapWidth = SCREEN_W - 16;
      notice.style.align = "center";
      notice.anchor.set(0.5, 1);
      notice.position.set(SCREEN_W / 2, SCREEN_H - 4);
      this.root.addChild(notice);
    }
  }

  update(_dt: number, buttons: readonly Button[]): void {
    for (const b of buttons) {
      if (b === "up" || b === "down") this.menu.move(b === "up" ? -1 : 1);
      else if (b === "a" || b === "start") {
        this.onChoice(this.choices[this.menu.selectedIndex]!);
        return;
      }
    }
  }

  /** Tapping an option chooses it. */
  tap(x: number, y: number): void {
    const i = this.menu.indexAt(x, y);
    if (i < 0) return;
    this.menu.select(i);
    this.onChoice(this.choices[i]!);
  }
}

/** Picks a campaign slot: for a new game (any slot, confirming overwrites) or to continue (saved slots). */
export class SlotScene implements Scene {
  readonly root = new Container();
  private readonly panels: Array<{ panel: Panel; lines: Text[]; outline: Graphics }> = [];
  private readonly header: Text;
  private readonly hint = label("", { size: 7, color: PALETTE.textDim });
  private index = 0;
  private confirming = false;

  constructor(
    private readonly content: GameContent,
    private readonly purpose: "new" | "continue",
    private readonly slots: readonly SlotSummary[],
    private readonly onPick: (slot: SlotId) => void,
    private readonly onBack: () => void,
  ) {
    this.header = label(purpose === "new" ? "New Game: choose a slot" : "Continue: choose a slot", { bold: true });
    this.header.position.set(8, 6);
    this.hint.anchor.set(0.5, 1);
    this.hint.position.set(SCREEN_W / 2, SCREEN_H - 3);
    this.root.addChild(backdrop(), this.header, this.hint);

    slots.forEach((_, i) => {
      const panel = new Panel(SCREEN_W - 16, 38);
      panel.position.set(8, 22 + i * 42);
      const lines = [label("", { bold: true }), label(""), label("", { size: 7, color: PALETTE.textDim })];
      lines.forEach((t, j) => {
        t.position.set(8, 3 + j * 11);
        panel.addChild(t);
      });
      const outline = new Graphics().rect(0, 0, SCREEN_W - 16, 38).stroke({ width: 2, color: PALETTE.cursor, alignment: 1 });
      panel.addChild(outline);
      this.panels.push({ panel, lines, outline });
      this.root.addChild(panel);
    });
    if (purpose === "continue") this.index = Math.max(0, slots.findIndex((s) => s.state === "ok"));
    this.render();
  }

  private selectable(i: number): boolean {
    const s = this.slots[i]!;
    return this.purpose === "new" ? true : s.state === "ok";
  }

  private render(): void {
    this.slots.forEach((s, i) => {
      const { panel, lines, outline } = this.panels[i]!;
      const [a, b, c] = lines as [Text, Text, Text];
      a.text = `Slot ${i + 1}`;
      if (s.state === "empty") {
        b.text = "— empty —";
        c.text = "";
      } else if (s.state === "error") {
        b.text = "Unreadable save";
        c.text = s.message.slice(0, 60);
      } else {
        const camp = s.save.campaign;
        const alive = camp.roster.filter((u) => u.status === "alive");
        const lord = alive.find((u) => u.isLord);
        b.text = camp.chapterId
          ? `Chapter ${chapterNumber(this.content, camp.chapterId)}: ${this.content.chapters[camp.chapterId]?.title ?? "?"}`
          : "Campaign complete";
        const army = camp.roster.length === 0 ? "New campaign" : `${lord ? `${lord.name} Lv ${lord.level}  ·  ` : ""}${alive.length} units`;
        c.text = `${army}  ·  ${new Date(s.save.savedAt).toLocaleString()}`;
      }
      panel.alpha = this.selectable(i) ? 1 : 0.5;
      outline.visible = i === this.index;
    });
    const overwriting = this.purpose === "new" && this.slots[this.index]?.state !== "empty";
    this.hint.text = this.confirming ? "Overwrite this slot? A: yes   B: no" : overwriting ? "A: choose (overwrites)   B: back" : "A: choose   B: back";
  }

  /**
   * Tapping a slot chooses it (a second tap confirms overwriting a saved game); tapping
   * elsewhere cancels the confirmation, or goes back.
   */
  tap(x: number, y: number): void {
    const i = this.slots.findIndex((_, k) => x >= 8 && x < SCREEN_W - 8 && y >= 22 + k * 42 && y < 22 + k * 42 + 38);
    if (this.confirming) return this.update(0, [i === this.index ? "a" : "b"]);
    if (i < 0) return this.update(0, ["b"]);
    if (!this.selectable(i)) return;
    this.index = i;
    this.update(0, ["a"]);
  }

  update(_dt: number, buttons: readonly Button[]): void {
    for (const b of buttons) {
      if (this.confirming) {
        if (b === "a") {
          this.onPick(this.slots[this.index]!.slot);
          return;
        }
        if (b === "b") this.confirming = false;
      } else if (b === "up" || b === "down") {
        for (let step = 0; step < this.slots.length; step++) {
          this.index = (this.index + (b === "up" ? -1 : 1) + this.slots.length) % this.slots.length;
          if (this.selectable(this.index)) break;
        }
      } else if (b === "a" && this.selectable(this.index)) {
        if (this.purpose === "new" && this.slots[this.index]!.state !== "empty") this.confirming = true;
        else {
          this.onPick(this.slots[this.index]!.slot);
          return;
        }
      } else if (b === "b") {
        this.onBack();
        return;
      }
      this.render();
    }
  }
}

/** A title and a few lines of text; A continues. */
export class MessageScene implements Scene {
  readonly root = new Container();

  constructor(
    title: string,
    body: string,
    private readonly onDone: () => void,
  ) {
    const t = label(title, { size: 16, bold: true, color: PALETTE.crit });
    t.anchor.set(0.5);
    t.position.set(SCREEN_W / 2, 50);
    const b = label(body, { color: PALETTE.text });
    b.style.wordWrap = true;
    b.style.wordWrapWidth = SCREEN_W - 32;
    b.style.align = "center";
    b.anchor.set(0.5, 0);
    b.position.set(SCREEN_W / 2, 72);
    const hint = label("Press A", { size: 7, color: PALETTE.textDim });
    hint.anchor.set(0.5, 1);
    hint.position.set(SCREEN_W / 2, SCREEN_H - 6);
    this.root.addChild(backdrop(), t, b, hint);
  }

  update(_dt: number, buttons: readonly Button[]): void {
    if (buttons.includes("a") || buttons.includes("start")) this.onDone();
  }
}
