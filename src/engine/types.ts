// Core data types for the engine. Everything here is plain, serializable data.

export type Pos = { readonly x: number; readonly y: number };

/** A rectangle of tiles: x, y is the top-left tile; w × h tiles. */
export type Rect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

export type Faction = "player" | "enemy" | "ally";

/** pirate: like foot, but can also cross rivers and the sea. */
export const MOVE_TYPES = ["foot", "armor", "horse", "flier", "pirate"] as const;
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
  /** Locked terrain: a door (opened from an adjacent tile) or a chest (opened standing on it). */
  readonly lock?: "door" | "chest";
  /** Terrain that replaces this one once opened. */
  readonly opensTo?: string;
  /** Restores this % of max HP to a unit standing here at the start of its side's phase. */
  readonly heal?: number;
  /** Terrain left behind when raiders raze this tile (villages). */
  readonly razesTo?: string;
  /** Thin ice (3.6): the terrain this tile breaks into once a unit moves off it. */
  readonly cracksTo?: string;
  /** A fixed siege weapon (item id) that units able to use it can fire from this tile. */
  readonly siege?: string;
  /** Burns (4.2): the terrain it becomes when it catches fire (forest → fire). */
  readonly ignitesTo?: string;
  /** Fire (4.2): the terrain left once it burns out (ash). Units standing in it get burned. */
  readonly burnsOutTo?: string;
  /** Breakable (4.2): what a unit with an axe can break it into (an old bridge → the river). */
  readonly breaksTo?: string;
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
  /** 1 = base class, 2 = promoted. */
  readonly tier: 1 | 2;
  /** Classes a Mentor Crest can promote this class to (the player chooses when there are two). */
  readonly promotesTo?: readonly string[];
  /** The class's skill (content/skills.json). */
  readonly skill?: string;
  /** Stat bonuses gained when promoting into this class. */
  readonly promotionGains?: Stats;
  /** Opens doors and chests without a key (set from a skill with `lockpick`). */
  readonly picksLocks?: boolean;
  /** Brigands and pirates: as enemies, they raze villages they reach. */
  readonly razesVillages?: boolean;
  /** How far units of this class see in fog of war (default 3). */
  readonly vision?: number;
  /** Per-terrain movement costs that override the move type's (e.g. nomads on sand). */
  readonly terrainCosts?: Readonly<Record<string, number | null>>;
};

export type WeaponDef = {
  readonly id: string;
  readonly name: string;
  /** Shop price when new; without one it can be neither bought nor sold. */
  readonly price?: number;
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
  /** Brave weapons strike twice in a row whenever the wielder initiates combat. */
  readonly brave?: boolean;
  /** Sets the struck unit's tile alight on a hit (4.2; on maps where fire is on). */
  readonly ignites?: boolean;
};

export type StaffDef = {
  readonly id: string;
  readonly name: string;
  /** Shop price when new; without one it can be neither bought nor sold. */
  readonly price?: number;
  readonly kind: "staff";
  /** Healing staff: HP restored = user's Mag + heal. */
  readonly heal?: number;
  /** Sleep staff: the target sleeps through this many of its own phases (if the spell hits). */
  readonly sleep?: number;
  readonly range: readonly [number, number];
  readonly uses: number;
  readonly rank: Rank;
  readonly wexp: number;
  /** Character experience for one use. */
  readonly exp: number;
};

/** Exactly one effect is set. */
export type ConsumableDef = {
  readonly id: string;
  readonly name: string;
  /** Shop price when new; without one it can be neither bought nor sold. */
  readonly price?: number;
  readonly kind: "consumable";
  readonly uses: number;
  /** HP restored when used (99 = full). */
  readonly heal?: number;
  /** A key: what kind of lock it opens. */
  readonly opens?: readonly ("door" | "chest")[];
  /** A Mentor Crest: promotes a unit of level 10 or more. */
  readonly promotes?: boolean;
  /** A tonic: permanently raises one stat (within the class cap). */
  readonly boost?: { readonly stat: keyof Stats; readonly amount: number };
};

export type ItemDef = WeaponDef | StaffDef | ConsumableDef;

/**
 * A class skill. Always on, never random: flat bonuses, perhaps only in some situations, and
 * a few special rules. Combat effects are part of the forecast (engine/skills.ts).
 */
export type SkillDef = {
  readonly id: string;
  readonly name: string;
  /** One short line for the stat screen. */
  readonly text: string;
  readonly hit?: number;
  readonly avoid?: number;
  readonly crit?: number;
  readonly damage?: number;
  readonly def?: number;
  readonly res?: number;
  /**
   * Only then: when it attacks, when it is attacked, below half HP, or attacking after a move
   * of CHARGE_TILES or more.
   */
  readonly when?: "attacking" | "attacked" | "wounded" | "charge";
  /** Only while standing on one of these terrains. */
  readonly terrain?: readonly string[];
  /** The hit and avoid go to allies within this many tiles instead (not the unit itself). */
  readonly aura?: number;
  /** Enemies never strike it twice for speed. */
  readonly noDouble?: boolean;
  /** Enemies never land critical hits on it. */
  readonly noCrit?: boolean;
  /** No weapon is effective against it. */
  readonly noEffective?: boolean;
  /** Its healing staves restore this much more. */
  readonly heal?: number;
  /** Opens doors and chests without a key. */
  readonly lockpick?: boolean;
};

