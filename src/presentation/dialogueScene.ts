// Story dialogue: two portrait slots and a text box with a typewriter effect.
// A finishes the current line or advances; Start skips the whole scene.

import { Container, Graphics, Sprite, type Text } from "pixi.js";
import { art } from "./art";
import type { Container as PixiContainer } from "pixi.js";
import type { DialogueLine, Face } from "../engine/types";
import type { Anim } from "./animations";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { DIALOGUE_WRAP_WIDTH } from "./dialogueText";
import { label, readingSize } from "./ui";

const CHARS_PER_MS = 0.05;
const PORTRAIT_W = 52;
const PORTRAIT_H = 60;

type Portrait = { box: Graphics; initials: Text; picture: Sprite; speaker: string | null; face: Face };

export class DialogueScene implements Scene {
  readonly root = new Container();
  private readonly portraits: Record<"left" | "right", Portrait>;
  private readonly nameplate = new Graphics();
  private readonly name = label("", { bold: true });
  /** Large text gets a taller box (and the portraits move up to make room). */
  private readonly boxY = readingSize() > 8 ? 88 : 100;
  private readonly portraitY = readingSize() > 8 ? 18 : 30;
  private readonly text = label("", { size: readingSize() });
  private readonly more = label("▼", { size: 7, color: PALETTE.cursor });
  private index = 0;
  private shown = 0;
  private blink = 0;

  constructor(
    readonly heading: string,
    private readonly lines: readonly DialogueLine[],
    /** Names of the player's units, coloured as allies. */
    private readonly allies: ReadonlySet<string>,
    private readonly onDone: () => void,
    /** A painted scene of the place (a chapter's intro and outro), behind the portraits. */
    readonly backdrop: string | null = null,
  ) {
    const bg = new Graphics().rect(0, 0, SCREEN_W, SCREEN_H).fill(0x101828);
    const picture = backdrop ? art.backdrop(backdrop) : null;
    if (!picture) for (let y = 0; y < this.boxY; y += 4) bg.rect(0, y, SCREEN_W, 2).fill({ color: 0x18243c, alpha: 0.8 });
    const title = label(heading, { size: 7, color: PALETTE.textDim });
    title.position.set(6, 4);

    const makePortrait = (x: number): Portrait => {
      const box = new Graphics();
      box.position.set(x, this.portraitY);
      const initials = label("", { size: 18, bold: true });
      initials.anchor.set(0.5);
      initials.position.set(x + PORTRAIT_W / 2, this.portraitY + PORTRAIT_H / 2);
      const picture = new Sprite();
      picture.position.set(x + 1, this.portraitY + 1);
      this.root.addChild(box, picture, initials);
      return { box, initials, picture, speaker: null, face: "neutral" };
    };

    const textBox = new Graphics()
      .rect(4, this.boxY, SCREEN_W - 8, SCREEN_H - this.boxY - 4)
      .fill(PALETTE.panelBorder)
      .rect(5, this.boxY + 1, SCREEN_W - 10, SCREEN_H - this.boxY - 6)
      .fill(PALETTE.panelFill);
    this.text.style.wordWrap = true;
    this.text.style.wordWrapWidth = DIALOGUE_WRAP_WIDTH; // room for DIALOGUE_MAX_LINES lines
    this.text.style.lineHeight = readingSize() + 3;
    this.text.position.set(12, this.boxY + 6);
    this.more.anchor.set(1, 1);
    this.more.position.set(SCREEN_W - 10, SCREEN_H - 7);

    this.root.addChild(bg);
    if (picture) {
      // Bottom-aligned with the text box (large text crops the top of the sky), and dimmed a
      // little so the portraits and the heading stand out.
      const scene = new Sprite(picture);
      scene.position.set(0, this.boxY - picture.height);
      const dim = new Graphics().rect(0, 0, SCREEN_W, this.boxY).fill({ color: 0x000000, alpha: 0.18 }).rect(0, 0, SCREEN_W, 12).fill({ color: 0x000000, alpha: 0.35 });
      this.root.addChild(scene, dim);
      title.style.fill = PALETTE.text;
    }
    this.root.addChild(title);
    this.portraits = { left: makePortrait(20), right: makePortrait(SCREEN_W - 20 - PORTRAIT_W) };
    this.root.addChild(textBox, this.nameplate, this.name, this.text, this.more);
    this.showLine();
  }

