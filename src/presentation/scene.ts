import type { Container } from "pixi.js";
import type { Button } from "./input";

/** One screen of the game (title, dialogue, battle, …). The Game shows one at a time. */
export interface Scene {
  readonly root: Container;
  /** `held` tells whether a button is currently held down (e.g. B to fast-forward). */
  update(dtMs: number, buttons: readonly Button[], held: (b: Button) => boolean): void;
  /** A tap or click at (x, y) in screen pixels (0–240, 0–160). Without it a tap counts as A in dialogue. */
  tap?(x: number, y: number): void;
  /** A drag by (dx, dy) screen pixels since the last call (e.g. to scroll the map). */
  drag?(dx: number, dy: number): void;
  /** Scenes that play their own input sounds; others get generic menu blips. */
  readonly ownsSounds?: boolean;
}
