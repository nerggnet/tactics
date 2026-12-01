// The battle camera: follows the cursor with a margin, glides at a fixed speed, and can
// be dragged (touch/mouse), after which it stays put until the cursor moves by button.

import type { Container } from "pixi.js";
import type { Pos } from "../../engine/types";
import { SCREEN_H, SCREEN_W, TILE } from "../theme";

const MARGIN_TILES = 2;
const PX_PER_MS = 0.4;

type MapSize = { readonly width: number; readonly height: number };

export class Camera {
  /** Where the view is (top-left, in map pixels). */
  pos = { x: 0, y: 0 };
  /** Where it is heading. */
  target = { x: 0, y: 0 };
  /** Dragged by the player: don't follow the cursor until a button moves it. */
  panned = false;

  constructor(private readonly world: Container) {}

  /** The target that keeps `cursor` at least two tiles inside the screen (maps smaller than the screen are centred). */
  private targetFor(cursor: Pos, map: MapSize): { x: number; y: number } {
    const margin = MARGIN_TILES * TILE;
    const axis = (cursorPx: number, cam: number, view: number, mapPx: number) => {
      if (mapPx <= view) return Math.floor((mapPx - view) / 2);
      let c = cam;
      if (cursorPx - c < margin) c = cursorPx - margin;
      if (cursorPx + TILE - c > view - margin) c = cursorPx + TILE - view + margin;
      return Math.max(0, Math.min(mapPx - view, c));
    };
    return {
      x: axis(cursor.x * TILE, this.target.x, SCREEN_W, map.width * TILE),
      y: axis(cursor.y * TILE, this.target.y, SCREEN_H, map.height * TILE),
    };
  }

  /** Jumps straight to where the cursor needs the view. */
  snap(cursor: Pos, map: MapSize): void {
    this.target = this.targetFor(cursor, map);
    this.pos = { ...this.target };
    this.apply();
  }

  /** Glides toward the cursor (unless the map was dragged and `keepPan` allows staying). */
  follow(cursor: Pos, map: MapSize, dtMs: number, keepPan: boolean): void {
    if (this.panned && !keepPan) this.panned = false;
    if (!this.panned) this.target = this.targetFor(cursor, map);
    const step = PX_PER_MS * dtMs;
    const approach = (c: number, t: number) => (Math.abs(t - c) <= step ? t : c + Math.sign(t - c) * step);
    this.pos = { x: approach(this.pos.x, this.target.x), y: approach(this.pos.y, this.target.y) };
    this.apply();
  }

  /** Drags the view by (dx, dy) screen pixels, within the map. */
  pan(dx: number, dy: number, map: MapSize): void {
    const clamp = (v: number, view: number, mapPx: number) => (mapPx <= view ? Math.floor((mapPx - view) / 2) : Math.max(0, Math.min(mapPx - view, v)));
    this.target = { x: clamp(this.target.x - dx, SCREEN_W, map.width * TILE), y: clamp(this.target.y - dy, SCREEN_H, map.height * TILE) };
    this.pos = { ...this.target };
    this.panned = true;
    this.apply();
  }

  /** The map tile under screen position (x, y), if inside the map. */
  tileAt(x: number, y: number, map: MapSize): Pos | null {
    const tx = Math.floor((x + this.pos.x) / TILE);
    const ty = Math.floor((y + this.pos.y) / TILE);
    return tx >= 0 && ty >= 0 && tx < map.width && ty < map.height ? { x: tx, y: ty } : null;
  }

  /** Whether a tile is on the left half of the screen (HUD windows go on the other side). */
  onLeft(p: Pos, heading = false): boolean {
    return p.x * TILE - (heading ? this.target.x : this.pos.x) < SCREEN_W / 2;
  }

  /** A tile's vertical position on screen, 0 (top) to 1 (bottom). */
  screenY(p: Pos): number {
    return (p.y * TILE - this.pos.y + TILE / 2) / SCREEN_H;
  }

  private apply(): void {
    this.world.position.set(-Math.round(this.pos.x), -Math.round(this.pos.y));
  }
}
