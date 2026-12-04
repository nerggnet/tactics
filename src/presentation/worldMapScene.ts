// The world map between chapters: the road travelled so far, the next chapter, and any open
// skirmishes. The player picks where the army goes next. Drawn in code (no art files).

import { Container, Graphics } from "pixi.js";
import { chapterTag, marchOptions, type CampaignState } from "../content/campaign";
import type { GameContent } from "../content/load";
import { skirmishReward, type Skirmish } from "../content/skirmish";
import { GROUND_NAMES } from "../content/mapgen";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { t } from "./strings";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { fitText, label, Panel } from "./ui";

/** Where the army can go: a chapter (more than one at a fork in the road), or a skirmish. */
export type WorldChoice = { readonly kind: "chapter"; readonly chapterId: string } | { readonly kind: "skirmish"; readonly skirmish: Skirmish };

const SEA = 0x2a5596;
const SEA_LIGHT = 0x4a78b8;
const LAND = 0x6aa04e;
const LAND_DARK = 0x46783a;
const SAND = 0xd8c07a;
const MOUNTAIN = 0x8a7458;
const ROAD = 0xf2e6c0;

// Coastlines and features, in screen pixels. Places (chapter `world`) stay above the panel.
const VELDEN = [6, 30, 40, 18, 90, 22, 120, 30, 126, 60, 118, 80, 126, 104, 122, 128, 130, 150, 100, 156, 60, 156, 20, 150, 8, 120, 4, 80];
const VARNHOLD = [160, 30, 200, 20, 236, 28, 236, 150, 170, 150, 162, 120, 170, 96, 158, 70];
// The Wolfspine: a mountain ridge joining the two in the north, over the top of the Gray Sea.
const WOLFSPINE = [112, 26, 126, 16, 146, 14, 166, 22, 160, 36, 146, 30, 130, 34, 118, 38];
const DESERT = [168, 86, 200, 82, 214, 112, 178, 128, 166, 110];
const MOUNTAINS: ReadonlyArray<readonly [number, number]> = [[26, 50], [52, 48], [18, 66], [58, 58], [116, 30], [136, 24], [156, 26], [170, 44]];
const TREES: ReadonlyArray<readonly [number, number]> = [[62, 62], [74, 60], [82, 68], [60, 78], [80, 80], [86, 74]];

const PANEL_H = 30;

export class WorldMapScene implements Scene {
  readonly root = new Container();
  private readonly marks = new Graphics();
  private readonly panel = new Panel(SCREEN_W - 8, PANEL_H);
  private readonly heading = label("", { bold: true });
  private readonly detail = label("", { size: 7, color: PALETTE.textDim });
  private readonly choices: WorldChoice[];
  private index = 0;
  private time = 0;

  constructor(
    private readonly content: GameContent,
    private readonly campaign: CampaignState,
    private readonly onChoose: (choice: WorldChoice) => void,
  ) {
    const roads = marchOptions(content, campaign);
    this.choices = [
      ...roads.map((chapterId) => ({ kind: "chapter" as const, chapterId })),
      ...(campaign.skirmishes ?? []).map((skirmish) => ({ kind: "skirmish" as const, skirmish })),
    ];
    this.index = Math.max(0, roads.indexOf(campaign.chapterId ?? ""));
    const title = label(t("world.title"), { size: 7, color: PALETTE.textDim });
    title.position.set(6, 3);
    const gold = label(t("world.gold", { n: campaign.gold ?? 0 }), { size: 7, color: PALETTE.crit });
    gold.anchor.set(1, 0);
    gold.position.set(SCREEN_W - 6, 3);
    this.panel.position.set(4, SCREEN_H - PANEL_H - 4);
    this.heading.position.set(6, 3);
    this.detail.position.set(6, 17);
    this.panel.addChild(this.heading, this.detail);
    this.root.addChild(this.background(), this.marks, title, gold, this.panel);
    this.render();
  }

