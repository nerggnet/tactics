// On-screen controls for touch screens: a D-pad, A/B, L/R and Start/Select drawn as an
// HTML overlay. They press the same buttons as the keyboard and gamepads, so every scene
// works unchanged (including key repeat and holding B to fast-forward).
//
// Portrait: the game sits at the top and the controls fill the space below it.
// Landscape: the controls run down both sides of the game.

import type { Button, Input } from "./input";
import type { TouchMode } from "./settings";

/** Space the controls need beside (landscape) or below (portrait) the game, in CSS pixels. */
export const SIDE_WIDTH = 150;
export const PANEL_HEIGHT = 250;

const STYLE = `
.touch { position: fixed; inset: 0; pointer-events: none; user-select: none; -webkit-user-select: none;
  -webkit-touch-callout: none; touch-action: none; font: bold 13px monospace; z-index: 10; }
.touch.hidden { display: none; }
.touch .side { position: absolute; display: flex; flex-direction: column; align-items: center; gap: 10px;
  pointer-events: none; }
.touch .row { display: flex; gap: 10px; align-items: center; }
.touch .btn { pointer-events: auto; display: grid; place-items: center; color: #e8ecff;
  background: rgba(40, 56, 120, 0.55); border: 2px solid rgba(200, 212, 255, 0.55); box-sizing: border-box;
  touch-action: none; }
.touch .btn.down { background: rgba(240, 196, 60, 0.75); color: #1c1424; }
.touch .round { width: 64px; height: 64px; border-radius: 50%; font-size: 20px; }
.touch .pill { width: 72px; height: 32px; border-radius: 16px; }
.touch .small { width: 64px; height: 26px; border-radius: 13px; font-size: 10px; }
.touch .ab { position: relative; width: 140px; height: 120px; }
.touch .ab .a { position: absolute; right: 0; top: 0; }
.touch .ab .b { position: absolute; left: 0; bottom: 0; }
.touch .dpad { pointer-events: auto; position: relative; width: 140px; height: 140px; touch-action: none; }
.touch .dpad div { position: absolute; background: rgba(40, 56, 120, 0.55); border: 2px solid rgba(200, 212, 255, 0.55);
  box-sizing: border-box; }
.touch .dpad .h { left: 0; top: 47px; width: 140px; height: 46px; border-radius: 8px; }
.touch .dpad .v { left: 47px; top: 0; width: 46px; height: 140px; border-radius: 8px; }
.touch .dpad .hub { left: 49px; top: 49px; width: 42px; height: 42px; border: none; }
.touch .dpad .arrow { border: none; background: none; width: 0; height: 0; }
.touch .dpad .arrow.on { filter: drop-shadow(0 0 4px #f0c43c); }
.touch .dpad .up { left: 60px; top: 12px; border-left: 10px solid transparent; border-right: 10px solid transparent; border-bottom: 14px solid #e8ecff; }
.touch .dpad .down { left: 60px; bottom: 12px; border-left: 10px solid transparent; border-right: 10px solid transparent; border-top: 14px solid #e8ecff; }
.touch .dpad .left { top: 60px; left: 12px; border-top: 10px solid transparent; border-bottom: 10px solid transparent; border-right: 14px solid #e8ecff; }
.touch .dpad .right { top: 60px; right: 12px; border-top: 10px solid transparent; border-bottom: 10px solid transparent; border-left: 14px solid #e8ecff; }
.touch .dpad .arrow.on.up { border-bottom-color: #f0c43c; }
.touch .dpad .arrow.on.down { border-top-color: #f0c43c; }
.touch .dpad .arrow.on.left { border-right-color: #f0c43c; }
.touch .dpad .arrow.on.right { border-left-color: #f0c43c; }

/* Landscape: a column on each side, shoulder buttons at the top, pads at the bottom. */
.touch.landscape .side { top: calc(12px + env(safe-area-inset-top)); bottom: calc(14px + env(safe-area-inset-bottom));
  width: ${SIDE_WIDTH}px; justify-content: space-between; }
.touch.landscape .left { left: env(safe-area-inset-left); }
.touch.landscape .right { right: env(safe-area-inset-right); }
.touch.landscape .spacer { flex: 1; }

/* Portrait: both halves share a panel under the game. */
.touch.portrait .side { bottom: calc(16px + env(safe-area-inset-bottom)); height: ${PANEL_HEIGHT - 30}px; width: 50%;
  justify-content: space-between; }
.touch.portrait .left { left: 0; }
.touch.portrait .right { right: 0; }
.touch.portrait .spacer { display: none; }
`;

