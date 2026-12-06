// Extras, from the title screen: puzzles (4.3), the support conversations seen in any campaign
// (to watch again), a sound room, a gallery of the characters met, the credits, and (once the
// first campaign has been finished) Before the Throne, the prequel.

import { Container, Graphics, Sprite, type Text } from "pixi.js";
import { conversationKey, galleryOrder, type Unlocked } from "../content/extras";
import { dailyPuzzle, type PuzzleDef, type PuzzleFile } from "../content/puzzles";
import { chapterTag } from "../content/campaign";
import type { GameContent } from "../content/load";
import { BOND_RANKS, type BondRank } from "../content/supports";
import type { DialogueLine } from "../engine/types";
import { art } from "./art";
import { audio } from "./audio";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { TRACKS, type Track } from "./songs";
import { t } from "./strings";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { fitText, label } from "./ui";

const ROW_H = 11;
const LIST_TOP = 22;
const VISIBLE = 11;
/** The menu, in order: each option's name, and the line about it under the list. */
const MENU = ["puzzles", "supports", "sound", "gallery", "credits", "prequel", "seal"] as const;

/** The sound room's name for a track, and where it plays. */
const trackName = (track: Track): string => t(`extras.track.${track}`);
const trackWhere = (track: Track): string => t(`extras.track.${track}.where`);

export type ExtrasView =
  | { readonly kind: "menu"; readonly index: number }
  /** Puzzles: today's first, then the numbered list. */
  | { readonly kind: "puzzles"; readonly index: number }
  | { readonly kind: "supports"; readonly index: number }
  | { readonly kind: "ranks"; readonly pair: number; readonly index: number }
  | { readonly kind: "sound"; readonly index: number }
  | { readonly kind: "gallery"; readonly index: number };

export type ExtrasActions = {
  /** Play a conversation, then come back to `view`. */
  readonly watch: (heading: string, lines: readonly DialogueLine[], allies: ReadonlySet<string>, view: ExtrasView) => void;
  readonly credits: () => void;
  readonly back: () => void;
  /** Before the Throne (4.0): start the prequel in a save slot; null while it is still locked. */
  readonly prequel: (() => void) | null;
  /** The Serpent Seal (5.0): start it in a save slot; null while it is still locked. */
  readonly seal: (() => void) | null;
  /** Puzzles (4.3): the ones on offer, and playing one (its title), coming back to `view`. */
  readonly puzzles: { readonly file: PuzzleFile; readonly today: Date; readonly play: (def: PuzzleDef, title: string, view: ExtrasView) => void };
};

export class ExtrasScene implements Scene {
  readonly root = new Container();
  private readonly heading = label("", { bold: true });
  private readonly hint = label("", { size: 7, color: PALETTE.textDim });
  private readonly rows: Text[] = [];
  private readonly listBg = new Graphics();
  private readonly portrait = new Sprite();
  private readonly about = label("", { size: 7, color: PALETTE.text });
  private readonly gallery: readonly string[];
  private playing: Track | null = null;
  /** The menu's entries: Before the Throne only once the first campaign has been finished. */
  private readonly menu: readonly (typeof MENU)[number][];

  constructor(
    private readonly content: GameContent,
    private readonly unlocked: Unlocked,
    private readonly actions: ExtrasActions,
    private view: ExtrasView = { kind: "menu", index: 0 },
  ) {
    this.gallery = galleryOrder(content);
    this.menu = MENU.filter((m) => (m !== "prequel" || actions.prequel !== null) && (m !== "seal" || actions.seal !== null));
    const bg = new Graphics().rect(0, 0, SCREEN_W, SCREEN_H).fill(0x0c1430);
    for (let y = 0; y < SCREEN_H; y += 16) bg.rect(0, y, SCREEN_W, 1).fill({ color: 0x1c2c6c, alpha: 0.5 });
    this.heading.position.set(8, 6);
    this.hint.anchor.set(0, 1);
    this.hint.position.set(8, SCREEN_H - 4);
    this.root.addChild(bg, this.listBg, this.heading, this.hint, this.portrait, this.about);
    for (let i = 0; i < VISIBLE; i++) {
      const t = label("", { size: 8 });
      t.position.set(14, LIST_TOP + i * ROW_H + 1);
      this.rows.push(t);
      this.root.addChild(t);
    }
    this.portrait.position.set(150, LIST_TOP + 2);
    this.about.position.set(150, LIST_TOP + 84);
    this.about.style.wordWrap = true;
    this.about.style.wordWrapWidth = SCREEN_W - 156;
    this.render();
  }

