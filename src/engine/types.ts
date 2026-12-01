// Core data types for the engine. Everything here is plain, serializable data.

export type Pos = { readonly x: number; readonly y: number };

export type Faction = "player" | "enemy" | "ally";

export const MOVE_TYPES = ["foot", "armor", "horse", "flier"] as const;
export type MoveType = (typeof MOVE_TYPES)[number];

export const WEAPON_TYPES = ["sword", "lance", "axe", "bow", "anima", "light", "dark"] as const;
export type WeaponType = (typeof WEAPON_TYPES)[number];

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
  readonly weaponTypes: readonly WeaponType[];
  /** Level-1 stats for generic (enemy) units of this class. */
  readonly baseStats: Stats;
  /** Growth rates in % used to level up generic units. */
  readonly growths: Stats;
};

/** Items are weapons only for now; consumables arrive in Milestone 4. */
export type ItemDef = {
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
  /** Move types this weapon is effective against (triple might). */
  readonly effective?: readonly MoveType[];
};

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
  readonly pos: Pos;
  readonly hp: number;
  readonly stats: Stats;
  /** Up to 5 items; the first usable weapon is the equipped one. */
  readonly inventory: readonly ItemStack[];
  readonly hasActed: boolean;
  /** Losing a lord means Game Over. */
  readonly isLord?: boolean;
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
};
