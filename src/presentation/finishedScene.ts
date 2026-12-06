// A finished campaign (Continue on a completed slot): go on into The Regent's Shadow (3.0),
// climb the Trials (3.5), replay any of its chapters for a better rank (chapter select), or
// start New Game+.

import { Container, Graphics, type Text } from "pixi.js";
import { canStartSequel, chapterTag, replayable, sequelFinished, type CampaignState } from "../content/campaign";
import type { GameContent } from "../content/load";
import { rankOf } from "../content/records";
import { today } from "../content/trials";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { t, type StringKey } from "./strings";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { fitText, label } from "./ui";

const ROW_H = 11;
const LIST_TOP = 22;
const VISIBLE = 11;
type MenuId = "sequel" | "trials" | "daily" | "giveUp" | "replay" | "plus" | "back";
/** The menu: each option's name, and the line about it under the list. */
const OPTIONS: Readonly<Record<MenuId, readonly [StringKey, StringKey]>> = {
  sequel: ["finished.menu.sequel", "finished.about.sequel"],
  trials: ["finished.menu.trials", "finished.about.trials"],
  daily: ["finished.menu.daily", "finished.about.daily"],
  giveUp: ["finished.menu.giveUp", "finished.about.giveUp"],
  replay: ["finished.menu.replay", "finished.about.replay"],
  plus: ["finished.menu.plus", "finished.about.plus"],
  back: ["finished.menu.back", "finished.about.back"],
};

export type FinishedView = { readonly kind: "menu"; readonly index: number } | { readonly kind: "chapters"; readonly index: number };

export type FinishedActions = {
  readonly replay: (chapterId: string, view: FinishedView) => void;
  readonly newGamePlus: () => void;
  /** Go on into The Regent's Shadow (offered once the first campaign is won). */
  readonly sequel: () => void;
  /** The Trials (3.5): a new run (or the floor the run in progress has reached). */
  readonly trials: () => void;
  /** Today's Trial: a new run seeded from the date. */
  readonly daily: () => void;
  /** End the Trials run in progress (its best floor is kept). */
  readonly giveUp: () => void;
  readonly back: () => void;
};

export class FinishedScene implements Scene {
  readonly root = new Container();
  private readonly heading = label("", { bold: true });
  private readonly hint = label("", { size: 7, color: PALETTE.textDim });
  private readonly rows: Text[] = [];
  private readonly listBg = new Graphics();
  private readonly chapters: readonly string[];
  private readonly menu: readonly MenuId[];

  constructor(
    private readonly content: GameContent,
    private readonly campaign: CampaignState,
    private readonly actions: FinishedActions,
    private view: FinishedView = { kind: "menu", index: 0 },
  ) {
    this.chapters = replayable(content, campaign);
    const trials: MenuId[] = campaign.trials?.run ? ["trials", "giveUp"] : ["trials", "daily"];
    // New Game+ starts the first campaign again: not for the prequel or the Serpent Seal.
    this.menu = [...(canStartSequel(content, campaign) ? (["sequel"] as const) : []), ...trials, "replay", ...(campaign.prequel || campaign.seal ? [] : (["plus"] as const)), "back"];
    const bg = new Graphics().rect(0, 0, SCREEN_W, SCREEN_H).fill(0x0c1430);
    for (let y = 0; y < SCREEN_H; y += 16) bg.rect(0, y, SCREEN_W, 1).fill({ color: 0x1c2c6c, alpha: 0.5 });
    this.heading.position.set(8, 6);
    this.hint.anchor.set(0, 1);
    this.hint.position.set(8, SCREEN_H - 4);
    this.root.addChild(bg, this.listBg, this.heading, this.hint);
    for (let i = 0; i < VISIBLE; i++) {
      const t = label("", { size: 8 });
      t.position.set(14, LIST_TOP + i * ROW_H + 1);
      this.rows.push(t);
      this.root.addChild(t);
    }
    this.render();
  }

  /** The rank a chapter was first won with in the campaign (its history), if known. */
  private firstRank(chapterId: string): string | null {
    const h = this.campaign.history?.find((r) => r.chapterId === chapterId);
    return h ? rankOf(this.content, h) : null;
  }

