// Core data types for the engine. Everything here is plain, serializable data.

export type Pos = { readonly x: number; readonly y: number };

export type Faction = "player" | "enemy" | "ally";

export const MOVE_TYPES = ["foot", "armor", "horse", "flier"] as const;
export type MoveType = (typeof MOVE_TYPES)[number];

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
};

/** All static content the engine needs to evaluate rules. */
export type GameData = {
  readonly terrain: Readonly<Record<string, TerrainDef>>;
  readonly classes: Readonly<Record<string, ClassDef>>;
};

// ---------------------------------------------------------------------------
// Dynamic state
// ---------------------------------------------------------------------------

export type UnitState = {
  readonly id: string;
  readonly name: string;
  readonly classId: string;
  readonly faction: Faction;
  readonly pos: Pos;
  readonly hp: number;
  readonly stats: Stats;
  readonly hasActed: boolean;
};

export type MapState = {
  readonly width: number;
  readonly height: number;
  /** Terrain ids, row-major: index = y * width + x. */
  readonly terrain: readonly string[];
};

export type GameState = {
  readonly map: MapState;
  /** Living units, in a stable order (used for deterministic tie-breaking). */
  readonly units: readonly UnitState[];
  readonly turn: number;
  readonly phase: Faction;
};