  private name(id: string): string {
    return this.unlocked.met.has(id) ? (this.content.units[id]?.name ?? id) : t("extras.unknown");
  }

  private pairName(i: number): string {
    const s = this.content.supports[i]!;
    return `${this.name(s.units[0])} & ${this.name(s.units[1])}`;
  }

  private seen(i: number, rank: BondRank): boolean {
    return this.unlocked.supports.has(conversationKey(this.content.supports[i]!.key, rank));
  }

  private count(): number {
    const v = this.view;
    switch (v.kind) {
      case "menu":
        return this.menu.length;
      case "puzzles":
        return this.puzzleRows().length;
      case "supports":
        return this.content.supports.length;
      case "ranks":
        return BOND_RANKS.length;
      case "sound":
        return TRACKS.length;
      case "gallery":
        return this.gallery.length;
    }
  }

  private render(): void {
    const v = this.view;
    let lines: string[] = [];
    let title = t("extras.title");
    let hint = "";
    this.portrait.visible = false;
    this.about.text = "";
    switch (v.kind) {
      case "menu": {
        lines = this.menu.map((m) => t(`extras.menu.${m}`));
        hint = t(`extras.about.${this.menu[v.index]!}`);
        break;
      }
      case "puzzles": {
        const rows = this.puzzleRows();
        const solved = this.actions.puzzles.file.list.filter((p) => this.unlocked.puzzles?.has(p.id)).length;
        title = t("puzzles.title", { solved, total: this.actions.puzzles.file.list.length });
        lines = rows.map((r) => `${r.title}${this.unlocked.puzzles?.has(r.def.id) ? `  ${t("puzzles.won")}` : ""}`);
        hint = t(rows[v.index]!.def.turns === 1 ? "puzzles.aboutOne" : "puzzles.aboutTwo");
        break;
      }
      case "supports": {
        const seen = this.unlocked.supports.size;
        title = t("extras.supportsTitle", { seen, total: this.content.supports.length * BOND_RANKS.length });
        lines = this.content.supports.map((_, i) => `${this.pairName(i).padEnd(18)} ${BOND_RANKS.map((r) => (this.seen(i, r) ? r : "-")).join(" ")}`);
        hint = t(BOND_RANKS.some((r) => this.seen(v.index, r)) ? "extras.chooseHint" : "extras.notSeenHint");
        break;
      }
      case "ranks": {
        title = t("extras.pairTitle", { pair: this.pairName(v.pair) });
        lines = BOND_RANKS.map((r) => t(this.seen(v.pair, r) ? "extras.support" : "extras.supportNotSeen", { rank: r }));
        hint = t(this.seen(v.pair, BOND_RANKS[v.index]!) ? "extras.watchHint" : "extras.reachHint");
        break;
      }
      case "sound": {
        title = t("extras.soundTitle");
        lines = TRACKS.map((track) => `${track === this.playing ? "> " : "  "}${trackName(track)}`);
        hint = t("extras.heard", { where: trackWhere(TRACKS[v.index]!) });
        break;
      }
      case "gallery": {
        title = t("extras.galleryTitle", { met: this.gallery.filter((id) => this.unlocked.met.has(id)).length, total: this.gallery.length });
        lines = this.gallery.map((id) => this.name(id));
        const id = this.gallery[v.index]!;
        if (this.unlocked.met.has(id)) {
          const unit = this.content.units[id]!;
          const texture = art.portrait(id);
          if (texture) {
            this.portrait.texture = texture;
            this.portrait.scale.set(Math.min(80 / texture.width, 80 / texture.height));
            this.portrait.visible = true;
          }
          const joins = this.joinsIn(id);
          this.about.text = `${unit.name}\n${this.content.data.classes[unit.classId]?.name ?? unit.classId}${joins ? `\n${t("extras.joins", { tag: joins })}` : ""}`;
        }
        hint = t("extras.back");
        break;
      }
    }
    this.heading.text = title;
    fitText(this.heading, SCREEN_W - 16, 8, 7);
    this.hint.text = hint;
    fitText(this.hint, SCREEN_W - 16, 7, 6);
    const scroll = Math.max(0, v.index - VISIBLE + 1);
    const width = v.kind === "gallery" ? 136 : SCREEN_W - 8;
    this.listBg.clear();
    this.rows.forEach((row, i) => {
      row.text = lines[scroll + i] ?? "";
      if (scroll + i === v.index) {
        const y = LIST_TOP + i * ROW_H;
        this.listBg.rect(4, y, width - 4, ROW_H).fill(PALETTE.highlight).poly([6, y + 3, 10, y + 5.5, 6, y + 8]).fill(PALETTE.cursor);
      }
    });
  }

