// Zod schemas for the hand-written JSON content in /content.
// Shapes only; cross-references (e.g. a unit's class exists) are checked in load.ts.

import { z } from "zod";
import { MAX_LEVEL } from "../engine/progression";
import { FACES, MOVE_TYPES, RANK_TYPES, RANKS, WEAPON_TYPES } from "../engine/types";

export const idSchema = z.string().regex(/^[a-z0-9_]+$/, "ids use lowercase letters, digits and _");

const stat = z.int().min(0).max(99);
const percent = z.int().min(0).max(255);

const statsShape = <T extends z.ZodType>(v: T) =>
  z.strictObject({ hp: v, str: v, mag: v, skl: v, spd: v, lck: v, def: v, res: v, con: v });

export const statsSchema = statsShape(stat).refine((s) => s.hp >= 1, { message: "hp must be at least 1", path: ["hp"] });
export const growthsSchema = statsShape(percent);

const moveCost = z.int().min(1).nullable();

export const terrainFileSchema = z.array(
  z.strictObject({
    id: idSchema,
    name: z.string().min(1),
    avoid: z.int(),
    def: z.int(),
    moveCost: z.strictObject(Object.fromEntries(MOVE_TYPES.map((t) => [t, moveCost])) as Record<(typeof MOVE_TYPES)[number], typeof moveCost>),
    /** Doors are opened from an adjacent tile, chests by standing on them; both need a key. */
    lock: z.enum(["door", "chest"]).optional(),
    /** Terrain that replaces this one once opened. */
    opensTo: idSchema.optional(),
    /** Terrain left behind when raiders raze this tile. */
    razesTo: idSchema.optional(),
    /** Thin ice: the terrain it breaks into once a unit moves off it. */
    cracksTo: idSchema.optional(),
    /** Living terrain (4.2): catches fire (forest → fire), burns out (fire → ash), breaks (old bridge → river). */
    ignitesTo: idSchema.optional(),
    burnsOutTo: idSchema.optional(),
    breaksTo: idSchema.optional(),
    /** A fixed siege weapon (item id) units able to use it can fire from this tile. */
    siege: idSchema.optional(),
    /** Units standing here regain this % of max HP at the start of their phase. */
    heal: z.int().min(1).max(100).optional(),
  }),
);

export const classFileSchema = z.array(
  z.strictObject({
    id: idSchema,
    name: z.string().min(1),
    letter: z.string().length(1),
    moveType: z.enum(MOVE_TYPES),
    mov: z.int().min(0).max(15),
    weaponTypes: z.array(z.enum(RANK_TYPES)),
    baseStats: statsSchema,
    growths: growthsSchema,
    caps: statsSchema,
    tier: z.union([z.literal(1), z.literal(2)]).default(1),
    /** Class a Mentor Crest promotes this class to (level 10+). */
    /** One class, or two to choose between. */
    promotesTo: z.union([idSchema, z.array(idSchema).min(1).max(2)]).optional(),
    skill: idSchema.optional(),
    /** Stat bonuses when promoting into this class. */
    promotionGains: statsShape(z.int().min(0)).partial().optional(),
    /** As enemies, units of this class raze villages they reach. */
    razesVillages: z.boolean().optional(),
    /** Vision range in fog of war (default 3). */
    vision: z.int().min(1).max(15).optional(),
    /** Per-terrain move costs overriding the move type's (null = impassable). */
    terrainCosts: z.record(idSchema, z.int().min(1).nullable()).optional(),
  }),
);

/** content/skills.json: class skills (see SkillDef in engine/types.ts). */
export const skillFileSchema = z.array(
  z
    .strictObject({
      id: idSchema,
      name: z.string().min(1),
      text: z.string().min(1).max(44),
      hit: z.int().optional(),
      avoid: z.int().optional(),
      crit: z.int().optional(),
      damage: z.int().optional(),
      def: z.int().optional(),
      res: z.int().optional(),
      when: z.enum(["attacking", "attacked", "wounded", "charge"]).optional(),
      terrain: z.array(idSchema).min(1).optional(),
      aura: z.int().min(1).max(5).optional(),
      noDouble: z.literal(true).optional(),
      noCrit: z.literal(true).optional(),
      noEffective: z.literal(true).optional(),
      heal: z.int().min(1).optional(),
      lockpick: z.literal(true).optional(),
    })
    .refine((s) => !s.aura || (s.crit === undefined && s.damage === undefined && s.def === undefined && s.res === undefined), {
      message: "an aura gives only hit and avoid",
    }),
);