  private get line(): DialogueLine | undefined {
    return this.lines[this.index];
  }

  private showLine(): void {
    const line = this.line;
    if (!line) return;
    this.shown = 0;
    this.portraits[line.side].speaker = line.speaker;
    this.portraits[line.side].face = line.face ?? "neutral";

    for (const side of ["left", "right"] as const) {
      const p = this.portraits[side];
      const active = side === line.side;
      p.box.clear();
      p.initials.text = p.speaker ? p.speaker.slice(0, 2) : "";
      if (!p.speaker) continue;
      const color = this.allies.has(p.speaker) ? PALETTE.player : PALETTE.enemy;
      p.box
        .rect(0, 0, PORTRAIT_W, PORTRAIT_H)
        .fill(PALETTE.panelBorder)
        .rect(1, 1, PORTRAIT_W - 2, PORTRAIT_H - 2)
        .fill(color);
      p.box.alpha = active ? 1 : 0.45;
      p.initials.alpha = active ? 1 : 0.45;
      // Artwork, if any, replaces the initials (scaled to fit the frame).
      const portrait = art.portrait(p.speaker, p.face);
      p.picture.visible = portrait !== null;
      p.initials.visible = portrait === null;
      if (portrait) {
        p.picture.texture = portrait;
        p.picture.scale.set(Math.min((PORTRAIT_W - 2) / portrait.width, (PORTRAIT_H - 2) / portrait.height));
        p.picture.alpha = active ? 1 : 0.45;
      }
    }

    this.name.text = line.speaker;
    const w = Math.ceil(this.name.width) + 12;
    const x = line.side === "left" ? 8 : SCREEN_W - 8 - w;
    this.nameplate.clear().rect(x, this.boxY - 11, w, 12).fill(PALETTE.panelBorder).rect(x + 1, this.boxY - 10, w - 2, 11).fill(PALETTE.highlight);
    this.name.position.set(x + 6, this.boxY - 10);
    this.text.text = "";
  }

  /** The line on screen, for end-to-end tests (?e2e). */
  debugInfo(): Record<string, unknown> {
    const line = this.line;
    return { index: this.index, speaker: line?.speaker ?? null, face: line ? this.portraits[line.side].face : null, backdrop: this.backdrop };
  }

  update(dtMs: number, buttons: readonly Button[]): void {
    const line = this.line;
    if (!line) return;
    if (buttons.includes("start")) {
      this.onDone();
      return;
    }

    const full = line.text.length;
    if (buttons.includes("a")) {
      if (this.shown < full) this.shown = full;
      else {
        this.index++;
        if (!this.line) {
          this.onDone();
          return;
        }
        this.showLine();
        return;
      }
    }
    this.shown = Math.min(full, this.shown + dtMs * CHARS_PER_MS);
    this.text.text = line.text.slice(0, Math.floor(this.shown));
    this.blink += dtMs;
    this.more.visible = this.shown >= full && Math.floor(this.blink / 400) % 2 === 0;
  }
}

/** Plays a conversation on top of the battle; finishes when the player has read it. */
export class DialogueAnim implements Anim {
  private scene: DialogueScene | null = null;
  private finished = false;
  private pending: Button[] = [];

  constructor(
    private readonly layer: PixiContainer,
    private readonly lines: readonly DialogueLine[],
    private readonly allies: ReadonlySet<string>,
  ) {}

  handle(button: Button): void {
    this.pending.push(button);
  }

  update(dtMs: number): boolean {
    if (!this.scene) {
      this.scene = new DialogueScene("", this.lines, this.allies, () => (this.finished = true));
      this.layer.addChild(this.scene.root);
    }
    const buttons = this.pending;
    this.pending = [];
    this.scene.update(dtMs, buttons);
    if (this.finished) {
      this.scene.root.destroy({ children: true });
      return true;
    }
    return false;
  }
}
