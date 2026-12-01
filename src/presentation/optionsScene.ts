// Options: animation speed, volumes, key bindings. Changes apply immediately.

import { Container, Graphics, type Text } from "pixi.js";
import type { Button, Input } from "./input";
import type { Scene } from "./scene";
import { ANIMATION_SPEEDS, BUTTONS, DEFAULT_KEYS, keyName, rebind, TOUCH_MODES, type Settings } from "./settings";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { label } from "./ui";

const ROW_H = 11;
const TOP = 24;

const BUTTON_LABELS: Readonly<Record<Button, string>> = {
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  a: "A  confirm",
  b: "B  cancel / hold: fast",
  l: "L  next unit",
  r: "R  unit info",
  start: "Start  map menu",
  select: "Select  danger zone",
};

const SPEED_NAMES = { normal: "Normal", fast: "Fast", instant: "Instant" } as const;
const TOUCH_NAMES = { auto: "Auto", on: "On", off: "Off" } as const;

export class OptionsScene implements Scene {
  readonly root = new Container();
  private readonly bg = new Graphics();
  private readonly title = label("Options", { bold: true });
  private readonly hint = label("", { size: 7, color: PALETTE.textDim });
  private readonly rows: Array<{ left: Text; right: Text }> = [];
  private view: "main" | "controls" = "main";
  private index = 0;
  private waitingFor: Button | null = null;
  private closed = false;

  constructor(
    private settings: Settings,
    private readonly input: Input,
    private readonly onChange: (s: Settings) => void,
    private readonly onClose: () => void,
  ) {
    this.title.position.set(8, 6);
    this.hint.anchor.set(0.5, 1);
    this.hint.position.set(SCREEN_W / 2, SCREEN_H - 3);
    this.root.addChild(this.bg, this.title, this.hint);
    for (let i = 0; i < 11; i++) {
      const left = label("");
      const right = label("");
      left.position.set(16, TOP + i * ROW_H + 1);
      right.anchor.set(1, 0);
      right.position.set(SCREEN_W - 12, TOP + i * ROW_H + 1);
      this.rows.push({ left, right });
      this.root.addChild(left, right);
    }
    this.render();
  }

  private change(s: Settings): void {
    this.settings = s;
    this.onChange(s);
  }

  private rowCount(): number {
    return this.view === "main" ? 9 : BUTTONS.length + 1;
  }

  /** Closes the screen; the game destroys it, so nothing may touch it afterwards. */
  private close(): void {
    this.closed = true;
    this.onClose();
  }

  update(_dt: number, buttons: readonly Button[]): void {
    for (const b of buttons) {
      if (this.closed) return;
      if (this.waitingFor) return; // the key capture is in progress
      if (b === "up" || b === "down") {
        this.index = (this.index + (b === "up" ? -1 : 1) + this.rowCount()) % this.rowCount();
      } else if (this.view === "main") {
        if (b === "b") return this.close();
        this.handleMain(b);
        if (this.closed) return; // Back was chosen
      } else if (b === "b") {
        this.view = "main";
        this.index = 7;
      } else if (b === "a") {
        this.handleControls();
      }
      this.render();
    }
  }

  /**
   * Taps: choosing a row acts on it — values cycle, and on a volume bar the tapped
   * position sets the level; tapping below the rows goes back.
   */
  tap(x: number, y: number): void {
    if (this.closed || this.waitingFor) return;
    const i = Math.floor((y - TOP) / ROW_H);
    if (y < TOP || i >= this.rowCount()) {
      this.update(0, ["b"]);
      return;
    }
    this.index = i;
    if (this.view === "main" && (i === 1 || i === 2)) {
      const bar = this.rows[i]!.right;
      const left = bar.x - bar.width;
      if (x >= left - 4) {
        const level = Math.max(0, Math.min(10, Math.ceil(((x - left) / bar.width) * 10)));
        this.change(i === 1 ? { ...this.settings, musicVolume: level } : { ...this.settings, sfxVolume: level });
      }
      this.render();
      return;
    }
    this.update(0, ["a"]);
  }

