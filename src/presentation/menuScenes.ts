// Title screen, save-slot picker and a simple message screen.

import { Container, Graphics, type Text } from "pixi.js";
import { chapterTag, type CampaignMode, type CampaignRules } from "../content/campaign";
import type { GameContent } from "../content/load";
import type { SlotId } from "../platform/saveFormat";
import type { SlotSummary } from "../platform/saves";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { fitText, label, Menu, Panel, readingSize } from "./ui";

function backdrop(): Graphics {
  const g = new Graphics().rect(0, 0, SCREEN_W, SCREEN_H).fill(0x0c1430);
  for (let y = 0; y < SCREEN_H; y += 16) g.rect(0, y, SCREEN_W, 1).fill({ color: 0x1c2c6c, alpha: 0.5 });
  for (let x = 0; x < SCREEN_W; x += 16) g.rect(x, 0, 1, SCREEN_H).fill({ color: 0x1c2c6c, alpha: 0.5 });
  return g;
}

export type TitleChoice = "update" | "resume" | "continue" | "new" | "help" | "backup" | "extras" | "options";

export class TitleScene implements Scene {
  readonly root = new Container();
  private readonly menu: Menu;
  private readonly choices: TitleChoice[];

  constructor(
    opts: { canResume: boolean; canContinue: boolean; notice?: string; update?: string },
    private readonly onChoice: (c: TitleChoice) => void,
  ) {
    this.choices = [
      ...(opts.update ? (["update"] as const) : []),
      ...(opts.canResume ? (["resume"] as const) : []),
      ...(opts.canContinue ? (["continue"] as const) : []),
      "new",
      "help",
      "backup",
      "extras",
      "options",
    ];
    const names: Record<TitleChoice, string> = {
      update: opts.update ?? "",
      resume: "Resume Chapter",
      continue: "Continue",
      new: "New Game",
      help: "How to Play",
      backup: "Backup & Restore",
      extras: "Extras",
      options: "Options",
    };
    this.menu = new Menu(this.choices.map((c) => names[c]));

    const title = label("VELDEN", { size: 28, bold: true, color: PALETTE.crit });
    title.anchor.set(0.5);
    // With every option shown (an update too) the menu needs the room: move the title up.
    const crowded = this.choices.length > 6;
    title.position.set(SCREEN_W / 2, crowded ? 24 : 38);
    const subtitle = label("The Serpent's Throne", { size: 9, color: PALETTE.textDim });
    subtitle.anchor.set(0.5);
    subtitle.position.set(SCREEN_W / 2, crowded ? 44 : 60);
    this.menu.position.set((SCREEN_W - this.menu.panelWidth) / 2, crowded ? 56 : 82);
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
          ? `Chapter ${chapterTag(this.content, camp.chapterId)}: ${this.content.chapters[camp.chapterId]?.title ?? "?"}`
          : camp.lost
            ? `Lost in chapter ${chapterTag(this.content, camp.lost)}`
            : "Campaign complete";
        if (camp.mode) b.text += camp.mode === "casual" ? "  · Casual" : "  · Hard";
        if (camp.plus) b.text += `  · NG+${camp.plus > 1 ? camp.plus : ""}`;
        if (camp.rules?.ironman) b.text += "  · Ironman";
        if (camp.rules?.frugal) b.text += "  · Frugal";
        if (camp.cheated) b.text += "  · cheats used";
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

/** Where a message's text must end, above the "Press A" hint. */
const BODY_BOTTOM = SCREEN_H - 16;

/** A title and a few lines of text; A continues. */
export class MessageScene implements Scene {
  readonly root = new Container();

  private readonly bodyLabel: Text;

  constructor(
    readonly title: string,
    body: string,
    private readonly onDone: () => void,
    private readonly waitForA = true,
  ) {
    const t = label(title, { size: 16, bold: true, color: PALETTE.crit });
    fitText(t, SCREEN_W - 16, 16); // e.g. "The Serpent's Throne: complete"
    t.anchor.set(0.5);
    t.position.set(SCREEN_W / 2, 50);
    const b = (this.bodyLabel = label(body, { color: PALETTE.text, size: readingSize() }));
    b.style.wordWrap = true;
    b.style.wordWrapWidth = SCREEN_W - 32;
    b.style.align = "center";
    b.anchor.set(0.5, 0);
    b.position.set(SCREEN_W / 2, 72);
    // Long text (a chapter summary or an ending, with large text) gets smaller rather than
    // running into the hint.
    for (let size = readingSize(); b.height > BODY_BOTTOM - 72 && size > 6; size--) b.style.fontSize = size - 1;
    const hint = label(waitForA ? "Press A" : "", { size: 7, color: PALETTE.textDim });
    hint.anchor.set(0.5, 1);
    hint.position.set(SCREEN_W / 2, SCREEN_H - 6);
    this.root.addChild(backdrop(), t, b, hint);
  }

  get body(): string {
    return this.bodyLabel.text;
  }

  /** Changes the text (progress messages). */
  setBody(text: string): void {
    this.bodyLabel.text = text;
  }

  update(_dt: number, buttons: readonly Button[]): void {
    if (this.waitForA && (buttons.includes("a") || buttons.includes("start"))) this.onDone();
  }
}

/** What the backup screen needs from the game. */
export type BackupActions = {
  /** Where saves live and how safe they are, in a sentence. */
  status(): Promise<string>;
  /** Exports every save; resolves with a message saying where the file went. */
  exportSaves(): Promise<string>;
  /** Lets the player pick a backup; resolves with a description to confirm, or null if cancelled. Throws on a bad file. */
  pickBackup(): Promise<string | null>;
  /** Restores the picked backup. */
  restore(): Promise<string>;
};

/** Backup & Restore: export all saves to a file, or replace them with one. */
export class BackupScene implements Scene {
  readonly root = new Container();
  private readonly menu = new Menu(["Export saves", "Import saves", "Back"]);
  private readonly confirmMenu = new Menu(["Replace my saves", "Cancel"]);
  private readonly info = label("", { size: 7, color: PALETTE.text });
  private readonly message = label("", { size: 7, color: PALETTE.crit });
  private busy = false;
  private confirming: string | null = null;

  constructor(
    private readonly actions: BackupActions,
    private readonly onBack: () => void,
  ) {
    const title = label("Backup & Restore", { bold: true });
    title.position.set(8, 6);
    this.menu.position.set(8, 24);
    this.confirmMenu.position.set(8, 24);
    this.confirmMenu.visible = false;
    for (const t of [this.info, this.message]) {
      t.style.wordWrap = true;
      t.style.wordWrapWidth = SCREEN_W - 16;
    }
    this.info.position.set(8, 70);
    this.message.position.set(8, 118);
    this.root.addChild(backdrop(), title, this.menu, this.confirmMenu, this.info, this.message);
    this.info.text = "Checking storage…";
    void actions.status().then((s) => (this.info.text = s));
  }

  private run(step: () => Promise<string | null>): void {
    this.busy = true;
    this.message.text = "Working…";
    step()
      .then((msg) => {
        if (msg !== null) this.message.text = msg;
      })
      .catch((e: unknown) => (this.message.text = e instanceof Error ? e.message : String(e)))
      .finally(() => {
        this.busy = false;
        void this.actions.status().then((s) => (this.info.text = s));
      });
  }

  private choose(): void {
    const choice = this.menu.selected;
    if (choice === "Back") return this.onBack();
    if (choice === "Export saves") return this.run(() => this.actions.exportSaves());
    this.run(async () => {
      const summary = await this.actions.pickBackup();
      if (summary === null) return "No file chosen";
      this.confirm(summary);
      return `${summary} Replace your saves with it?`;
    });
  }

  private confirm(summary: string | null): void {
    this.confirming = summary;
    this.confirmMenu.select(1); // default: Cancel
    this.confirmMenu.visible = summary !== null;
    this.menu.visible = summary === null;
  }

  private answer(replace: boolean): void {
    this.confirm(null);
    if (replace) this.run(() => this.actions.restore());
    else this.message.text = "Import cancelled";
  }

  update(_dt: number, buttons: readonly Button[]): void {
    if (this.busy) return;
    for (const b of buttons) {
      if (this.confirming !== null) {
        if (b === "up" || b === "down") this.confirmMenu.move(b === "up" ? -1 : 1);
        else if (b === "a") return this.answer(this.confirmMenu.selectedIndex === 0);
        else if (b === "b") return this.answer(false);
        continue;
      }
      if (b === "up" || b === "down") this.menu.move(b === "up" ? -1 : 1);
      else if (b === "a") return this.choose();
      else if (b === "b") return this.onBack();
    }
  }

  tap(x: number, y: number): void {
    if (this.busy) return;
    if (this.confirming !== null) {
      const i = this.confirmMenu.indexAt(x, y);
      if (i >= 0) this.answer(i === 0);
      return;
    }
    const i = this.menu.indexAt(x, y);
    if (i < 0) return;
    this.menu.select(i);
    this.choose();
  }
}

/** How to Play: a few pages of rules and controls, turned with ←/→ (or A), B to leave. */
export const HELP_PAGES: ReadonlyArray<{ title: string; text: string }> = [
  {
    title: "The goal",
    text:
      "Lead Aren's army through 13 chapters, by one of two roads. Each chapter is a battle with an objective: rout every enemy, " +
      "defeat a boss, seize a throne, survive or defend for some turns, reach a spot, escape, or escort someone (Start → Objective). " +
      "If Aren falls the battle is lost; anyone else who falls is gone for good " +
        "(in Casual mode they return after the chapter).",
  },
  {
    title: "Controls",
    text:
      "A (X, or tap): select, confirm; skip a battle scene\n" +
      "B (Z, Esc): cancel; hold to fast-forward\n" +
      "Arrows: move the cursor (or tap a tile)\n" +
      "L (A key): next ready unit\n" +
      "R (S key): unit info\n" +
      "Start (Enter): map menu\n" +
      "Select (Backspace): enemy danger zone\n" +
      "Gamepads and the on-screen pad work too.",
  },
  {
    title: "Your turn",
    text:
      "Select a unit, pick where it moves (blue), then an action: Attack, Staff, Item, Trade, Talk, Rescue, " +
      "Visit, Seize, Escape or Wait. Red tiles (orange and striped with colour-blind colours) show what it could attack. When everyone has acted the enemy moves; " +
      "end your turn early from the Start menu.",
  },
  {
    title: "Combat",
    text:
      "The forecast shows damage, hit and crit chances for both sides. Swords beat axes, axes beat lances, " +
      "lances beat swords (+1 damage, +15 hit); magic has its own triangle. Much faster units strike twice (×2). " +
      "Bows are effective against fliers, hammers against armour. Forests and forts add defence and avoid.",
  },
  {
    title: "Between battles",
    text:
      "In the preparations pick who fights, trade items, use the convoy, take free weapons from the " +
      "Armory, and shop with the gold you win. Units gain EXP; at level 10 a Mentor Crest promotes a unit, mostly into one of two classes. " +
      "Between chapters the world map shows the road. After chapter 6 it forks: choose one. Optional side chapters show in green, and skirmishes give extra EXP and gold.",
  },
  {
    title: "Friends",
    text:
      "Pairs who fight side by side grow closer: watch their talks under Supports in the preparations, and they hit and dodge " +
      "better near each other. Extras on the title screen replays the talks you have seen, plays the music and shows everyone you have met. " +
      "After the ending, Continue replays chapters for better ranks or starts New Game+. Back up your saves from the title screen.",
  },
  {
    title: "Tips",
    text:
      "Select (Backspace) shows every tile the enemies can reach; A on an enemy shows its range. Enemies face left " +
      "and have a dashed line under them (allies a dotted one). Keep healers and fliers behind the front line. " +
      "Options → Text size makes the text larger.",
  },
];

/** Credits: who made the game, with what, and the licenses. A or B goes back. */
export class CreditsScene implements Scene {
  readonly root = new Container();

  constructor(private readonly onBack: () => void) {
    const title = label("VELDEN", { size: 20, bold: true, color: PALETTE.crit });
    title.anchor.set(0.5, 0);
    title.position.set(SCREEN_W / 2, 8);
    const subtitle = label(`The Serpent's Throne  ·  v${__APP_VERSION__}`, { size: 8, color: PALETTE.textDim });
    subtitle.anchor.set(0.5, 0);
    subtitle.position.set(SCREEN_W / 2, 32);
    const size = 8;
    const text = label(CREDITS, { color: PALETTE.text, size });
    text.style.wordWrap = true;
    text.style.wordWrapWidth = SCREEN_W - 20;
    text.style.lineHeight = size + 3;
    text.position.set(10, 50);
    const footer = label("B back", { size: 7, color: PALETTE.textDim });
    footer.anchor.set(0.5, 1);
    footer.position.set(SCREEN_W / 2, SCREEN_H - 3);
    this.root.addChild(backdrop(), title, subtitle, text, footer);
  }

  update(_dt: number, buttons: readonly Button[]): void {
    if (buttons.some((b) => b === "a" || b === "b" || b === "start")) this.onBack();
  }

  tap(): void {
    this.onBack();
  }
}

const CREDITS =
  "Made by Niclas Tenggren.\n\n" +
  "Built with PixiJS, Vite and Tauri.\n" +
  "Font: DejaVu Sans Mono, © Bitstream, Inc.\nand the DejaVu authors (Vera license).\n\n" +
  "Free and open source (MIT License):\n" +
  "github.com/nerggnet/tactics";

export class HelpScene implements Scene {
  readonly root = new Container();
  private readonly title = label("", { bold: true });
  private readonly text = label("", { color: PALETTE.text, size: readingSize(9) });
  private readonly footer = label("", { size: 7, color: PALETTE.textDim });
  private page = 0;

  constructor(private readonly onBack: () => void) {
    this.title.position.set(8, 6);
    this.text.style.wordWrap = true;
    this.text.style.wordWrapWidth = SCREEN_W - 20;
    this.text.style.lineHeight = readingSize(9) + 3;
    this.text.position.set(10, readingSize(9) > 8 ? 22 : 26);
    this.footer.anchor.set(0.5, 1);
    this.footer.position.set(SCREEN_W / 2, SCREEN_H - 3);
    this.root.addChild(backdrop(), this.title, this.text, this.footer);
    this.render();
  }

  private render(): void {
    const p = HELP_PAGES[this.page]!;
    this.title.text = `How to Play · ${p.title}`;
    this.text.text = p.text;
    this.footer.text = `${this.page + 1}/${HELP_PAGES.length}   ←→ page   B back`;
  }

  private turn(delta: number): void {
    const next = this.page + delta;
    if (next >= HELP_PAGES.length) return this.onBack();
    this.page = Math.max(0, next);
    this.render();
  }

  update(_dt: number, buttons: readonly Button[]): void {
    for (const b of buttons) {
      if (b === "right" || b === "down" || b === "a") this.turn(1);
      else if (b === "left" || b === "up") this.turn(-1);
      else if (b === "b") return this.onBack();
    }
  }

  /** Tapping the right half turns forward, the left half back. */
  tap(x: number): void {
    this.turn(x >= SCREEN_W / 2 ? 1 : -1);
  }
}

/**
 * New Game: Classic (permadeath), Casual (fallen units return after the chapter) or Hard, and
 * the challenge rules below them (Ironman, Frugal), toggled with A before choosing a mode.
 */
export class ModeScene implements Scene {
  readonly root = new Container();
  private menu: Menu;
  private readonly about = label("", { color: PALETTE.text, size: readingSize(9) });
  private readonly rules: { ironman: boolean; frugal: boolean } = { ironman: false, frugal: false };
  private static readonly ABOUT = [
    "Fallen units are lost for good — the way the genre was meant to be played. Every decision counts.",
    "Fallen units leave the battle but return after the chapter, with their items and the stats they had before it. " +
      "If Aren falls, the battle is still lost. Start → Rewind goes back a few turns.",
    "Classic, against tougher enemies: they are a level or two higher and their commanders are stronger. " +
      "For players who know the genre.",
    "A challenge rule: a chapter lost is the campaign lost, and there is no Rewind. (Skirmishes can still be lost.)",
    "A challenge rule: no shop and no free Armory. The army makes do with what it finds and carries.",
  ];
  private static readonly MODES = ["classic", "casual", "hard"] as const;

  constructor(
    private readonly onChoose: (mode: CampaignMode, rules: CampaignRules) => void,
    private readonly onBack: () => void,
  ) {
    const title = label("New Game: choose a mode", { bold: true });
    title.position.set(8, 6);
    this.menu = this.makeMenu(0);
    this.about.style.wordWrap = true;
    this.about.style.wordWrapWidth = SCREEN_W - 24;
    this.about.position.set(12, 96);
    const hint = label("You can't change these later.   A: choose   B: back", { size: 7, color: PALETTE.textDim });
    hint.anchor.set(0.5, 1);
    hint.position.set(SCREEN_W / 2, SCREEN_H - 3);
    this.root.addChild(backdrop(), title, this.menu, this.about, hint);
    this.render();
  }

  private makeMenu(index: number): Menu {
    const on = (b: boolean) => (b ? "on" : "off");
    const m = new Menu(["Classic", "Casual", "Hard", `Ironman: ${on(this.rules.ironman)}`, `Frugal: ${on(this.rules.frugal)}`]);
    m.position.set(8, 24);
    m.select(index);
    return m;
  }

  private render(): void {
    this.about.text = ModeScene.ABOUT[this.menu.selectedIndex]!;
  }

  private choose(i: number): void {
    if (i < ModeScene.MODES.length) {
      const rules: CampaignRules = { ...(this.rules.ironman ? { ironman: true } : {}), ...(this.rules.frugal ? { frugal: true } : {}) };
      return this.onChoose(ModeScene.MODES[i]!, rules);
    }
    if (i === 3) this.rules.ironman = !this.rules.ironman;
    else this.rules.frugal = !this.rules.frugal;
    const old = this.menu;
    this.menu = this.makeMenu(i);
    this.root.addChildAt(this.menu, this.root.getChildIndex(old));
    old.destroy({ children: true });
    this.render();
  }

  /** The challenge rules as toggled so far (e2e). */
  debugInfo(): Record<string, unknown> {
    return { index: this.menu.selectedIndex, options: [...this.menu.options] };
  }

  update(_dt: number, buttons: readonly Button[]): void {
    for (const b of buttons) {
      if (b === "up" || b === "down") this.menu.move(b === "up" ? -1 : 1);
      else if (b === "a") return this.choose(this.menu.selectedIndex);
      else if (b === "b") return this.onBack();
    }
    this.render();
  }

  tap(x: number, y: number): void {
    const i = this.menu.indexAt(x, y);
    if (i < 0) return;
    this.menu.select(i);
    this.choose(i);
  }
}
