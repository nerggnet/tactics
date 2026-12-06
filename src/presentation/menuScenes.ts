// Title screen, save-slot picker and a simple message screen.

import { Container, Graphics, type Text } from "pixi.js";
import { LOGO_IN_MS, TitleBackdrop, TitleLogo } from "./titleArt";
import { chapterTag, type CampaignMode, type CampaignRules } from "../content/campaign";
import type { GameContent } from "../content/load";
import type { SlotId } from "../platform/saveFormat";
import type { SlotSummary } from "../platform/saves";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { t, type StringKey } from "./strings";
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
  /** The painted scene and the gold logo (5.1), when the art is there. */
  private readonly backdrop = new TitleBackdrop();
  private readonly logo = TitleLogo.create();
  private time = 0;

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
      resume: t("title.resume"),
      continue: t("title.continue"),
      new: t("title.newGame"),
      help: t("title.help"),
      backup: t("title.backup"),
      extras: t("title.extras"),
      options: t("title.options"),
    };
    this.menu = new Menu(this.choices.map((c) => names[c]));

    if (this.logo) {
      // The painted title: the logo over the sky, the menu low between the watcher on the
      // cliff and the serpent on the tower, coming in after the logo.
      this.logo.position.set(0, 4);
      const top = 4 + this.logo.logoHeight + 4;
      const height = this.menu.height;
      this.menu.position.set(Math.max(4, Math.round(98 - this.menu.panelWidth / 2)), Math.max(top, SCREEN_H - 6 - height));
      this.menu.alpha = 0;
      this.menu.seeThrough(0.78);
      this.root.addChild(this.backdrop, this.logo, this.menu);
    } else {
      const title = label(t("title.logo"), { size: 28, bold: true, color: PALETTE.crit });
      title.anchor.set(0.5);
      // With every option shown (an update too) the menu needs the room: move the title up.
      const crowded = this.choices.length > 6;
      title.position.set(SCREEN_W / 2, crowded ? 24 : 38);
      const subtitle = label(t("title.subtitle"), { size: 9, color: PALETTE.textDim });
      subtitle.anchor.set(0.5);
      subtitle.position.set(SCREEN_W / 2, crowded ? 44 : 60);
      this.menu.position.set((SCREEN_W - this.menu.panelWidth) / 2, crowded ? 56 : 82);
      this.root.addChild(this.backdrop, title, subtitle, this.menu);
    }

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

  update(dt: number, buttons: readonly Button[]): void {
    this.time += dt;
    this.backdrop.update(dt);
    this.logo?.update(dt);
    // The menu fades in once the logo is nearly there; any button brings everything at once.
    if (buttons.length > 0 && this.logo) {
      this.logo.finish();
      this.time = Math.max(this.time, LOGO_IN_MS * 2);
    }
    if (this.logo) this.menu.alpha = Math.min(1, Math.max(0, (this.time - LOGO_IN_MS * 0.6) / 400));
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
    this.logo?.finish();
    this.time = Math.max(this.time, LOGO_IN_MS * 2);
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
    this.header = label(t(purpose === "new" ? "slots.headerNew" : "slots.headerContinue"), { bold: true });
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
      // What kind of campaign it is and how it is played, beside "Slot N".
      const tags = label("", { size: 7, color: PALETTE.textDim });
      tags.anchor.set(1, 0);
      tags.position.set(SCREEN_W - 16 - 6, 5);
      panel.addChild(tags);
      lines.push(tags);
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
      const [a, b, c, d] = lines as [Text, Text, Text, Text];
      a.text = t("slots.slot", { n: i + 1 });
      d.text = "";
      if (s.state === "empty") {
        b.text = t("slots.empty");
        c.text = "";
      } else if (s.state === "error") {
        b.text = t("slots.unreadable");
        c.text = s.message;
      } else {
        const camp = s.save.campaign;
        const alive = camp.roster.filter((u) => u.status === "alive");
        const lord = alive.find((u) => u.isLord);
        b.text = camp.chapterId
          ? t("slots.chapter", { tag: chapterTag(this.content, camp.chapterId), title: this.content.chapters[camp.chapterId]?.title ?? "?" })
          : camp.lost
            ? t("slots.lost", { tag: chapterTag(this.content, camp.lost) })
            : t("slots.complete");
        // The campaign's kind and rules go up beside "Slot N"; the chapter has its line to itself.
        const tags = [
          ...(camp.prequel ? [t("slots.prequel")] : []),
          ...(camp.seal ? [t("slots.seal")] : []),
          ...(camp.mode ? [t(camp.mode === "casual" ? "slots.casual" : "slots.hard")] : []),
          ...(camp.plus ? [t("slots.plus", { n: camp.plus > 1 ? camp.plus : "" })] : []),
          ...(camp.rules?.ironman ? [t("slots.ironman")] : []),
          ...(camp.rules?.frugal ? [t("slots.frugal")] : []),
          ...(camp.cheated ? [t("slots.cheated")] : []),
        ];
        d.text = tags.join(" · ");
        const units = t("slots.units", { n: alive.length });
        const army = camp.roster.length === 0 ? t("slots.newCampaign") : `${lord ? `${t("slots.lord", { name: lord.name, level: lord.level })}  ·  ` : ""}${units}`;
        const saved = new Date(s.save.savedAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
        c.text = `${army}  ·  ${saved}`;
      }
      // Everything fits its window: the tags in what "Slot N" leaves, the rest on their own lines.
      const inner = SCREEN_W - 16 - 14;
      fitText(b, inner, 8, 6);
      fitText(c, inner, 7, 6);
      fitText(d, inner - a.width - 8, 7, 5);
      panel.alpha = this.selectable(i) ? 1 : 0.5;
      outline.visible = i === this.index;
    });
    const overwriting = this.purpose === "new" && this.slots[this.index]?.state !== "empty";
    this.hint.text = t(this.confirming ? "slots.hintConfirm" : overwriting ? "slots.hintOverwrite" : "slots.hint");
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
    const heading = label(title, { size: 16, bold: true, color: PALETTE.crit });
    fitText(heading, SCREEN_W - 16, 16); // e.g. "The Serpent's Throne: complete"
    heading.anchor.set(0.5);
    heading.position.set(SCREEN_W / 2, 50);
    const b = (this.bodyLabel = label(body, { color: PALETTE.text, size: readingSize() }));
    b.style.wordWrap = true;
    b.style.wordWrapWidth = SCREEN_W - 32;
    b.style.align = "center";
    b.anchor.set(0.5, 0);
    b.position.set(SCREEN_W / 2, 72);
    // Long text (a chapter summary or an ending, with large text) gets smaller rather than
    // running into the hint.
    for (let size = readingSize(); b.height > BODY_BOTTOM - 72 && size > 6; size--) b.style.fontSize = size - 1;
    const hint = label(waitForA ? t("message.pressA") : "", { size: 7, color: PALETTE.textDim });
    hint.anchor.set(0.5, 1);
    hint.position.set(SCREEN_W / 2, SCREEN_H - 6);
    this.root.addChild(backdrop(), heading, b, hint);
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
  private readonly menu = new Menu([t("backup.export"), t("backup.import"), t("backup.back")]);
  private readonly confirmMenu = new Menu([t("backup.replace"), t("backup.cancel")]);
  private readonly info = label("", { size: 7, color: PALETTE.text });
  private readonly message = label("", { size: 7, color: PALETTE.crit });
  private busy = false;
  private confirming: string | null = null;

  constructor(
    private readonly actions: BackupActions,
    private readonly onBack: () => void,
  ) {
    const title = label(t("title.backup"), { bold: true });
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
    this.info.text = t("backup.checking");
    void actions.status().then((s) => (this.info.text = s));
  }

  private run(step: () => Promise<string | null>): void {
    this.busy = true;
    this.message.text = t("backup.working");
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
    const choice = this.menu.selectedIndex; // Export, Import, Back
    if (choice === 2) return this.onBack();
    if (choice === 0) return this.run(() => this.actions.exportSaves());
    this.run(async () => {
      const summary = await this.actions.pickBackup();
      if (summary === null) return t("backup.noFile");
      this.confirm(summary);
      return t("backup.confirm", { summary });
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
    else this.message.text = t("backup.cancelled");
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

/** The How to Play pages, in order: each has a title and a text in the strings table. */
const HELP_PAGE_IDS = ["goal", "controls", "turn", "combat", "between", "friends", "tips"] as const;

/** How to Play: a few pages of rules and controls, turned with ←/→ (or A), B to leave. Read in the current language. */
export const HELP_PAGES: ReadonlyArray<{ readonly title: string; readonly text: string }> = HELP_PAGE_IDS.map((id) => ({
  get title() {
    return t(`help.${id}.title`);
  },
  get text() {
    return t(`help.${id}.text`);
  },
}));

/** Credits: who made the game, with what, and the licenses. A or B goes back. */
export class CreditsScene implements Scene {
  readonly root = new Container();

  constructor(private readonly onBack: () => void) {
    const title = label(t("title.logo"), { size: 20, bold: true, color: PALETTE.crit });
    title.anchor.set(0.5, 0);
    title.position.set(SCREEN_W / 2, 8);
    const subtitle = label(t("credits.subtitle", { version: __APP_VERSION__ }), { size: 8, color: PALETTE.textDim });
    subtitle.anchor.set(0.5, 0);
    subtitle.position.set(SCREEN_W / 2, 32);
    const size = 8;
    const text = label(t("credits.text"), { color: PALETTE.text, size });
    text.style.wordWrap = true;
    text.style.wordWrapWidth = SCREEN_W - 20;
    text.style.lineHeight = size + 3;
    text.position.set(10, 50);
    const footer = label(t("credits.back"), { size: 7, color: PALETTE.textDim });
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
    this.title.text = t("help.heading", { title: p.title });
    this.text.text = p.text;
    this.footer.text = t("help.footer", { page: this.page + 1, count: HELP_PAGES.length });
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
  private static readonly ABOUT: readonly StringKey[] = [
    "mode.about.classic",
    "mode.about.casual",
    "mode.about.hard",
    "mode.about.ironman",
    "mode.about.frugal",
  ];
  private static readonly MODES = ["classic", "casual", "hard"] as const;

  constructor(
    private readonly onChoose: (mode: CampaignMode, rules: CampaignRules) => void,
    private readonly onBack: () => void,
  ) {
    const title = label(t("mode.title"), { bold: true });
    title.position.set(8, 6);
    this.menu = this.makeMenu(0);
    this.about.style.wordWrap = true;
    this.about.style.wordWrapWidth = SCREEN_W - 24;
    this.about.position.set(12, 96);
    const hint = label(t("mode.hint"), { size: 7, color: PALETTE.textDim });
    hint.anchor.set(0.5, 1);
    hint.position.set(SCREEN_W / 2, SCREEN_H - 3);
    this.root.addChild(backdrop(), title, this.menu, this.about, hint);
    this.render();
  }

  private makeMenu(index: number): Menu {
    const on = (b: boolean) => t(b ? "mode.on" : "mode.off");
    const m = new Menu([
      t("mode.classic"),
      t("mode.casual"),
      t("mode.hard"),
      t("mode.ironman", { state: on(this.rules.ironman) }),
      t("mode.frugal", { state: on(this.rules.frugal) }),
    ]);
    m.position.set(8, 24);
    m.select(index);
    return m;
  }

  private render(): void {
    this.about.text = t(ModeScene.ABOUT[this.menu.selectedIndex]!);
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
