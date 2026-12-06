import type { Forecast, Strike } from "./combat";
import type { DialogueLine, Faction, Pos, Stats } from "./types";

/**
 * Everything a player (or the AI) can ask the engine to do.
 * Actions that take a `path` move the unit first (path[0] = current position;
 * a 1-tile path means "stay").
 */
export type Action =
  /** Move and end the unit's turn. */
  | { readonly type: "wait"; readonly unitId: string; readonly path: readonly Pos[] }
  /** Move, equip the weapon in `weaponSlot` (-1 = the siege weapon on the tile), and attack `targetId`. */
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
  /**
   * Move and use the consumable in `slot` (heal, or promote with a Mentor Crest: into
   * `promoteTo`, which is needed when the class has two options). Ends the turn.
   */
  | { readonly type: "use-item"; readonly unitId: string; readonly path: readonly Pos[]; readonly slot: number; readonly promoteTo?: string }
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
  /**
   * Move onto a shop and buy `itemId` with the army's gold: it goes to the unit, or the convoy
   * when the unit's hands are full. The unit may buy more and still act, but no longer move.
   */
  | { readonly type: "buy"; readonly unitId: string; readonly path: readonly Pos[]; readonly itemId: string }
  /** Move onto an unvisited village and visit it. Ends the turn. */
  | { readonly type: "visit"; readonly unitId: string; readonly path: readonly Pos[] }
  /**
   * Move and open the door or chest at `at` with the key in `keySlot`, or with no key
   * (null) for a lock-picking class. Ends the turn.
   */
  | {
      readonly type: "open";
      readonly unitId: string;
      readonly path: readonly Pos[];
      readonly keySlot: number | null;
      readonly at: Pos;
    }
  /** Move and talk to `targetId` (a scripted conversation; may recruit). Ends the turn. */
  | { readonly type: "talk"; readonly unitId: string; readonly path: readonly Pos[]; readonly targetId: string }
  /** Move and pick up an adjacent ally. Ends the turn. */
  | { readonly type: "rescue"; readonly unitId: string; readonly path: readonly Pos[]; readonly targetId: string }
  /** Move and put the carried ally down on `at`. Ends the turn. */
  | { readonly type: "drop"; readonly unitId: string; readonly path: readonly Pos[]; readonly at: Pos }
  /** Move and break the old bridge or cracked wall at `at`, next to the unit, with an axe (4.2). Ends the turn. */
  | { readonly type: "break"; readonly unitId: string; readonly path: readonly Pos[]; readonly at: Pos }
  /** Move onto the seize point and seize it (lords only). */
  | { readonly type: "seize"; readonly unitId: string; readonly path: readonly Pos[] }
  /** Move onto an exit tile and leave the map (escape chapters; thieves). */
  | { readonly type: "escape"; readonly unitId: string; readonly path: readonly Pos[] }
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
      /** Hit, damage and crit for both sides; where each one stood. */
      readonly forecast: Forecast;
      readonly attackerPos: Pos;
      readonly defenderPos: Pos;
    }
  | { readonly type: "healed"; readonly unitId: string; readonly byId: string; readonly amount: number; readonly hpAfter: number }
  | { readonly type: "item-broke"; readonly unitId: string; readonly itemId: string }
  /** A status staff was used on `unitId`; `hit` tells whether it took effect. */
  | { readonly type: "status"; readonly unitId: string; readonly byId: string; readonly status: "sleep"; readonly hit: boolean }
  | { readonly type: "unit-died"; readonly unitId: string }
  /** A fallen player unit's items went to the convoy; `lost` didn't fit (convoy full). */
  | { readonly type: "items-to-convoy"; readonly unitId: string; readonly itemIds: readonly string[]; readonly lost: readonly string[] }
  | {
      readonly type: "exp-gained";
      readonly unitId: string;
      readonly amount: number;
      readonly expBefore: number;
      readonly levelBefore: number;
    }
  | { readonly type: "level-up"; readonly unitId: string; readonly level: number; readonly gains: Stats; readonly stats: Stats }
  | { readonly type: "dialogue"; readonly lines: readonly DialogueLine[] }
  | { readonly type: "item-gained"; readonly unitId: string; readonly itemId: string; readonly toConvoy: boolean }
  /** The army's purse grew by `amount` (a village); `total` is what it holds now. */
  | { readonly type: "gold-gained"; readonly unitId: string; readonly amount: number; readonly total: number }
  /** A unit bought `itemId` at a shop for `price`; the purse now holds `total`. */
  | { readonly type: "item-bought"; readonly unitId: string; readonly itemId: string; readonly price: number; readonly total: number; readonly toConvoy: boolean }
  | { readonly type: "terrain-changed"; readonly at: Pos; readonly terrain: string }
  /** Raiders burned the village at `at`; its reward is lost. */
  | { readonly type: "village-razed"; readonly at: Pos }
  /** A unit changed sides; it now has id `unitId` (it was `fromId`). */
  | { readonly type: "recruited"; readonly unitId: string; readonly fromId: string }
  | {
      readonly type: "promoted";
      readonly unitId: string;
      readonly classFrom: string;
      readonly classTo: string;
      readonly gains: Stats;
      readonly stats: Stats;
    }
  | { readonly type: "stat-boosted"; readonly unitId: string; readonly stat: string; readonly amount: number }
  | { readonly type: "rescued"; readonly unitId: string; readonly targetId: string }
  | { readonly type: "dropped"; readonly unitId: string; readonly targetId: string; readonly at: Pos }
  | { readonly type: "unit-spawned"; readonly unitId: string }
  /** A unit left the map by an exit; a thief takes `stolen` (item ids) with it. */
  | { readonly type: "unit-escaped"; readonly unitId: string; readonly stolen: readonly string[] }
  /** The tide comes in (`rising`) or goes out. */
  | { readonly type: "tide"; readonly rising: boolean }
  /** A unit broke the tile at `at` (4.2); a terrain-changed event follows. */
  | { readonly type: "broke"; readonly unitId: string; readonly at: Pos }
  /** The tile at `at` caught fire (4.2); a terrain-changed event follows. */
  | { readonly type: "ignited"; readonly at: Pos }
  /** A unit standing in fire lost `amount` HP (4.2). */
  | { readonly type: "burned"; readonly unitId: string; readonly amount: number; readonly hpAfter: number }
  /** Night falls, or day breaks (4.2). */
  | { readonly type: "daylight"; readonly night: boolean }
  /** A sandstorm blows in, or dies down. */
  | { readonly type: "storm"; readonly blowing: boolean }
  /** A thief took `itemId` from a chest. */
  | { readonly type: "item-stolen"; readonly unitId: string; readonly itemId: string }
  | { readonly type: "phase-started"; readonly phase: Faction; readonly turn: number }
  | { readonly type: "battle-ended"; readonly outcome: "victory" | "defeat" };