/** All static content the engine needs to evaluate rules. */
export type GameData = {
  readonly terrain: Readonly<Record<string, TerrainDef>>;
  readonly classes: Readonly<Record<string, ClassDef>>;
  readonly items: Readonly<Record<string, ItemDef>>;
  readonly skills: Readonly<Record<string, SkillDef>>;
};

// ---------------------------------------------------------------------------
// Dynamic state
// ---------------------------------------------------------------------------

/** What the Forge (3.4) added to a weapon: Mt one point a step, Hit and Crit five. */
export type Forge = { readonly might: number; readonly hit: number; readonly crit: number };

export type ItemStack = { readonly itemId: string; readonly uses: number; readonly forge?: Forge };

/** How a computer-controlled unit behaves. */
/**
 * aggressive: always goes for the player. stationary: never moves, attacks what is in reach.
 * zone: waits until a hostile enters `aiZone` (or it is attacked), then aggressive.
 * thief: never fights; opens a chest, then runs for one of its `aiExit` tiles and escapes with it.
 * travel: never fights; walks to one of its `aiExit` tiles and waits there (escorted units).
 * guard: stays within GUARD_REACH of the unit `aiGuard` (its boss), fighting only what comes
 * near; aggressive once that unit is gone.
 */
export type BossTrait = "rally" | "regenerate";

export type AiProfile = "aggressive" | "stationary" | "zone" | "thief" | "travel" | "guard";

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
  /** Trigger area for the "zone" profile. */
  readonly aiZone?: Rect;
  /** A zone unit that has been triggered stays aggressive. */
  readonly aiTriggered?: boolean;
  /** Where a thief escapes from the map, or where a travelling unit is going. */
  readonly aiExit?: readonly Pos[];
  /**
   * A squad (3.2): enemies of the same group advance together. While none of them is hurt,
   * none ends its move much nearer the player than the group's rearmost member.
   */
  readonly aiGroup?: string;
  /** For ai "guard": the unit (usually the boss) it stays near. */
  readonly aiGuard?: string;
  /** Hard: avoids attacks the counter would likely kill it in, unless it can win first. */
  readonly cautious?: boolean;
  /** What a thief took from chests: lost if it escapes, recovered by whoever defeats it. */
  readonly stolen?: readonly ItemStack[];
  /** An enemy (or ally) that uses its class skill, as the player's units do (Hard mode). */
  readonly skilled?: boolean;
  /** A boss trait: Rally (allies within 3 tiles get +10 hit and avoid) or Regenerate (heals a fifth of its HP each phase). */
  readonly trait?: BossTrait;
  /** An ally this unit has rescued and is carrying (off the map while carried). */
  readonly carrying?: UnitState;
  /** Asleep: skips this many more of its own phases and cannot counter-attack. */
  readonly sleep?: number;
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
  | { readonly type: "survive"; readonly turns: number }
  /** Win as soon as the unit `targetId` (usually the boss) falls. */
  | { readonly type: "defeat"; readonly targetId: string }
  /** Keep enemies off the tile `at` until enemy phase of turn `turns` is over. */
  | { readonly type: "defend"; readonly at: Pos; readonly turns: number }
  /** Win as soon as a lord reaches `at` (e.g. boarding a ship). */
  | { readonly type: "arrive"; readonly at: Pos }
  /** Every unit leaves the map from one of the tiles `at`; won when the last one is out (the lord among them). */
  | { readonly type: "escape"; readonly at: readonly Pos[] }
  /** Won when the unit `unitId` (an ally, usually) reaches one of the tiles `at`; lost if it falls. */
  /** `others` (3.6): more units to bring, each one needed (Lost Lanterns: two children). */
  | { readonly type: "escort"; readonly unitId: string; readonly at: readonly Pos[]; readonly others?: readonly string[] };

export type Outcome = "ongoing" | "victory" | "defeat";

export type DialogueLine = {
  readonly speaker: string;
  readonly side: "left" | "right";
  readonly text: string;
  /** Only shown while this character (unit id) is alive in the army. */
  readonly if?: string | undefined;
  /** Only shown while this character is not (or no longer) in the army. */
  readonly unless?: string | undefined;
  /** Only shown if the army has won this chapter (a chapter id). */
  readonly after?: string | undefined;
  /**
   * If the speaker is a character who has fallen (or was never recruited), the first of
   * these characters still in the army says the line instead; without one it is skipped.
   */
  readonly fallback?: readonly string[] | undefined;
  /** The speaker's expression (absent: neutral). */
  readonly face?: Face | undefined;
};

/** Portrait expressions (2.7). */
export const FACES = ["neutral", "smile", "angry", "worried", "surprised"] as const;
export type Face = (typeof FACES)[number];

