// Keyboard + gamepad input mapped onto GBA-style buttons, with key repeat for directions.

import { DEFAULT_KEYS } from "./settings";

export type Button = "up" | "down" | "left" | "right" | "a" | "b" | "l" | "r" | "start" | "select";

// Standard gamepad mapping (https://w3c.github.io/gamepad/#remapping).
const PAD_BUTTONS: ReadonlyArray<[number, Button]> = [
  [0, "a"],
  [1, "b"],
  [4, "l"],
  [5, "r"],
  [8, "select"],
  [9, "start"],
  [12, "up"],
  [13, "down"],
  [14, "left"],
  [15, "right"],
];

const DIRECTIONS: ReadonlySet<Button> = new Set(["up", "down", "left", "right"]);
const REPEAT_DELAY_MS = 220;
const REPEAT_INTERVAL_MS = 60;
const STICK_THRESHOLD = 0.5;

export class Input {
  private keymap = new Map<string, Button>();
  private capture: ((code: string) => void) | null = null;
  /** Called on every key press (e.g. to unlock audio, which browsers allow only after a gesture). */
  onAnyKey: (() => void) | null = null;
  private readonly keysDown = new Set<Button>();
  /** Buttons held on the on-screen (touch) controls. */
  private readonly virtualDown = new Set<Button>();
  /** Keys pressed since the last update — catches taps shorter than a frame. */
  private readonly keysTapped = new Set<Button>();
  private held = new Set<Button>();
  private readonly repeatTimers = new Map<Button, number>();
  private queue: Button[] = [];

  constructor(target: Window) {
    this.setBindings(DEFAULT_KEYS);
    // Typing in a text field (the ":" console) is not game input.
    const typing = (e: Event) => {
      const tag = (e.target as { tagName?: string } | null)?.tagName;
      return tag === "INPUT" || tag === "TEXTAREA";
    };
    target.addEventListener("keydown", (e) => {
      if (typing(e)) return;
      this.onAnyKey?.();
      if (this.capture && !e.repeat) {
        e.preventDefault();
        const cb = this.capture;
        this.capture = null;
        cb(e.code);
        return;
      }
      const b = this.keymap.get(e.code);
      if (!b) return;
      e.preventDefault();
      if (e.repeat) return; // we do our own repeat
      this.keysDown.add(b);
      this.keysTapped.add(b);
    });
    target.addEventListener("keyup", (e) => {
      const b = this.keymap.get(e.code);
      if (b) this.keysDown.delete(b);
    });
    target.addEventListener("blur", () => {
      this.keysDown.clear();
      this.virtualDown.clear();
    });
    // Any tap also counts as a gesture (audio unlock on touch screens).
    target.addEventListener("pointerdown", () => this.onAnyKey?.());
  }

  /** Presses a button from the on-screen controls (held until `release`). */
  press(b: Button): void {
    this.onAnyKey?.();
    this.virtualDown.add(b);
    this.keysTapped.add(b);
  }

  release(b: Button): void {
    this.virtualDown.delete(b);
  }

  setBindings(keys: Readonly<Record<Button, readonly string[]>>): void {
    this.keymap = new Map(Object.entries(keys).flatMap(([button, codes]) => codes.map((c) => [c, button as Button] as const)));
    this.keysDown.clear();
  }

  /** The next key press goes to `cb` (as a KeyboardEvent.code) instead of the game. */
  captureNextKey(cb: (code: string) => void): void {
    this.capture = cb;
  }

  /** Call once per frame before draining. */
  update(dtMs: number): void {
    const now = new Set<Button>([...this.keysDown, ...this.virtualDown, ...readGamepads()]);

    for (const b of new Set([...now, ...this.keysTapped])) {
      if (!this.held.has(b) || this.keysTapped.has(b)) {
        this.queue.push(b);
        this.repeatTimers.set(b, -REPEAT_DELAY_MS);
      } else if (DIRECTIONS.has(b)) {
        let t = (this.repeatTimers.get(b) ?? 0) + dtMs;
        while (t >= REPEAT_INTERVAL_MS) {
          this.queue.push(b);
          t -= REPEAT_INTERVAL_MS;
        }
        this.repeatTimers.set(b, t);
      }
    }
    for (const b of this.held) if (!now.has(b)) this.repeatTimers.delete(b);

    this.held = now;
    this.keysTapped.clear();
  }

  isHeld(b: Button): boolean {
    return this.held.has(b);
  }

  /** Returns and clears the presses (including repeats) collected so far. */
  drain(): Button[] {
    const q = this.queue;
    this.queue = [];
    return q;
  }
}

function readGamepads(): Button[] {
  if (typeof navigator === "undefined" || !navigator.getGamepads) return [];
  const out: Button[] = [];
  for (const pad of navigator.getGamepads()) {
    if (!pad) continue;
    for (const [index, button] of PAD_BUTTONS) {
      if (pad.buttons[index]?.pressed) out.push(button);
    }
    const [ax = 0, ay = 0] = pad.axes;
    if (ax < -STICK_THRESHOLD) out.push("left");
    if (ax > STICK_THRESHOLD) out.push("right");
    if (ay < -STICK_THRESHOLD) out.push("up");
    if (ay > STICK_THRESHOLD) out.push("down");
  }
  return out;
}
