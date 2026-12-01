import { Container, Graphics } from "pixi.js";
import type { Pos } from "../engine/types";
import { PALETTE, TILE } from "./theme";

const SLIDE_PX_PER_MS = 0.35;
const PULSE_MS = 280;

/** The map cursor: four corner brackets that slide between tiles and pulse gently. */
export class Cursor extends Container {
  private readonly gfx = new Graphics();
  private _tile: Pos = { x: 0, y: 0 };
  private px = 0;
  private py = 0;
  private pulseTimer = 0;
  private expanded = false;

  constructor() {
    super();
    this.addChild(this.gfx);
    this.draw();
  }

  get tile(): Pos {
    return this._tile;
  }

  setTile(tile: Pos, instant = false): void {
    this._tile = tile;
    if (instant) {
      this.px = tile.x * TILE;
      this.py = tile.y * TILE;
      this.position.set(this.px, this.py);
    }
  }

  update(dtMs: number): void {
    const step = SLIDE_PX_PER_MS * dtMs;
    this.px = approach(this.px, this._tile.x * TILE, step);
    this.py = approach(this.py, this._tile.y * TILE, step);
    this.position.set(Math.round(this.px), Math.round(this.py));

    this.pulseTimer += dtMs;
    if (this.pulseTimer >= PULSE_MS) {
      this.pulseTimer %= PULSE_MS;
      this.expanded = !this.expanded;
      this.draw();
    }
  }

  private draw(): void {
    const o = this.expanded ? 2 : 1; // how far the brackets sit outside the tile
    const len = 5;
    const t = 2;
    const g = this.gfx.clear();
    const lo = -o;
    const hi = TILE + o;
    const corners: Array<[number, number, number, number]> = [
      [lo, lo, 1, 1],
      [hi, lo, -1, 1],
      [lo, hi, 1, -1],
      [hi, hi, -1, -1],
    ];
    for (const color of [PALETTE.cursorShadow, PALETTE.cursor]) {
      const shift = color === PALETTE.cursorShadow ? 1 : 0;
      for (const [cx, cy, dx, dy] of corners) {
        const x = cx + shift;
        const y = cy + shift;
        g.rect(dx > 0 ? x : x - len, dy > 0 ? y : y - t, len, t).fill(color);
        g.rect(dx > 0 ? x : x - t, dy > 0 ? y : y - len, t, len).fill(color);
      }
    }
  }
}

function approach(current: number, target: number, step: number): number {
  if (Math.abs(target - current) <= step) return target;
  return current + Math.sign(target - current) * step;
}