  /** The chapter a choice leads to (for a skirmish, where it is fought). */
  private placeOf(choice: WorldChoice): string {
    return choice.kind === "chapter" ? choice.chapterId : choice.skirmish.at;
  }

  private pos(chapterId: string): { x: number; y: number } {
    return this.content.chapters[chapterId]!.world;
  }

  /** Where a choice is marked: its place, a Proving Ground just beside it (up and to the right). */
  private at(choice: WorldChoice): { x: number; y: number } {
    const p = this.pos(this.placeOf(choice));
    return choice.kind === "skirmish" && choice.skirmish.ground ? { x: Math.min(SCREEN_W - 8, p.x + 9), y: Math.max(18, p.y - 8) } : p;
  }

  private background(): Graphics {
    const g = new Graphics().rect(0, 0, SCREEN_W, SCREEN_H).fill(SEA);
    for (let y = 8; y < SCREEN_H; y += 12) for (let x = (y / 12) % 2 ? 4 : 10; x < SCREEN_W; x += 16) g.rect(x, y, 4, 1).fill(SEA_LIGHT);
    for (const coast of [VELDEN, VARNHOLD, WOLFSPINE]) g.poly(coast).fill(LAND).stroke({ width: 2, color: LAND_DARK });
    g.poly(DESERT).fill(SAND);
    for (const [x, y] of MOUNTAINS) g.poly([x - 6, y + 5, x, y - 5, x + 6, y + 5]).fill(MOUNTAIN).poly([x - 2, y - 2, x, y - 5, x + 2, y - 2]).fill(0xeeeeee);
    for (const [x, y] of TREES) g.circle(x, y, 3).fill(LAND_DARK);
    const name = (text: string, x: number, y: number) => {
      const t = label(text, { size: 7, bold: true, color: 0x22381c });
      t.alpha = 0.6;
      t.position.set(x, y);
      g.addChild(t);
    };
    name(t("world.velden"), 30, 34);
    name(t("world.varnhold"), 164, 34);
    const sea = label(t("world.sea"), { size: 7, color: 0xb8cce8 });
    sea.alpha = 0.8;
    sea.position.set(128, 60);
    g.addChild(sea);
    return g;
  }