/** A village a player unit can visit once, for an item, gold and/or some dialogue. */
export type Village = {
  readonly at: Pos;
  readonly item: string | null;
  /** Gold for the army's purse. */
  readonly gold?: number;
  readonly lines: readonly DialogueLine[];
  readonly visited: boolean;
  /** Burned by raiders (it is then visited too). */
  readonly razed?: boolean;
};

export type Chest = { readonly at: Pos; readonly item: string };

/** A shop on the map: a player unit standing on it can buy `items` (no limit on stock). */
export type Shop = { readonly at: Pos; readonly items: readonly string[] };

/** A conversation `fromId` can start next to `toId`; may recruit the target. */
export type Talk = {
  readonly fromId: string;
  readonly toId: string;
  readonly lines: readonly DialogueLine[];
  /** If set, the target joins the player as this character. */
  readonly recruitAs: {
    readonly id: string;
    readonly growths: Stats;
    readonly weaponRanks: Readonly<Partial<Record<RankType, number>>>;
  } | null;
};

/** A unit that arrives at the start of enemy phase on `turn` (later if its tile is occupied). */
export type Reinforcement = { readonly turn: number; readonly unit: UnitState };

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
  readonly reinforcements: readonly Reinforcement[];
  readonly villages: readonly Village[];
  readonly chests: readonly Chest[];
  /** Shops on the map (absent = none). */
  readonly shops?: readonly Shop[];
  readonly talks: readonly Talk[];
  /** Fog of war: the player only sees what their units can see. */
  readonly fog?: boolean;
  /** Set once the developer console changed this battle (it is then marked in the save). */
  readonly cheated?: boolean;
  /**
   * Casual mode: a fallen player unit keeps its items (they don't go to the convoy) and
   * gets them back when it returns after the chapter.
   */
  readonly casual?: boolean;
  /** Cheat (console `instantlevel`): every EXP gain is at least a full level. */
  readonly instantLevel?: boolean;
  /** Casual mode: the items each fallen player unit had when it fell. */
  readonly fallenItems?: readonly { readonly unitId: string; readonly items: readonly ItemStack[] }[];
  /** Fights and kills of each player unit in this battle, for its records (absent = none yet). */
  readonly tally?: Readonly<Record<string, Tally>>;
  /** Support pairs with both units deployed (absent = none). */
  readonly bonds?: readonly BattleBond[];
  /** The army's gold, carried into battle (villages may add to it); absent = none. */
  readonly gold?: number;
  /** Player units that have left the map by an exit (escape chapters), as they left. */
  readonly escaped?: readonly UnitState[];
  /** Tidal flats (absent on maps without a tide). */
  readonly tide?: Tide;
  /** Sandstorms that come and go (absent on maps without them). */
  readonly storm?: Storm;
  /** Fire (4.2): present on maps where things can burn; the tiles burning now. */
  readonly fire?: Fire;
  /** Day and night (4.2), absent on maps without them. */
  readonly daylight?: Daylight;
  /** No luck (puzzles, 4.3): every strike that can land does, and nothing is critical. */
  readonly sure?: boolean;
  /**
   * A puzzle's terms (4.3): the battle is lost once turn `turns` is over without a win, or
   * (with `noneFall`) as soon as one of the player's units falls.
   */
  readonly limit?: { readonly turns: number; readonly noneFall: boolean };
};

/**
 * Fire (4.2): the burning tiles. `age` 0 means lit this turn (it spreads at the start of the
 * next); older fires burn out then.
 */
export type Fire = { readonly burning: readonly { readonly at: Pos; readonly age: number }[] };

/**
 * Day and night (4.2): `every` turns of one, then as many of the other, starting with `from`.
 * At night the map is fogged and dark magic is stronger.
 */
export type Daylight = { readonly every: number; readonly from: "day" | "night"; readonly night: boolean };

/**
 * A sandstorm: calm for `every` turns, then blowing for as many, and so on. While it blows the
 * player sees no further than STORM_VISION tiles from their units (fog of war, on any map).
 */
export type Storm = { readonly every: number; readonly blowing: boolean };

/**
 * A tide over `tiles`: out (their own terrain, `low`) for `every` turns, then in for as many,
 * and so on. Coming in, it turns them to sea, or shallows where someone is standing.
 */
export type Tide = {
  readonly tiles: readonly Pos[];
  /** Each tile's terrain at low tide (the map's own). */
  readonly low: readonly string[];
  readonly every: number;
  readonly high: boolean;
};

/**
 * A support pair in battle. `level` is its rank (0 = none yet, 1–3 = C–A), which sets the
 * bonus; `points` are what the pair earned in this battle.
 */
export type BattleBond = { readonly a: string; readonly b: string; readonly level: number; readonly points: number };

/** What one unit did in one battle. */
export type Tally = {
  /** Fights taken part in, attacking or defending. */
  readonly combats: number;
  /** Enemies defeated. */
  readonly kills: number;
};
