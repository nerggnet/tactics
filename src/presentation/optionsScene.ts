// Options: animation speed, volumes, display and key bindings. Changes apply immediately.

import { Container, Graphics, type Text } from "pixi.js";
import type { Button, Input } from "./input";
import type { Scene } from "./scene";
import { ANIMATION_SPEEDS, BATTLE_SCENES, BUTTONS, DEFAULT_KEYS, keyName, rebind, TOUCH_MODES, type Settings } from "./settings";
import { t, type StringKey } from "./strings";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { label } from "./ui";

const ROW_H = 11;
const TOP = 24;

const BUTTON_LABELS: Readonly<Record<Button, StringKey>> = {
  up: "button.up",
  down: "button.down",
  left: "button.left",
  right: "button.right",
  a: "button.a",
  b: "button.b",
  l: "button.l",
  r: "button.r",
  start: "button.start",
  select: "button.select",
};

const SPEED_NAMES = { normal: "options.value.normal", fast: "options.value.fast", instant: "options.value.instant" } as const;
const TOUCH_NAMES = { auto: "options.value.auto", on: "options.value.on", off: "options.value.off" } as const;
const BATTLE_SCENE_NAMES = { on: "options.value.on", player: "options.value.yourAttacks", off: "options.value.offMap" } as const;

/** One row of the main Options list. */
type Row = {
  /** The row's name, in the strings table. */
  readonly name: StringKey;
  /** The value shown on the right. */
  readonly value: (s: Settings) => string;
  /** The settings after A (`a`) or ←/→ (`step`); null when nothing changes. */
  readonly change?: (s: Settings, step: number, a: boolean) => Settings | null;
  /** Volume rows: the level (0–10) a tap on the bar sets. */
  readonly setLevel?: (s: Settings, level: number) => Settings;
  /** A row that does something else when chosen. */
  readonly action?: "controls" | "back";
};

const VOLUME_BAR = (v: number) => "■".repeat(v) + "□".repeat(10 - v);

/** A value picked from a list: ←/→ step through it, A moves to the next one. */
function choice<K extends "animationSpeed" | "touchControls" | "battleScenes">(
  name: StringKey,
  key: K,
  values: readonly Settings[K][],
  names: Readonly<Record<Settings[K], StringKey>>,
): Row {
  return {
    name,
    value: (s) => `◀ ${t(names[s[key]])} ▶`,
    change: (s, step, a) => {
      const by = step || (a ? 1 : 0);
      return by ? { ...s, [key]: values[(values.indexOf(s[key]) + by + values.length) % values.length]! } : null;
    },
  };
}

/** On/off: A or ←/→ switch it. */
function toggle(name: StringKey, key: "devConsole" | "largeText" | "wholePixels" | "colorBlind", on: StringKey, off: StringKey): Row {
  return { name, value: (s) => `◀ ${t(s[key] ? on : off)} ▶`, change: (s, step, a) => (step || a ? { ...s, [key]: !s[key] } : null) };
}

/** A volume bar: ←/→ change it by one, a tap on the bar sets it. */
function volume(name: StringKey, key: "musicVolume" | "sfxVolume"): Row {
  const set = (s: Settings, level: number): Settings => ({ ...s, [key]: Math.max(0, Math.min(10, level)) });
  return { name, value: (s) => VOLUME_BAR(s[key]), change: (s, step) => (step ? set(s, s[key] + step) : null), setLevel: set };
}

/** The main list, top to bottom: add a setting by adding a row here. */
const MAIN_ROWS: readonly Row[] = [
  choice("options.row.animationSpeed", "animationSpeed", ANIMATION_SPEEDS, SPEED_NAMES),
  choice("options.row.battleScenes", "battleScenes", BATTLE_SCENES, BATTLE_SCENE_NAMES),
  volume("options.row.music", "musicVolume"),
  volume("options.row.sfx", "sfxVolume"),
  choice("options.row.touch", "touchControls", TOUCH_MODES, TOUCH_NAMES),
  toggle("options.row.devConsole", "devConsole", "options.value.onConsole", "options.value.off"),
  toggle("options.row.textSize", "largeText", "options.value.large", "options.value.normal"),
  toggle("options.row.screenSize", "wholePixels", "options.value.wholePixels", "options.value.fillWindow"),
  toggle("options.row.colours", "colorBlind", "options.value.colourBlind", "options.value.standard"),
  { name: "options.row.controls", value: () => "", action: "controls" },
  { name: "options.row.back", value: () => "", action: "back" },
];
const CONTROLS_ROW = MAIN_ROWS.findIndex((r) => r.action === "controls");

export class OptionsScene implements Scene {
  readonly root = new Container();
  private readonly bg = new Graphics();
  private readonly title = label(t("options.title"), { bold: true });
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
    for (let i = 0; i < Math.max(MAIN_ROWS.length, BUTTONS.length + 1); i++) {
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
    return this.view === "main" ? MAIN_ROWS.length : BUTTONS.length + 1;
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
        this.index = CONTROLS_ROW;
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
    const setLevel = this.view === "main" ? MAIN_ROWS[i]!.setLevel : undefined;
    if (setLevel) {
      const bar = this.rows[i]!.right;
      const left = bar.x - bar.width;
      if (x >= left - 4) this.change(setLevel(this.settings, Math.ceil(((x - left) / bar.width) * 10)));
      this.render();
      return;
    }
    this.update(0, ["a"]);
  }

  private handleMain(b: Button): void {
    const row = MAIN_ROWS[this.index]!;
    if (b === "a" && row.action === "controls") {
      this.view = "controls";
      this.index = 0;
    } else if (b === "a" && row.action === "back") this.close();
    else {
      const next = row.change?.(this.settings, b === "left" ? -1 : b === "right" ? 1 : 0, b === "a");
      if (next) this.change(next);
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
    let lines: Array<[string, string]>;
    if (this.view === "main") {
      this.title.text = t("options.title");
      lines = MAIN_ROWS.map((r) => [t(r.name), r.value(s)]);
      this.hint.text = t("options.hint");
    } else {
      this.title.text = t("options.controlsTitle");
      lines = [
        ...BUTTONS.map((b): [string, string] => [t(BUTTON_LABELS[b]), this.waitingFor === b ? t("options.pressKey") : s.keys[b].map(keyName).join(", ")]),
        [t("options.reset"), ""],
      ];
      this.hint.text = t(this.waitingFor ? "options.waiting" : "options.controlsHint");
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