  /** The puzzles, as listed: today's, then the numbered ones. */
  private puzzleRows(): { readonly def: PuzzleDef; readonly title: string }[] {
    const { file, today } = this.actions.puzzles;
    const kind = (d: PuzzleDef) => t(d.turns === 1 ? "puzzles.oneTurn" : "puzzles.twoTurns");
    const daily = dailyPuzzle(file, today);
    return [
      { def: daily, title: `${t("puzzles.today")}: ${kind(daily)}` },
      ...file.list.map((def, i) => ({ def, title: `${String(i + 1).padStart(2)}. ${kind(def)}` })),
    ];
  }

  /** The chapter (tag) where a character first joins, on any route. */
  private joinsIn(id: string): string | null {
    for (const ch of Object.values(this.content.chapters)) {
      const talked = ch.talks.some((t) => t.recruit && ch.enemies.find((e) => e.spawn === t.to)?.unit === id);
      if (ch.recruits.includes(id) || talked) return chapterTag(this.content, ch.id);
    }
    return null;
  }

  private choose(): void {
    const v = this.view;
    switch (v.kind) {
      case "menu": {
        const entry = this.menu[v.index]!;
        if (entry === "puzzles") this.view = { kind: "puzzles", index: 0 };
        else if (entry === "supports") this.view = { kind: "supports", index: 0 };
        else if (entry === "sound") this.view = { kind: "sound", index: 0 };
        else if (entry === "gallery") this.view = { kind: "gallery", index: 0 };
        else if (entry === "prequel") return this.actions.prequel?.();
        else if (entry === "seal") return this.actions.seal?.();
        else return this.actions.credits();
        break;
      }
      case "puzzles": {
        const row = this.puzzleRows()[v.index]!;
        return this.actions.puzzles.play(row.def, row.title.replace(/^\s+/, ""), v);
      }
      case "supports":
        if (!BOND_RANKS.some((r) => this.seen(v.index, r))) return;
        this.view = { kind: "ranks", pair: v.index, index: 0 };
        break;
      case "ranks": {
        const rank = BOND_RANKS[v.index]!;
        if (!this.seen(v.pair, rank)) return;
        const s = this.content.supports[v.pair]!;
        const names = s.units.map((u) => this.content.units[u]!.name);
        return this.actions.watch(t("message.support", { names: names.join(" & "), rank }), s.conversations[rank], new Set(names), v);
      }
      case "sound": {
        const track = TRACKS[v.index]!;
        this.playing = track;
        audio.music(track);
        break;
      }
      case "gallery":
        return;
    }
    this.render();
  }

  private backOut(): void {
    const v = this.view;
    if (v.kind === "menu") return this.actions.back();
    if (v.kind === "sound" && this.playing) audio.music("title");
    this.playing = null;
    this.view = v.kind === "ranks" ? { kind: "supports", index: v.pair } : { kind: "menu", index: this.menu.indexOf(v.kind) };
    this.render();
  }

  update(_dt: number, buttons: readonly Button[]): void {
    for (const b of buttons) {
      const n = this.count();
      if (b === "up" || b === "down") {
        this.view = { ...this.view, index: (this.view.index + (b === "up" ? -1 : 1) + n) % n };
        this.render();
      } else if (b === "a" || b === "start") this.choose();
      else if (b === "b") return this.backOut();
    }
  }

  /** A tap on a row selects it, a second tap chooses it; a tap elsewhere goes back. */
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
    return { view: this.view.kind, index: this.view.index, heading: this.heading.text, rows: this.rows.map((r) => r.text).filter(Boolean), hint: this.hint.text };
  }
}
