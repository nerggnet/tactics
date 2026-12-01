// Core data types for the engine. Everything here is plain, serializable data.

export type Pos = { readonly x: number; readonly y: number };

export type Faction = "player" | "enemy" | "ally";

export const MOVE_TYPES = ["foot", "armor", "horse", "flier"] as const;
export type MoveType = (typeof MOVE_TYPES)[number];

export const WEAPON_TYPES = ["sword", "lance", "axe", "bow", "anima", "light", "dark"] as const;
export type WeaponType = (typeof WEAPON_TYPES)[number];

/** Everything a unit can have a weapon rank in. */
export const RANK_TYPES = [...WEAPON_TYPES, "staff"] as const;
export type RankType = (typeof RANK_TYPES)[number];

export const RANKS = ["E", "D", "C", "B", "A", "S"] as const;
export type Rank = (typeof RANKS)[number];

/** Weapon experience needed for each rank (GBA values). */
export const RANK_THRESHOLDS: Readonly<Record<Rank, number>> = { E: 1, D: 31, C: 71, B: 121, A: 181, S: 251 };

export type Stats = {
  readonly hp: number; // max HP
  readonly str: number;
  readonly mag: number;
  readonly skl: number;
  readonly spd: number;
  readonly lck: number;
  readonly def: number;
  readonly res: number;
  readonly con: number;
};

// ---------------------------------------------------------------------------
// Static content (definitions)
// ---------------------------------------------------------------------------

export type TerrainDef = {
  readonly id: string;
  readonly name: string;
  readonly avoid: number;
  readonly def: number;
  /** Movement cost per move type; null = impassable. */
  readonly moveCost: Readonly<Record<MoveType, number | null>>;
};

export type ClassDef = {
  readonly id: string;
  readonly name: string;
  /** Single glyph used by placeholder graphics. */
  readonly letter: string;
  readonly moveType: MoveType;
  readonly mov: number;
  /** Weapon types (and "staff") this class can use. */
  readonly weaponTypes: readonly RankType[];
  /** Level-1 stats for generic (enemy) units of this class. */
  readonly baseStats: Stats;
  /** Growth rates in % used to level up generic units. */
  readonly growths: Stats;
  /** Maximum value of each stat for units of this class. */
  readonly caps: Stats;
};

export type WeaponDef = {
  readonly id: string;
  readonly name: string;
  readonly kind: WeaponType;
  readonly might: number;
  readonly hit: number;
  readonly crit: number;
  readonly weight: number;
  /** Inclusive [min, max] attack range in tiles. */
  readonly range: readonly [number, number];
  readonly uses: number;
  /** Minimum weapon rank needed to wield it. */
  readonly rank: Rank;
  /** Weapon experience gained per combat in which it is used. */
  readonly wexp: number;
  /** Move types this weapon is effective against (triple might). */
  readonly effective?: readonly MoveType[];
};

export type StaffDef = {
  readonly id: string;
  readonly name: string;
  readonly kind: "staff";
  /** HP restored = user's Mag + heal. */
  readonly heal: number;
  readonly range: readonly [number, number];
  readonly uses: number;
  readonly rank: Rank;
  readonly wexp: number;
  /** Character experience for one use. */
  readonly exp: number;
};

export type ConsumableDef = {
  readonly id: string;
  readonly name: string;
  readonly kind: "consumable";
  /** HP restored when used (99 = full). */
  readonly heal: number;
  readonly uses: number;
};

export type ItemDef = WeaponDef | StaffDef | ConsumableDef;

/** All static content the engine needs to evaluate rules. */
export type GameData = {
  readonly terrain: Readonly<Record<string, TerrainDef>>;
  readonly classes: Readonly<Record<string, ClassDef>>;
  readonly items: Readonly<Record<string, ItemDef>>;
};

// ---------------------------------------------------------------------------
// Dynamic state
// ---------------------------------------------------------------------------

export type ItemStack = { readonly itemId: string; readonly uses: number };

/** How a computer-controlled unit behaves. */
export type AiProfile = "aggressive" | "stationary";

export type UnitState = {
  readonly id: string;
  readonly name: string;
  readonly classId: string;
  readonly faction: Faction;
  readonly level: number;
  /** 0–99; reaching 100 levels the unit up. */
  readonly exp: number;
  readonly pos: Pos;
  readonly hp: number;
  readonly stats: Stats;
  /** Up to 5 items; the first usable weapon is the equipped one. */
  readonly inventory: readonly ItemStack[];
  /** Weapon experience per type; compare with RANK_THRESHOLDS. */
  readonly weaponRanks: Readonly<Partial<Record<RankType, number>>>;
  readonly hasActed: boolean;
  /** Moved this turn already (e.g. before trading) and may only act in place. */
  readonly hasMoved: boolean;
  /** Personal growth rates; units without them do not gain experience. */
  readonly growths?: Stats;
  /** Losing a lord means Game Over. */
  readonly isLord?: boolean;
  /** Bosses give bonus experience when defeated. */
  readonly isBoss?: boolean;
  /** Defaults to "aggressive" for computer-controlled units. */
  readonly ai?: AiProfile;
};

export type MapState = {
  readonly width: number;
  readonly height: number;
  /** Terrain ids, row-major: index = y * width + x. */
  readonly terrain: readonly string[];
};

export type Objective =
  /** Defeat every enemy. */
  | { readonly type: "rout" }
  /** A lord ends their move on `at` and chooses Seize. */
  | { readonly type: "seize"; readonly at: Pos }
  /** Win when enemy phase of turn `turns` ends with the lord alive. */
  | { readonly type: "survive"; readonly turns: number };

export type Outcome = "ongoing" | "victory" | "defeat";

export type GameState = {
  readonly map: MapState;
  /** Living units, in a stable order (used for deterministic tie-breaking). */
  readonly units: readonly UnitState[];
  readonly turn: number;
  readonly phase: Faction;
  readonly objective: Objective;
  readonly outcome: Outcome;
  /** Seeded PRNG state; every random roll advances it. */
  readonly rng: number;
  /** Shared item storage, reached through the lord's Supply command. */
  readonly convoy: readonly ItemStack[];
};
