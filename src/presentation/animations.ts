// Small, sequential animations used to play back engine events on the map.
// Each Anim is updated every frame until it reports that it's finished.

import type { Container, Text } from "pixi.js";
import type { Strike } from "../engine/combat";
import type { Pos } from "../engine/types";
import type { Button } from "./input";
import type { UnitSprite } from "./sprites";
import * as strings from "./strings";
import { PALETTE, SCREEN_W, TILE } from "./theme";
import { label } from "./ui";

export interface Anim {
  /** Advances the animation; returns true once it has finished. */
  update(dtMs: number): boolean;
  /** Interactive animations (e.g. dialogue) receive button presses during playback. */
  handle?(button: Button): void;
}

export const MOVE_MS_PER_TILE = 70;

export class Delay implements Anim {
  constructor(private remaining: number) {}
  update(dtMs: number): boolean {
    this.remaining -= dtMs;
    return this.remaining <= 0;
  }
}

/** Runs a side effect once (e.g. show/hide a panel) and finishes immediately. */
export class Call implements Anim {
  constructor(private readonly fn: () => void) {}
  update(): boolean {
    this.fn();
    return true;
  }
}

/** Slides a sprite along a tile path. */
export class MoveAlong implements Anim {
  private elapsed = 0;
  constructor(
    private readonly sprite: Container,
    private readonly path: readonly Pos[],
  ) {}

  update(dtMs: number): boolean {
    this.elapsed += dtMs;
    const steps = this.path.length - 1;
    const t = Math.min(this.elapsed / MOVE_MS_PER_TILE, steps);
    const i = Math.floor(t);
    const from = this.path[i]!;
    const to = this.path[Math.min(i + 1, steps)]!;
    const f = t - i;
    this.sprite.position.set(
      Math.round((from.x + (to.x - from.x) * f) * TILE),
      Math.round((from.y + (to.y - from.y) * f) * TILE),
    );
    return t >= steps;
  }
}

const LUNGE_MS = 90;
const RETURN_MS = 180;
const STRIKE_MS = 520;
const FLASH_MS = 160;
const SHAKE_MS = 140;

/**
 * Places a popup (anchored at its bottom centre) at x, y on the map, but never past the edge
 * of the screen: near the top it stays just inside instead of rising out of view.
 */
function placeOnScreen(text: Text, x: number, y: number): void {
  text.position.set(x, y);
  if (!text.parent) return;
  const at = text.parent.toGlobal({ x, y });
  const half = text.width / 2;
  const dx = Math.max(0, half + 1 - at.x) - Math.max(0, at.x + half + 1 - SCREEN_W);
  const dy = Math.max(0, text.height + 1 - at.y);
  text.position.set(x + dx, y + dy);
}

/** One strike: the striker lunges, the target flashes/shakes, a damage popup floats up. */
export class StrikeAnim implements Anim {
  private elapsed = 0;
  private impacted = false;
  private home: { a: Pos; d: Pos } | null = null;
  private popups: Array<{ text: Text; at: Pos }> = [];

  constructor(
    private readonly striker: UnitSprite,
    private readonly target: UnitSprite,
    private readonly strike: Strike,
    private readonly fxLayer: Container,
    private readonly onImpact: () => void,
  ) {}