const rangeSchema = z.tuple([z.int().min(1), z.int().min(1)]);
const rankSchema = z.enum(RANKS);

export const itemFileSchema = z.array(
  z.discriminatedUnion("kind", [
    z
      .strictObject({
        id: idSchema,
        name: z.string().min(1),
        kind: z.enum(WEAPON_TYPES),
        might: z.int().min(0),
        hit: z.int().min(0),
        crit: z.int().min(0),
        weight: z.int().min(0),
        range: rangeSchema,
        uses: z.int().min(1),
        /** Shop price when new; without one the item can be neither bought nor sold. */
        price: z.int().min(1).optional(),
        rank: rankSchema.default("E"),
        wexp: z.int().min(0).default(1),
        effective: z.array(z.enum(MOVE_TYPES)).optional(),
        /** Strikes twice in a row when the wielder initiates combat. */
        brave: z.boolean().optional(),
        ignites: z.boolean().optional(),
      })
      .refine((i) => i.range[0] <= i.range[1], { message: "range must be [min, max]", path: ["range"] }),
    z
      .strictObject({
        id: idSchema,
        name: z.string().min(1),
        kind: z.literal("staff"),
        /** Healing staff: HP restored = Mag + heal. */
        heal: z.int().min(1).optional(),
        /** Sleep staff: phases the target sleeps through. */
        sleep: z.int().min(1).optional(),
        range: rangeSchema.default([1, 1]),
        uses: z.int().min(1),
        /** Shop price when new; without one the item can be neither bought nor sold. */
        price: z.int().min(1).optional(),
        rank: rankSchema.default("E"),
        wexp: z.int().min(0).default(1),
        exp: z.int().min(0).max(100),
      })
      .refine((s) => (s.heal === undefined) !== (s.sleep === undefined), { message: "a staff needs exactly one of heal, sleep" }),
    z
      .strictObject({
        id: idSchema,
        name: z.string().min(1),
        kind: z.literal("consumable"),
        uses: z.int().min(1),
        /** Shop price when new; without one the item can be neither bought nor sold. */
        price: z.int().min(1).optional(),
        /** HP restored (99 = full). */
        heal: z.int().min(1).optional(),
        /** A key for doors and/or chests. */
        opens: z.array(z.enum(["door", "chest"])).min(1).optional(),
        /** A Mentor Crest. */
        promotes: z.literal(true).optional(),
        /** A tonic: permanently raises a stat. */
        boost: z.strictObject({ stat: z.enum(["hp", "str", "mag", "skl", "spd", "lck", "def", "res", "con"]), amount: z.int().min(1) }).optional(),
      })
      .refine((c) => [c.heal, c.opens, c.promotes, c.boost].filter((v) => v !== undefined).length === 1, {
        message: "a consumable needs exactly one of heal, opens, promotes, boost",
      }),
  ]),
);

const inventorySchema = z.array(idSchema).max(5, "at most 5 items");

/** Named, playable characters. */
export const unitFileSchema = z.array(
  z.strictObject({
    id: idSchema,
    name: z.string().min(1),
    classId: idSchema,
    level: z.int().min(1).max(MAX_LEVEL),
    stats: statsSchema,
    growths: growthsSchema,
    items: inventorySchema,
    /** Starting weapon ranks, e.g. {"sword": "D"}. */
    ranks: z.partialRecord(z.enum(RANK_TYPES), rankSchema).default({}),
    isLord: z.boolean().optional(),
    /** Epilogue text shown for this character if they survive the final chapter. */
    ending: z.string().min(1).optional(),
    /** The epilogue after The Regent's Shadow (3.0), in place of `ending`. */
    sequelEnding: z.string().min(1).optional(),
    /** The epilogue after The Serpent Seal (5.0), in place of `ending`. */
    sealEnding: z.string().min(1).optional(),
  }),
);