  private handleMain(b: Button): void {
    const step = b === "left" ? -1 : b === "right" ? 1 : 0;
    const s = this.settings;
    switch (this.index) {
      case 0: {
        const i = ANIMATION_SPEEDS.indexOf(s.animationSpeed);
        const next = ANIMATION_SPEEDS[(i + (step || (b === "a" ? 1 : 0)) + ANIMATION_SPEEDS.length) % ANIMATION_SPEEDS.length]!;
        if (next !== s.animationSpeed) this.change({ ...s, animationSpeed: next });
        break;
      }
      case 1:
        if (step) this.change({ ...s, musicVolume: Math.max(0, Math.min(10, s.musicVolume + step)) });
        break;
      case 2:
        if (step) this.change({ ...s, sfxVolume: Math.max(0, Math.min(10, s.sfxVolume + step)) });
        break;
      case 3: {
        const i = TOUCH_MODES.indexOf(s.touchControls);
        const next = TOUCH_MODES[(i + (step || (b === "a" ? 1 : 0)) + TOUCH_MODES.length) % TOUCH_MODES.length]!;
        if (next !== s.touchControls) this.change({ ...s, touchControls: next });
        break;
      }
      case 4:
        if (b === "a" || step) this.change({ ...s, devConsole: !s.devConsole });
        break;
      case 5:
        if (b === "a" || step) this.change({ ...s, largeText: !s.largeText });
        break;
      case 6:
        if (b === "a" || step) this.change({ ...s, wholePixels: !s.wholePixels });
        break;
      case 7:
        if (b === "a") {
          this.view = "controls";
          this.index = 0;
        }
        break;
      case 8:
        if (b === "a") this.close();
        break;
    }
  }

  private handleControls(): void {
    if (this.index === BUTTONS.length) {
      this.change({ ...this.settings, keys: DEFAULT_KEYS });
      return;
    }
    const button = BUTTONS[this.index]!;
    this.waitingFor = button;
    this.input.captureNextKey((code) => {
      this.waitingFor = null;
      this.change({ ...this.settings, keys: rebind(this.settings.keys, button, code) });
      this.render();
    });
  }

  private render(): void {
    const s = this.settings;
    const g = this.bg.clear().rect(0, 0, SCREEN_W, SCREEN_H).fill(0x0c1430).rect(0, 20, SCREEN_W, 1).fill(PALETTE.panelBorder);
    const bar = (v: number) => "■".repeat(v) + "□".repeat(10 - v);
    let lines: Array<[string, string]>;
    if (this.view === "main") {
      this.title.text = "Options";
      lines = [
        ["Animation speed", `◀ ${SPEED_NAMES[s.animationSpeed]} ▶`],
        ["Music", bar(s.musicVolume)],
        ["Sound effects", bar(s.sfxVolume)],
        ["Touch controls", `◀ ${TOUCH_NAMES[s.touchControls]} ▶`],
        ["Developer console", `◀ ${s.devConsole ? "On (press :)" : "Off"} ▶`],
        ["Text size", `◀ ${s.largeText ? "Large" : "Normal"} ▶`],
        ["Screen size", `◀ ${s.wholePixels ? "Whole pixels" : "Fill window"} ▶`],
        ["Controls…", ""],
        ["Back", ""],
      ];
      this.hint.text = "←→ change   B back";
    } else {
      this.title.text = "Options · Controls";
      lines = [
        ...BUTTONS.map((b): [string, string] => [BUTTON_LABELS[b], this.waitingFor === b ? "press a key…" : s.keys[b].map(keyName).join(", ")]),
        ["Reset to defaults", ""],
      ];
      this.hint.text = this.waitingFor ? "Press the new key" : "A rebind   B back   (gamepads always work)";
    }
    this.rows.forEach((row, i) => {
      const line = lines[i];
      row.left.text = line?.[0] ?? "";
      row.right.text = line?.[1] ?? "";
      if (i === this.index && line) {
        const y = TOP + i * ROW_H;
        g.rect(6, y, SCREEN_W - 12, ROW_H).fill(PALETTE.highlight).poly([8, y + 3, 12, y + 5.5, 8, y + 8]).fill(PALETTE.cursor);
      }
    });
  }
}
