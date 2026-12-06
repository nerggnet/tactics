// The battle scene's modes (what the player is doing right now) and shared constants.

import type { Action } from "../../engine/actions";
import type { MoveRange } from "../../engine/movement";
import type { Advice } from "../../engine/tactician";
import type { Threat } from "../../engine/threat";
import type { Faction, GameState, Pos, UnitState } from "../../engine/types";
import type { Anim } from "../animations";
import type { Sfx } from "../audio";
import type { Button } from "../input";
import type { TransferSession } from "../transfer";
import type { Menu } from "../ui";
import type { ActionId } from "./options";

/**
 * A unit's tentative move, carried through the action menus. After a trade or
 * supply the move is committed and `locked`: the unit may still act, but not move.
 */
export type PendingMove = { unit: UnitState; range: MoveRange; threat: Threat; path: Pos[]; locked: boolean };

/** Where a pending move ends (the last tile of its path). */
export const destination = (move: PendingMove): Pos => move.path[move.path.length - 1]!;

/** A weapon or staff slot and the units it can target from the destination. */
export type TargetOption = { readonly slot: number; readonly targets: readonly UnitState[] };

export type Mode =
  | { kind: "title"; remaining: number }
  | { kind: "banner"; remaining: number; phase: Faction }
  | { kind: "browse" }
  | { kind: "move-select"; move: PendingMove }
  /** `actions`: what each option of the menu does, in order. */
  | { kind: "action-menu"; move: PendingMove; menu: Menu; actions: readonly ActionId[] }
  | { kind: "weapon-menu"; move: PendingMove; menu: Menu; options: readonly TargetOption[] }
  | { kind: "target-select"; move: PendingMove; option: TargetOption; index: number; viaWeaponMenu: boolean }
  | { kind: "staff-menu"; move: PendingMove; menu: Menu; options: readonly TargetOption[] }
  | { kind: "staff-select"; move: PendingMove; option: TargetOption; index: number; viaStaffMenu: boolean }
  | { kind: "item-menu"; move: PendingMove; menu: Menu }
  | { kind: "shop-menu"; move: PendingMove; menu: Menu; items: readonly string[]; affordable: readonly boolean[] }
  | { kind: "item-action"; move: PendingMove; slot: number; menu: Menu; actions: readonly ItemActionId[]; enabled: readonly boolean[] }
  | { kind: "trade-select"; move: PendingMove; partners: readonly UnitState[]; index: number }
  | { kind: "transfer"; move: PendingMove; session: TransferSession; partnerId: string | null }
  /** Choose one of several tiles (talk partner, rescue target, drop tile, door/chest). */
  | { kind: "pick"; move: PendingMove; tiles: readonly Pos[]; index: number; onPick: (p: Pos) => void }
  | { kind: "map-menu"; menu: Menu; choices: readonly MapMenuChoice[] }
  /** The tactician's advice for `unitId` (4.1): shown on the map; A does it. */
  | { kind: "advice"; unitId: string; advice: Advice; text: string }
  /** A Mentor Crest on a class with two promotions: which class (`options`, as listed). */
  | { kind: "promote-menu"; move: PendingMove; slot: number; menu: Menu; options: readonly string[] }
  /** Casual mode: back to the start of one of the last player phases (`targets`, as the menu lists them). */
  | { kind: "rewind-menu"; menu: Menu; targets: readonly GameState[] }
  | { kind: "objective" }
  /** The battle log, `scroll` lines back from the latest. */
  | { kind: "log"; scroll: number }
  | { kind: "stats"; unitIds: readonly string[]; index: number; returnTo: Mode }
  | { kind: "playback"; anims: Anim[]; then: () => void }
  | { kind: "ai"; pending: string[]; delay: number; queued: Action | null }
  | { kind: "ended"; outcome: "victory" | "defeat" };

/** What can be done with an item in the Item menu. */
export type ItemActionId = "use" | "equip" | "discard";

/** The map menu's options (Start), in the order they can appear. */
export type MapMenuChoice = "objective" | "log" | "advice" | "restart" | "quit" | "rewind" | "suspend" | "options" | "end-turn";

export const BANNER_MS = 1100;
/** Casual mode: how many player-phase starts Rewind can go back to. */
export const REWIND_TURNS = 5;
export const TITLE_MS = 1800;
export const AI_FOCUS_MS = 300;
export const AI_GAP_MS = 150;
/** Distance of HUD windows from the screen edge. */
export const SIDE_MARGIN = 3;

export const DIRS: Partial<Record<Button, Pos>> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export const BROWSE: Mode = { kind: "browse" };

/** Modes in which the player only watches (animations, enemy turns, banners). */
export const WATCHING: ReadonlySet<Mode["kind"]> = new Set(["title", "banner", "playback", "ai"]);

/** Modes showing the map with the cursor free to roam. */
export const onMap = (mode: Mode): boolean => mode.kind === "browse" || mode.kind === "move-select";

export function inputSound(b: Button): Sfx {
  if (b === "a" || b === "start") return "select";
  if (b === "b") return "cancel";
  return "cursor";
}