/** Dialogue backdrops (tools/pixelart/backdrops.mjs draws one for each). */
export const BACKDROPS = ["bridge", "fort", "pass", "forest", "village", "palace", "coast", "harbour", "deck", "desert", "keep", "throne", "mountains", "mine", "temple"] as const;

export const dialogueLineSchema = z.strictObject({
  /** Display name; matching a playable unit's name colours the portrait as an ally. */
  speaker: z.string().min(1),
  side: z.enum(["left", "right"]).default("left"),
  text: z.string().min(1),
  /** Only shown while this character (unit id) is alive in the army (intro/outro). */
  if: idSchema.optional(),
  /** Only shown while this character is not (or no longer) in the army (intro/outro). */
  unless: idSchema.optional(),
  /** Only shown if the army has won this chapter (e.g. one of a fork's routes). */
  after: idSchema.optional(),
  /** If the speaker has fallen or was never recruited, the first of these still in the army speaks instead; otherwise the line is skipped. */
  fallback: z.array(idSchema).min(1).optional(),
  /** The speaker's expression on this line (2.7); absent: neutral. */
  face: z.enum(FACES).optional(),
});

/** content/supports.json: support pairs, their conversations by rank, and their shared ending. */
export const supportFileSchema = z.array(
  z.strictObject({
    /** The two characters (unit ids). */
    units: z.tuple([idSchema, idSchema]),
    C: z.array(dialogueLineSchema).min(1),
    B: z.array(dialogueLineSchema).min(1),
    A: z.array(dialogueLineSchema).min(1),
    /** Shown in the ending, instead of their own pages, if both reach A and survive. */
    ending: z.string().min(1),
  }),
);
export type SupportFile = z.infer<typeof supportFileSchema>;

/**
 * An enemy on the map: either a generic unit (`classId` + `level`, stats from the class)
 * or a named character from units.json (`unit`; its own stats and, by default, items).
 */
const enemyShape = z.strictObject({
  /** Name of a spawn object in the map. */
  spawn: z.string().min(1),
  classId: idSchema.optional(),
  level: z.int().min(1).max(MAX_LEVEL).optional(),
  unit: idSchema.optional(),
  /** Defaults to the class (or character) name. */
  name: z.string().min(1).optional(),
  items: inventorySchema.optional(),
  ai: z.enum(["aggressive", "stationary", "zone", "thief", "travel", "guard"]).optional(),
  /** For ai "guard": the spawn of the enemy (usually the boss) it stays near. */
  guard: z.string().min(1).optional(),
  /** A squad: enemies with the same group advance together (see UnitState.aiGroup). */
  group: z.string().min(1).optional(),
  /** For ai "zone": a rectangle object in the map; the unit waits until a hostile enters it. */
  zone: z.string().min(1).optional(),
  /** For ai "thief": a map object (a rectangle of tiles) it escapes from with its loot. */
  exit: z.string().min(1).optional(),
  /** Bosses give extra experience. */
  boss: z.boolean().optional(),
  /** A boss trait: rally (an aura of +10 hit and avoid for allies within 3) or regenerate (heals a fifth of its HP each phase). */
  trait: z.enum(["rally", "regenerate"]).optional(),
  /** Added on top of the class's stats at this level (bosses). */
  bonus: statsShape(z.int()).partial().optional(),
});

const enemyRules = <T extends z.ZodType<z.infer<typeof enemyShape>>>(schema: T) =>
  schema
    .refine((e) => (e.unit ? !e.classId && !e.level : Boolean(e.classId && e.level)), {
      message: "an enemy needs either `unit`, or `classId` and `level`",
    })
    .refine((e) => (e.ai === "zone") === (e.zone !== undefined), { message: 'ai "zone" and `zone` go together' })
    .refine((e) => (e.ai === "thief") === (e.exit !== undefined), { message: 'ai "thief" and `exit` go together' })
    .refine((e) => (e.ai === "guard") === (e.guard !== undefined), { message: 'ai "guard" and `guard` go together' });

const enemySchema = enemyRules(enemyShape);
const reinforcementSchema = enemyRules(enemyShape.extend({ turn: z.int().min(1) }));