const DIRECTIONS: readonly Button[] = ["up", "down", "left", "right"];

export class TouchControls {
  private readonly root = document.createElement("div");
  private readonly buttons = new Map<Button, HTMLElement>();
  private mode: TouchMode = "auto";
  /** Whether this device has touched the screen (or reports a coarse pointer). */
  private touchSeen: boolean;
  private dpadDir: Button | null = null;

  constructor(
    private readonly input: Input,
    /** Called when the controls appear, disappear or the orientation changes. */
    private readonly onLayout: () => void,
  ) {
    this.touchSeen = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    const style = document.createElement("style");
    style.textContent = STYLE;
    document.head.appendChild(style);

    this.root.className = "touch";
    const left = this.side("left", [this.row([this.button("l", "L", "pill"), this.button("select", "SELECT", "small")]), this.spacer(), this.dpad()]);
    const right = this.side("right", [this.row([this.button("start", "START", "small"), this.button("r", "R", "pill")]), this.spacer(), this.abPad()]);
    this.root.append(left, right);
    document.body.appendChild(this.root);

    window.addEventListener("touchstart", () => {
      if (!this.touchSeen) {
        this.touchSeen = true;
        this.refresh();
      }
    }, { passive: true });
    window.addEventListener("resize", () => this.refresh());
    this.refresh();
  }

  /** Whether the controls are on screen. */
  get visible(): boolean {
    return this.mode === "on" || (this.mode === "auto" && this.touchSeen);
  }

  /** "portrait" or "landscape", from the window's shape. */
  get orientation(): "portrait" | "landscape" {
    return window.innerHeight > window.innerWidth ? "portrait" : "landscape";
  }

  setMode(mode: TouchMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.refresh();
  }

  private refresh(): void {
    this.root.className = `touch ${this.orientation}${this.visible ? "" : " hidden"}`;
    if (!this.visible) for (const b of this.buttons.keys()) this.setDown(b, false);
    this.onLayout();
  }

  private side(which: "left" | "right", children: HTMLElement[]): HTMLElement {
    const el = document.createElement("div");
    el.className = `side ${which}`;
    el.append(...children);
    return el;
  }

  private row(children: HTMLElement[]): HTMLElement {
    const el = document.createElement("div");
    el.className = "row";
    el.append(...children);
    return el;
  }

  private spacer(): HTMLElement {
    const el = document.createElement("div");
    el.className = "spacer";
    return el;
  }

  private button(b: Button, label: string, shape: string): HTMLElement {
    const el = document.createElement("div");
    el.className = `btn ${shape} ${b}`;
    el.textContent = label;
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      this.setDown(b, true);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) el.addEventListener(type, () => this.setDown(b, false));
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    this.buttons.set(b, el);
    return el;
  }

  private abPad(): HTMLElement {
    const el = document.createElement("div");
    el.className = "ab";
    el.append(this.button("b", "B", "round"), this.button("a", "A", "round"));
    return el;
  }

  /** A D-pad: the direction follows the finger (dominant axis), so sliding changes it. */
  private dpad(): HTMLElement {
    const el = document.createElement("div");
    el.className = "dpad";
    for (const cls of ["h", "v", "hub"]) {
      const part = document.createElement("div");
      part.className = cls;
      el.appendChild(part);
    }
    for (const d of DIRECTIONS) {
      const arrow = document.createElement("div");
      arrow.className = `arrow ${d}`;
      el.appendChild(arrow);
      this.buttons.set(d, arrow);
    }
    const track = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const dir: Button | null = Math.hypot(dx, dy) < 12 ? null : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
      if (dir === this.dpadDir) return;
      if (this.dpadDir) this.setDown(this.dpadDir, false);
      this.dpadDir = dir;
      if (dir) this.setDown(dir, true);
    };
    const end = () => {
      if (this.dpadDir) this.setDown(this.dpadDir, false);
      this.dpadDir = null;
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      track(e);
    });
    el.addEventListener("pointermove", (e) => {
      if (el.hasPointerCapture(e.pointerId)) track(e);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) el.addEventListener(type, end);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    return el;
  }

  private setDown(b: Button, down: boolean): void {
    const el = this.buttons.get(b);
    const was = el?.classList.contains(DIRECTIONS.includes(b) ? "on" : "down") ?? false;
    if (down === was) return;
    el?.classList.toggle(DIRECTIONS.includes(b) ? "on" : "down", down);
    if (down) {
      this.input.press(b);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(8);
    } else {
      this.input.release(b);
    }
  }
}
