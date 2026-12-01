// Zod schemas for the hand-written JSON content in /content.
// Shapes only; cross-references (e.g. a unit's class exists) are checked in load.ts.

import { z } from "zod";
import { MOVE_TYPES, RANK_TYPES, RANKS, WEAPON_TYPES } from "../engine/types";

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
    moveCost: z.strictObject({ foot: moveCost, armor: moveCost, horse: moveCost, flier: moveCost }),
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
        rank: rankSchema.default("E"),
        wexp: z.int().min(0).default(1),
        effective: z.array(z.enum(MOVE_TYPES)).optional(),
      })
      .refine((i) => i.range[0] <= i.range[1], { message: "range must be [min, max]", path: ["range"] }),
    z.strictObject({
      id: idSchema,
      name: z.string().min(1),
      kind: z.literal("staff"),
      heal: z.int().min(1),
      range: rangeSchema.default([1, 1]),
      uses: z.int().min(1),
      rank: rankSchema.default("E"),
      wexp: z.int().min(0).default(1),
      exp: z.int().min(0).max(100),
    }),
    z.strictObject({
      id: idSchema,
      name: z.string().min(1),
      kind: z.literal("consumable"),
      heal: z.int().min(1),
      uses: z.int().min(1),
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
    level: z.int().min(1).max(20),
    stats: statsSchema,
    growths: growthsSchema,
    items: inventorySchema,
    /** Starting weapon ranks, e.g. {"sword": "D"}. */
    ranks: z.partialRecord(z.enum(RANK_TYPES), rankSchema).default({}),
    isLord: z.boolean().optional(),
  }),
);

export const dialogueLineSchema = z.strictObject({
  /** Display name; matching a playable unit's name colours the portrait as an ally. */
  speaker: z.string().min(1),
  side: z.enum(["left", "right"]).default("left"),
  text: z.string().min(1),
});

export const chapterFileSchema = z.strictObject({
  id: idSchema,
  title: z.string().min(1),
  /** Map file name in /maps, without extension. */
  map: z.string().min(1),
  /** Chapter that follows a victory; omit for the last chapter. */
  next: idSchema.optional(),
  objective: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("rout") }),
    /** `at` names an object in the map's object layer. */
    z.strictObject({ type: z.literal("seize"), at: z.string().min(1) }),
    z.strictObject({ type: z.literal("survive"), turns: z.int().min(1) }),
  ]),
  /** Units (from units.json) that join the army at the start of this chapter. */
  recruits: z.array(idSchema).default([]),
  /** Dialogue before the battle. */
  intro: z.array(dialogueLineSchema).default([]),
  /** Dialogue after a victory. */
  outro: z.array(dialogueLineSchema).default([]),
  /** Items in the convoy at the start of the chapter. */
  convoy: z.array(idSchema).default([]),
  enemies: z.array(
    z.strictObject({
      /** Name of a spawn object in the map. */
      spawn: z.string().min(1),
      classId: idSchema,
      level: z.int().min(1).max(20),
      /** Defaults to the class name. */
      name: z.string().min(1).optional(),
      items: inventorySchema,
      ai: z.enum(["aggressive", "stationary"]).optional(),
      /** Bosses give extra experience. */
      boss: z.boolean().optional(),
      /** Added on top of the class's stats at this level (bosses). */
      bonus: statsShape(z.int()).partial().optional(),
    }),
  ),
});

export type TerrainFile = z.infer<typeof terrainFileSchema>;
export type ClassFile = z.infer<typeof classFileSchema>;
export type ItemFile = z.infer<typeof itemFileSchema>;
export type UnitFile = z.infer<typeof unitFileSchema>;
export type ChapterFile = z.infer<typeof chapterFileSchema>;
export type DialogueLine = z.infer<typeof dialogueLineSchema>;