export type EnemySpec = z.infer<typeof enemyShape>;

export const chapterFileSchema = z.strictObject({
  id: idSchema,
  title: z.string().min(1),
  /** Map file name in /maps, without extension. */
  map: z.string().min(1),
  /** Chapter that follows a victory; omit for the last chapter. */
  next: idSchema.optional(),
  /**
   * 2: a chapter of The Regent's Shadow (3.0), the follow-up campaign played from a finished
   * one. Its chapters form their own road, numbered on from the first campaign's last chapter.
   * 0: a chapter of Before the Throne (4.0), the prequel: a campaign of its own, with its own
   * army, numbered from 1. 3: a chapter of The Serpent Seal (5.0), the war seen from
   * Varnhold's side: a campaign of its own too.
   */
  act: z.union([z.literal(0), z.literal(2), z.literal(3)]).optional(),
  /**
   * The campaign's lord, on its first chapter, when that character isn't a lord elsewhere
   * (The Serpent Seal: Caius, who joins Aren's army as anyone else would).
   */
  lord: idSchema.optional(),
  /**
   * A fork in the road: chapters the army may march to instead of `next` (the world map
   * offers them all). Each route must rejoin the others, after as many chapters.
   */
  branches: z.array(idSchema).default([]),
  /** How the world map describes the road into this chapter when it is one of a fork's (e.g. "By sea, from the coast"). */
  road: z.string().min(1).max(40).optional(),
  /**
   * A side chapter: offered on the world map (besides the next chapter) once `after` is won,
   * if `unlock` holds then; it leads to the same `next` as `after`. Skipping it is fine.
   */
  side: z
    .strictObject({
      after: idSchema,
      /** A character (unit id) alive in the army, or no village burned in a chapter. */
      unlock: z.union([z.strictObject({ alive: idSchema }), z.strictObject({ villagesSaved: idSchema })]).optional(),
    })
    .optional(),
  /** Turns a good player needs; the chapter's rank compares the turns taken with it. */
  par: z.int().min(1),
  /** Where the chapter is on the world map (screen pixels; clear of the title line and the info panel). */
  world: z.strictObject({ x: z.int().min(8).max(231), y: z.int().min(16).max(118) }),
  /** An item for winning the chapter (3.6): it goes to the convoy (or the lord, if the convoy is full). */
  reward: idSchema.optional(),
  /** Gold paid to the army for winning the chapter. */
  gold: z.int().min(0).default(0),
  /** What the shop in this chapter's preparations sells. */
  shop: z.array(idSchema).default([]),
  objective: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("rout") }),
    /** `at` names an object in the map's object layer. */
    z.strictObject({ type: z.literal("seize"), at: z.string().min(1) }),
    z.strictObject({ type: z.literal("survive"), turns: z.int().min(1) }),
    /** `target` is the spawn name of the enemy to defeat. */
    z.strictObject({ type: z.literal("defeat"), target: z.string().min(1) }),
    /** `at` names a map object; lost if an enemy ever stands there. */
    z.strictObject({ type: z.literal("defend"), at: z.string().min(1), turns: z.int().min(1) }),
    /** `at` names a map object; won when a lord reaches it. */
    z.strictObject({ type: z.literal("arrive"), at: z.string().min(1) }),
    /** `at` names a map object (a rectangle of exit tiles); won when the whole army is out, the lord among them. */
    z.strictObject({ type: z.literal("escape"), at: z.string().min(1) }),
    /** `unit` is the spawn name of an ally, who walks to `at` (a map object, a rectangle); won when it arrives, lost if it falls. */
    z.strictObject({ type: z.literal("escort"), unit: z.string().min(1), at: z.string().min(1), others: z.array(z.string().min(1)).optional() }),
  ]),
  /** Music for the phases (track names from assets/music, e.g. "boss"); defaults to "player" / "enemy". */
  music: z.strictObject({ player: z.string().min(1).optional(), enemy: z.string().min(1).optional() }).optional(),
  /** Tidal flats: the map object `at` (a rectangle) floods for `every` turns, then drains for as many. */
  tide: z.strictObject({ at: z.string().min(1), every: z.int().min(1).max(9) }).optional(),
  /** Sandstorms: calm for `every` turns, then blowing (the player sees one tile around their units) for as many. */
  storm: z.strictObject({ every: z.int().min(1).max(9) }).optional(),
  /** Fire (4.2): forests can burn (Fire sets them alight); `start` names map objects already burning. */
  fire: z.strictObject({ start: z.array(z.string().min(1)).default([]) }).optional(),
  /** Day and night (4.2): `every` turns of one, then as many of the other, starting with `from`. */
  daylight: z.strictObject({ every: z.int().min(1).max(9), from: z.enum(["day", "night"]).default("day") }).optional(),
  /** Hard mode: generic enemies here are this many levels higher instead of the usual (HARD_LEVELS). */
  hardLevels: z.int().min(0).max(3).optional(),
  /** The painted scene behind the intro and outro (2.7): assets/backdrops/<id>.png. */
  backdrop: z.enum(BACKDROPS).optional(),
  /** Weather on the map, for show (2.6): heavy snow or a few flakes. */
  weather: z.enum(["snow", "flurries"]).optional(),
  /**
   * A side chapter of The Regent's Shadow (3.6): once it is won, this character's ending in
   * the epilogue becomes `text` (it tells what came of it).
   */
  sideEnding: z.strictObject({ unit: idSchema, text: z.string().min(1) }).optional(),
  /** A sound under the music (3.3): bells. Weather, storms and tides bring their own. */
  ambience: z.enum(["bells"]).optional(),
  /** Fog of war (a night map): the player only sees what their units can see. */
  fog: z.boolean().default(false),
  /** Units (from units.json) that join the army at the start of this chapter. */
  recruits: z.array(idSchema).default([]),
  /**
   * Tips for new players, each shown once in the battle: at the start of the first player
   * phase, on the first move, the first target choice, or the first enemy phase.
   */
  hints: z.array(z.strictObject({ on: z.enum(["start", "move", "target", "enemy-phase"]), text: z.string().min(1) })).default([]),
  /** Dialogue before the battle. */
  intro: z.array(dialogueLineSchema).default([]),
  /** Dialogue after a victory. */
  outro: z.array(dialogueLineSchema).default([]),
  /** Items in the convoy at the start of the chapter. */
  convoy: z.array(idSchema).default([]),
  enemies: z.array(enemySchema),
  /** Computer-controlled units on the player's side (green), acting in their own phase. */
  allies: z.array(enemySchema).default([]),
  /** Enemies that arrive at the start of enemy phase on `turn` (later if their tile is occupied). */
  reinforcements: z.array(reinforcementSchema).default([]),
  /** Villages a player unit can visit once. `at` names a map object on a village tile. */
  villages: z
    .array(
      z.strictObject({ at: z.string().min(1), item: idSchema.optional(), gold: z.int().min(1).optional(), lines: z.array(dialogueLineSchema).default([]) }),
    )
    .default([]),
  /** Shops on the map (2.5): `at` names a map object on a shop tile; `items` is what it sells. */
  mapShops: z.array(z.strictObject({ at: z.string().min(1), items: z.array(idSchema).min(1) })).default([]),
  /** Contents of chests. `at` names a map object on a chest tile. */
  chests: z.array(z.strictObject({ at: z.string().min(1), item: idSchema })).default([]),
  /** Conversations a player unit (`from`) can start next to an enemy (`to`, its spawn name). */
  talks: z
    .array(
      z.strictObject({
        from: idSchema,
        to: z.string().min(1),
        lines: z.array(dialogueLineSchema).min(1),
        /** The enemy (which must be a named `unit`) joins the army. */
        recruit: z.boolean().default(false),
      }),
    )
    .default([]),
});

export type TerrainFile = z.infer<typeof terrainFileSchema>;
export type ClassFile = z.infer<typeof classFileSchema>;
export type ItemFile = z.infer<typeof itemFileSchema>;
export type UnitFile = z.infer<typeof unitFileSchema>;
export type ChapterFile = z.infer<typeof chapterFileSchema>;
export type DialogueLine = z.infer<typeof dialogueLineSchema>;