  private render(): void {
    const g = this.marks.clear();
    const done = this.campaign.completed.filter((id) => this.content.chapters[id]);
    const roads = this.choices.flatMap((c) => (c.kind === "chapter" ? [c.chapterId] : []));
    const chosen = this.choices[this.index]!;
    const dotted = (a: { x: number; y: number }, b: { x: number; y: number }, alpha = 1) => {
      const steps = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 4));
      for (let s = 0; s < steps; s += 2) {
        const t = s / steps;
        g.rect(Math.round(a.x + (b.x - a.x) * t), Math.round(a.y + (b.y - a.y) * t), 2, 2).fill({ color: ROAD, alpha });
      }
    };
    // The road: every chapter won, in order, then on to where it may lead next (the chosen
    // road brighter, at a fork).
    for (let i = 1; i < done.length; i++) dotted(this.pos(done[i - 1]!), this.pos(done[i]!));
    const from = done.at(-1);
    for (const id of roads) if (from) dotted(this.pos(from), this.pos(id), roads.length > 1 && !(chosen.kind === "chapter" && chosen.chapterId === id) ? 0.45 : 1);
    for (const id of done) {
      const p = this.pos(id);
      g.circle(p.x, p.y, 3).fill(PALETTE.panelBorder).stroke({ width: 1, color: PALETTE.panelShadow });
    }
    const pulse = 1 + Math.round((Math.sin(this.time / 200) + 1) / 2);
    // The road on is yellow; a side chapter (optional) green.
    for (const id of roads) {
      const p = this.pos(id);
      g.circle(p.x, p.y, 3 + pulse).fill(this.content.chapters[id]!.side ? PALETTE.ally : PALETTE.cursor).stroke({ width: 1, color: PALETTE.cursorShadow });
    }
    for (const c of this.choices) {
      if (c.kind !== "skirmish") continue;
      const p = this.at(c);
      if (c.skirmish.ground) {
        // A Proving Ground: a gold star by the chapter just won.
        const star = Array.from({ length: 10 }, (_, i) => {
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          const r = i % 2 ? 2.4 : 5.5;
          return [p.x + Math.cos(a) * r, p.y + Math.sin(a) * r];
        }).flat();
        g.poly(star).fill(PALETTE.crit).stroke({ width: 1, color: PALETTE.panelShadow });
      } else g.poly([p.x, p.y - 6, p.x + 5, p.y - 1, p.x, p.y + 4, p.x - 5, p.y - 1]).fill(PALETTE.enemy).stroke({ width: 1, color: PALETTE.panelShadow });
    }
    // The cursor: corner brackets around the chosen place.
    const sel = this.at(this.choices[this.index]!);
    const r = 8;
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const cx = sel.x + dx * r;
      const cy = sel.y + dy * r;
      g.rect(cx - (dx > 0 ? 3 : 0), cy - (dy > 0 ? 0 : 0), 4, 1).fill(PALETTE.cursor).rect(cx, cy - (dy > 0 ? 3 : 0), 1, 4).fill(PALETTE.cursor);
    }
    this.describe();
  }

  private describe(): void {
    const c = this.choices[this.index]!;
    const chapter = this.content.chapters[this.placeOf(c)]!;
    const more = this.choices.length > 1 ? t("world.choose") : "";
    if (c.kind === "chapter") {
      const fork = this.choices.filter((x) => x.kind === "chapter" && !this.content.chapters[x.chapterId]!.side).length > 1;
      // A side chapter (green on the map) can be left out; its line says what it is about.
      const what = chapter.side ? (chapter.road ?? t("world.side")) : fork ? (chapter.road ?? t("world.fork")) : t("world.next");
      this.heading.text = t("world.chapter", { tag: chapterTag(this.content, chapter.id), title: chapter.title });
      this.detail.text = t("world.march", { what, more });
    } else if (c.skirmish.ground) {
      this.heading.text = t("world.ground", { name: GROUND_NAMES[c.skirmish.ground] });
      this.detail.text = t("world.groundDetail", { level: c.skirmish.level, gold: skirmishReward(this.campaign, c.skirmish), more });
    } else {
      this.heading.text = t("world.skirmish", { title: chapter.title });
      this.detail.text = t("world.skirmishDetail", { level: c.skirmish.level, gold: skirmishReward(this.campaign, c.skirmish), more });
    }
    fitText(this.heading, SCREEN_W - 24, 8);
    fitText(this.detail, SCREEN_W - 24, 7, 6);
  }

  update(dtMs: number, buttons: readonly Button[]): void {
    this.time += dtMs;
    for (const b of buttons) {
      if (b === "left" || b === "up") this.index = (this.index - 1 + this.choices.length) % this.choices.length;
      else if (b === "right" || b === "down") this.index = (this.index + 1) % this.choices.length;
      else if (b === "a" || b === "start") return this.onChoose(this.choices[this.index]!);
    }
    this.render();
  }

  /** A tap on a place selects it; a tap on the selected place (or the panel) chooses it. */
  tap(x: number, y: number): void {
    const hit = this.choices.findIndex((c) => {
      const p = this.at(c);
      return Math.abs(p.x - x) <= 7 && Math.abs(p.y - y) <= 7;
    });
    if (hit === this.index || (hit < 0 && y >= SCREEN_H - PANEL_H - 4)) return this.onChoose(this.choices[this.index]!);
    if (hit >= 0) {
      this.index = hit;
      this.render();
    }
  }

  /** What is on screen, for end-to-end tests (?e2e). */
  debugInfo(): Record<string, unknown> {
    return { choices: this.choices.map((c) => (c.kind === "chapter" ? `chapter:${c.chapterId}` : c.skirmish.ground ? `ground:${c.skirmish.ground}` : `skirmish:${c.skirmish.at}`)), index: this.index, heading: this.heading.text };
  }
}
