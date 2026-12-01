import type { Container } from "pixi.js";
import type { Button } from "./input";

/** One screen of the game (title, dialogue, battle, …). The Game shows one at a time. */
export interface Scene {
  readonly root: Container;
  update(dtMs: number, buttons: readonly Button[]): void;
}