  update(dtMs: number): boolean {
    this.home ??= { a: { x: this.striker.x, y: this.striker.y }, d: { x: this.target.x, y: this.target.y } };
    const { a, d } = this.home;
    this.elapsed += dtMs;
    const t = this.elapsed;

    // Striker lunge toward the target and back.
    const reach = this.strike.crit ? 8 : 5;
    const dx = Math.sign(d.x - a.x);
    const dy = Math.sign(d.y - a.y);
    const lunge = t < LUNGE_MS ? t / LUNGE_MS : t < RETURN_MS ? 1 - (t - LUNGE_MS) / (RETURN_MS - LUNGE_MS) : 0;
    this.striker.position.set(Math.round(a.x + dx * reach * lunge), Math.round(a.y + dy * reach * lunge));

    if (!this.impacted && t >= LUNGE_MS) {
      this.impacted = true;
      this.onImpact();
      const s = this.strike;
      const text = !s.hit ? strings.t("battle.miss") : s.crit ? strings.t("battle.crit", { n: s.damage }) : String(s.damage);
      const color = !s.hit ? PALETTE.textDim : s.crit ? PALETTE.crit : PALETTE.text;
      this.addPopup(text, color, s.crit ? 12 : 11, d);
      if (s.weaponBroke) this.addPopup(strings.t("battle.broke"), PALETTE.disadvantage, 9, a);
    }

    if (this.impacted) {
      const since = t - LUNGE_MS;
      if (this.strike.hit) {
        this.target.flash = Math.max(0, 1 - since / FLASH_MS) * 0.8;
        const shake = since < SHAKE_MS ? (Math.floor(since / 35) % 2 === 0 ? 1 : -1) * (this.strike.crit ? 2 : 1) : 0;
        this.target.position.set(d.x + shake, d.y);
      }
      for (const p of this.popups) {
        placeOnScreen(p.text, p.at.x + TILE / 2, p.at.y - 2 - Math.min(8, since / 30));
        p.text.alpha = since > 300 ? Math.max(0, 1 - (since - 300) / 150) : 1;
      }
    }

    if (t >= STRIKE_MS) {
      this.striker.position.set(a.x, a.y);
      this.target.position.set(d.x, d.y);
      this.target.flash = 0;
      for (const p of this.popups) p.text.destroy();
      return true;
    }
    return false;
  }

  private addPopup(text: string, color: number, size: number, at: Pos): void {
    const popup = label(text, { size, bold: true, color });
    popup.style.stroke = { color: 0x000000, width: 3 };
    popup.anchor.set(0.5, 1);
    this.fxLayer.addChild(popup);
    placeOnScreen(popup, at.x + TILE / 2, at.y - 2);
    this.popups.push({ text: popup, at });
  }
}

/** Fades a defeated unit out. */
export class FadeOut implements Anim {
  private elapsed = 0;
  constructor(
    private readonly sprite: Container,
    private readonly ms = 450,
  ) {}
  update(dtMs: number): boolean {
    this.elapsed += dtMs;
    this.sprite.alpha = Math.max(0, 1 - this.elapsed / this.ms);
    return this.elapsed >= this.ms;
  }
}

/** Calls `fn(t)` with t going 0 → 1 over `ms`. */
export class Tween implements Anim {
  private elapsed = 0;
  constructor(
    private readonly ms: number,
    private readonly fn: (t: number) => void,
  ) {}
  update(dtMs: number): boolean {
    this.elapsed += dtMs;
    const t = Math.min(1, this.elapsed / this.ms);
    this.fn(t);
    return t >= 1;
  }
}

/** A short text that rises and fades above a tile (heal amounts, broken items). */
export class Popup implements Anim {
  private elapsed = 0;
  private text: Text | null = null;
  constructor(
    private readonly fxLayer: Container,
    private readonly message: string,
    private readonly color: number,
    private readonly at: Pos,
    private readonly ms = 700,
  ) {}
  update(dtMs: number): boolean {
    if (!this.text) {
      this.text = label(this.message, { size: 11, bold: true, color: this.color });
      this.text.style.stroke = { color: 0x000000, width: 3 };
      this.text.anchor.set(0.5, 1);
      this.fxLayer.addChild(this.text);
    }
    this.elapsed += dtMs;
    const t = Math.min(1, this.elapsed / this.ms);
    placeOnScreen(this.text, this.at.x * TILE + TILE / 2, this.at.y * TILE - 2 - t * 8);
    this.text.alpha = t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
    if (t >= 1) {
      this.text.destroy();
      return true;
    }
    return false;
  }
}
