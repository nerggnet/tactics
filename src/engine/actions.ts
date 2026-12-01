import type { Strike } from "./combat";
import type { Faction, Pos, Stats } from "./types";

/**
 * Everything a player (or the AI) can ask the engine to do.
 * Actions that take a `path` move the unit first (path[0] = current position;
 * a 1-tile path means "stay").
 */
export type Action =
  /** Move and end the unit's turn. */
  | { readonly type: "wait"; readonly unitId: string; readonly path: readonly Pos[] }
  /** Move, equip the weapon in `weaponSlot`, and attack `targetId`. */
  | {
      readonly type: "attack";
      readonly unitId: string;
      readonly path: readonly Pos[];
      readonly weaponSlot: number;
      readonly targetId: string;
    }
  /** Move and use the staff in `slot` on an ally. Ends the turn. */
  | {
      readonly type: "staff";
      readonly unitId: string;
      readonly path: readonly Pos[];
      readonly slot: number;
      readonly targetId: string;
    }
  /** Move and use the consumable in `slot`. Ends the turn. */
  | { readonly type: "use-item"; readonly unitId: string; readonly path: readonly Pos[]; readonly slot: number }
  /** Make the weapon in `slot` the equipped one. Does not end the turn. */
  | { readonly type: "equip"; readonly unitId: string; readonly slot: number }
  /** Throw away the item in `slot`. Does not end the turn. */
  | { readonly type: "discard"; readonly unitId: string; readonly slot: number }
  /**
   * Move and exchange items with an adjacent ally. `keep` indexes into
   * [...unit.inventory, ...target.inventory] and lists, in order, what the unit
   * ends up holding; the target gets the rest. The unit may still act afterwards,
   * but no longer move.
   */
  | {
      readonly type: "trade";
      readonly unitId: string;
      readonly path: readonly Pos[];
      readonly targetId: string;
      readonly keep: readonly number[];
    }
  /** Like trade, but with the convoy: `keep` indexes into [...unit.inventory, ...convoy]. */
  | { readonly type: "supply"; readonly unitId: string; readonly path: readonly Pos[]; readonly keep: readonly number[] }
  /** Move onto the seize point and seize it (lords only). */
  | { readonly type: "seize"; readonly unitId: string; readonly path: readonly Pos[] }
  /** End the current faction's phase. */
  | { readonly type: "end-phase" };

/** Semantic results of an action, for the presentation layer to animate. */
export type GameEvent =
  | { readonly type: "unit-moved"; readonly unitId: string; readonly path: readonly Pos[] }
  | { readonly type: "unit-waited"; readonly unitId: string }
  | {
      readonly type: "combat";
      readonly attackerId: string;
      readonly defenderId: string;
      /** HP of both sides before the first strike. */
      readonly attackerHp: number;
      readonly defenderHp: number;
      readonly strikes: readonly Strike[];
    }
  | { readonly type: "healed"; readonly unitId: string; readonly byId: string; readonly amount: number; readonly hpAfter: number }
  | { readonly type: "item-broke"; readonly unitId: string; readonly itemId: string }
  | { readonly type: "unit-died"; readonly unitId: string }
  | {
      readonly type: "exp-gained";
      readonly unitId: string;
      readonly amount: number;
      readonly expBefore: number;
      readonly levelBefore: number;
    }
  | { readonly type: "level-up"; readonly unitId: string; readonly level: number; readonly gains: Stats; readonly stats: Stats }
  | { readonly type: "phase-started"; readonly phase: Faction; readonly turn: number }
  | { readonly type: "battle-ended"; readonly outcome: "victory" | "defeat" };