  private count(): number {
    return this.view.kind === "menu" ? this.menu.length : this.chapters.length;
  }

  private render(): void {
    const v = this.view;
    let lines: string[];
    if (v.kind === "menu") {
      const plus = this.campaign.plus ? t("finished.plus", { n: this.campaign.plus > 1 ? this.campaign.plus : "" }) : "";
      this.heading.text = t(this.campaign.seal ? "finished.headingSeal" : this.campaign.prequel ? "finished.headingPrequel" : sequelFinished(this.content, this.campaign) ? "finished.headingSequel" : "finished.heading", { plus });
      const trials = this.campaign.trials;
      const params = {
        floor: trials?.run?.floor ?? 1,
        best: trials?.best ?? 0,
        today: trials?.daily?.date === today() ? trials.daily.best : 0,
      };
      lines = this.menu.map((id) => t(id === "trials" && trials?.run ? "finished.menu.trialsOn" : OPTIONS[id][0], params));
      this.hint.text = t(OPTIONS[this.menu[v.index]!][1], params);
    } else {
      this.heading.text = t("finished.replayTitle");
      lines = this.chapters.map((id) => {
        const best = this.campaign.bestRanks?.[id] ?? this.firstRank(id);
        const name = `${chapterTag(this.content, id)}. ${this.content.chapters[id]!.title}`;
        return `${name.slice(0, 30).padEnd(30)} ${best ? t("finished.best", { rank: best }) : ""}`;
      });
      this.hint.text = t("finished.replayHint");
    }
    fitText(this.heading, SCREEN_W - 16, 8, 7);
    fitText(this.hint, SCREEN_W - 16, 7, 6);
    const scroll = Math.max(0, v.index - VISIBLE + 1);
    this.listBg.clear();
    this.rows.forEach((row, i) => {
      row.text = lines[scroll + i] ?? "";
      if (scroll + i === v.index) {
        const y = LIST_TOP + i * ROW_H;
        this.listBg.rect(4, y, SCREEN_W - 8, ROW_H).fill(PALETTE.highlight).poly([6, y + 3, 10, y + 5.5, 6, y + 8]).fill(PALETTE.cursor);
      }
    });
  }

  private choose(): void {
    const v = this.view;
    if (v.kind === "chapters") return this.actions.replay(this.chapters[v.index]!, v);
    const id = this.menu[v.index]!;
    if (id === "replay" && this.chapters.length > 0) this.view = { kind: "chapters", index: 0 };
    else if (id === "plus") return this.actions.newGamePlus();
    else if (id === "sequel") return this.actions.sequel();
    else if (id === "trials") return this.actions.trials();
    else if (id === "daily") return this.actions.daily();
    else if (id === "giveUp") return this.actions.giveUp();
    else if (id === "back") return this.actions.back();
    this.render();
  }

  private backOut(): void {
    if (this.view.kind === "menu") return this.actions.back();
    this.view = { kind: "menu", index: 0 };
    this.render();
  }

  update(_dt: number, buttons: readonly Button[]): void {
    for (const b of buttons) {
      const n = this.count();
      if (b === "up" || b === "down") {
        this.view = { ...this.view, index: (this.view.index + (b === "up" ? -1 : 1) + n) % n };
        this.render();
      } else if (b === "a" || b === "start") return this.choose();
      else if (b === "b") return this.backOut();
    }
  }

  tap(_x: number, y: number): void {
    const r = Math.floor((y - LIST_TOP) / ROW_H);
    const row = Math.max(0, this.view.index - VISIBLE + 1) + r;
    if (y < LIST_TOP || r >= VISIBLE || row >= this.count()) return this.backOut();
    if (row === this.view.index) return this.choose();
    this.view = { ...this.view, index: row };
    this.render();
  }

  /** What is on screen, for end-to-end tests (?e2e). */
  debugInfo(): Record<string, unknown> {
    return { view: this.view.kind, index: this.view.index, heading: this.heading.text, rows: this.rows.map((r) => r.text).filter(Boolean) };
  }
}
