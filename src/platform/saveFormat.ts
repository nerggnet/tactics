// Versioned save files. Everything is validated on load: a save from a newer
// game version, a damaged file, or one that refers to content that no longer
// exists is reported as an error instead of crashing the game.
//
// When the saved shape changes: bump SAVE_VERSION and add a step to MIGRATIONS
// that turns version N-1 data into version N.

import { z } from "zod";
import { GROUND_RECIPES } from "../content/mapgen";
import type { CampaignState } from "../content/campaign";
import type { GameContent } from "../content/load";
import type { GameState } from "../engine/types";
import { FACES, RANK_TYPES } from "../engine/types";

export const SAVE_VERSION = 2;
export const SLOTS = ["slot1", "slot2", "slot3"] as const;
export type SlotId = (typeof SLOTS)[number];
export const SUSPEND_KEY = "suspend";

/** Migrations by the version they produce: MIGRATIONS[2] upgrades a v1 save to v2. */
const MIGRATIONS: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {
  // v2 (milestone 6): battles gained reinforcements and map events; suspend saves keep the
  // campaign as adjusted in the preparations screen (null = recompute from the chapter).
  2: (old) => {
    if (old.kind !== "suspend") return old;
    const battle = old.battle as Record<string, unknown>;
    return { ...old, prepared: null, battle: { reinforcements: [], villages: [], chests: [], talks: [], ...battle } };
  },
};

export class SaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SaveError";
  }
}

// --- Schemas -----------------------------------------------------------------

const int = z.int();
const stats = z.strictObject({ hp: int, str: int, mag: int, skl: int, spd: int, lck: int, def: int, res: int, con: int });
const forge = z.strictObject({ might: int.min(0), hit: int.min(0), crit: int.min(0) });
const stack = z.strictObject({ itemId: z.string(), uses: int.min(1), forge: forge.optional() });
const pos = z.strictObject({ x: int, y: int });
const ranks = z.partialRecord(z.enum(RANK_TYPES), int);
const faction = z.enum(["player", "enemy", "ally"]);

const rosterUnit = z.strictObject({
  id: z.string(),
  name: z.string(),
  classId: z.string(),
  level: int,
  exp: int,
  stats,
  growths: stats,
  inventory: z.array(stack),
  weaponRanks: ranks,
  isLord: z.boolean(),
  status: z.enum(["alive", "dead"]),
  diedIn: z.string().optional(),
  records: z.strictObject({ chapters: int.min(0), combats: int.min(0), kills: int.min(0) }).optional(),
});

const skirmish = z.strictObject({
  at: z.string(),
  seed: int.min(0),
  level: int.min(1),
  ground: z.enum(GROUND_RECIPES).optional(),
  floor: int.min(1).optional(),
  shop: z.array(z.string()).optional(),
  boss: z.enum(["rally", "regenerate"]).optional(),
});
const trialsRun = z.strictObject({
  seed: int.min(0),
  floor: int.min(1),
  level: int.min(1),
  daily: z.string().optional(),
  roster: z.array(rosterUnit),
  convoy: z.array(stack),
  gold: int.min(0),
});

const campaign = z.strictObject({
  chapterId: z.string().nullable(),
  roster: z.array(rosterUnit),
  convoy: z.array(stack),
  completed: z.array(z.string()),
  deployment: z.array(z.string()).optional(),
  cheated: z.boolean().optional(),
  instantLevel: z.boolean().optional(),
  mode: z.enum(["casual", "hard"]).optional(),
  history: z.array(z.strictObject({ chapterId: z.string(), turns: int.min(1), fallen: int.min(0), razed: int.min(0).optional() })).optional(),
  bonds: z.record(z.string(), z.strictObject({ points: int.min(0), rank: z.enum(["C", "B", "A"]).optional() })).optional(),
  gold: int.min(0).optional(),
  skirmishes: z.array(skirmish).optional(),
  skirmish: skirmish.optional(),
  plus: int.min(1).optional(),
  bestRanks: z.record(z.string(), z.enum(["S", "A", "B", "C", "D"])).optional(),
  replay: z.boolean().optional(),
  rules: z.strictObject({ ironman: z.boolean().optional(), frugal: z.boolean().optional() }).optional(),
  lost: z.string().optional(),
  sequel: z.boolean().optional(),
  prequel: z.boolean().optional(),
  seal: z.boolean().optional(),
  trials: z
    .strictObject({
      run: trialsRun.optional(),
      best: int.min(0).optional(),
      daily: z.strictObject({ date: z.string(), best: int.min(0) }).optional(),
    })
    .optional(),
  trialsStart: z.strictObject({ seed: int.min(0), level: int.min(1), daily: z.string().optional() }).optional(),
});

const rect = z.strictObject({ x: int, y: int, w: int, h: int });
const dialogueLine = z.strictObject({ speaker: z.string(), side: z.enum(["left", "right"]), text: z.string(), face: z.enum(FACES).optional() });

type UnitStateShape = z.infer<typeof unitStateBase> & { carrying?: UnitStateShape | undefined };
const unitStateBase = z.strictObject({
  id: z.string(),
  name: z.string(),
  classId: z.string(),
  faction,
  level: int,
  exp: int,
  pos,
  hp: int,
  stats,
  inventory: z.array(stack),
  weaponRanks: ranks,
  hasActed: z.boolean(),
  hasMoved: z.boolean(),
  growths: stats.optional(),
  isLord: z.boolean().optional(),
  isBoss: z.boolean().optional(),
  ai: z.enum(["aggressive", "stationary", "zone", "thief", "travel", "guard"]).optional(),
  aiZone: rect.optional(),
  aiGroup: z.string().optional(),
  aiGuard: z.string().optional(),
  cautious: z.boolean().optional(),
  aiTriggered: z.boolean().optional(),
  aiExit: z.array(pos).optional(),
  stolen: z.array(stack).optional(),
  skilled: z.boolean().optional(),
  trait: z.enum(["rally", "regenerate"]).optional(),
  sleep: int.min(1).optional(),
});
const unitState: z.ZodType<UnitStateShape> = unitStateBase.extend({ carrying: z.lazy(() => unitState).optional() });

const gameState = z.strictObject({
  map: z.strictObject({ width: int, height: int, terrain: z.array(z.string()) }),
  units: z.array(unitState),
  turn: int,
  phase: faction,
  objective: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("rout") }),
    z.strictObject({ type: z.literal("seize"), at: pos }),
    z.strictObject({ type: z.literal("survive"), turns: int }),
    z.strictObject({ type: z.literal("defeat"), targetId: z.string() }),
    z.strictObject({ type: z.literal("defend"), at: pos, turns: int }),
    z.strictObject({ type: z.literal("arrive"), at: pos }),
    z.strictObject({ type: z.literal("escape"), at: z.array(pos).min(1) }),
    z.strictObject({ type: z.literal("escort"), unitId: z.string(), at: z.array(pos).min(1), others: z.array(z.string()).optional() }),
  ]),
  outcome: z.enum(["ongoing", "victory", "defeat"]),
  rng: int,
  convoy: z.array(stack),
  fog: z.boolean().optional(),
  cheated: z.boolean().optional(),
  casual: z.boolean().optional(),
  instantLevel: z.boolean().optional(),
  fallenItems: z.array(z.strictObject({ unitId: z.string(), items: z.array(stack) })).optional(),
  tally: z.record(z.string(), z.strictObject({ combats: int.min(0), kills: int.min(0) })).optional(),
  bonds: z.array(z.strictObject({ a: z.string(), b: z.string(), level: int.min(0).max(3), points: int.min(0) })).optional(),
  gold: int.min(0).optional(),
  escaped: z.array(unitState).optional(),
  tide: z.strictObject({ tiles: z.array(pos), low: z.array(z.string()), every: int.min(1), high: z.boolean() }).optional(),
  storm: z.strictObject({ every: int.min(1), blowing: z.boolean() }).optional(),
  fire: z.strictObject({ burning: z.array(z.strictObject({ at: pos, age: int.min(0) })) }).optional(),
  daylight: z.strictObject({ every: int.min(1), from: z.enum(["day", "night"]), night: z.boolean() }).optional(),
  sure: z.boolean().optional(),
  limit: z.strictObject({ turns: int.min(1), noneFall: z.boolean() }).optional(),
  reinforcements: z.array(z.strictObject({ turn: int, unit: unitState })),
  villages: z.array(
    z.strictObject({ at: pos, item: z.string().nullable(), gold: int.min(1).optional(), lines: z.array(dialogueLine), visited: z.boolean(), razed: z.boolean().optional() }),
  ),
  chests: z.array(z.strictObject({ at: pos, item: z.string() })),
  shops: z.array(z.strictObject({ at: pos, items: z.array(z.string()) })).optional(),
  talks: z.array(
    z.strictObject({
      fromId: z.string(),
      toId: z.string(),
      lines: z.array(dialogueLine),
      recruitAs: z.strictObject({ id: z.string(), growths: stats, weaponRanks: ranks }).nullable(),
    }),
  ),
});

const campaignSave = z.strictObject({
  version: z.literal(SAVE_VERSION),
  kind: z.literal("campaign"),
  savedAt: z.string(),
  campaign,
});

const suspendSave = z.strictObject({
  version: z.literal(SAVE_VERSION),
  kind: z.literal("suspend"),
  savedAt: z.string(),
  /** Campaign slot the suspended chapter belongs to (null when not saving progress). */
  slot: z.enum(SLOTS).nullable(),
  /** The campaign at the start of the chapter in progress (before prepareChapter). */
  campaign,
  /** The campaign as prepared for this chapter (preparations screen choices); null = recompute. */
  prepared: campaign.nullable(),
  battle: gameState,
});

// JSON never contains `undefined`, so the validated data matches the engine types.
export type CampaignSave = { version: number; kind: "campaign"; savedAt: string; campaign: CampaignState };
export type SuspendSave = {
  version: number;
  kind: "suspend";
  savedAt: string;
  slot: SlotId | null;
  campaign: CampaignState;
  prepared: CampaignState | null;
  battle: GameState;
};

// --- Building ------------------------------------------------------------------

export const makeCampaignSave = (c: CampaignState, now = new Date()): CampaignSave => ({
  version: SAVE_VERSION,
  kind: "campaign",
  savedAt: now.toISOString(),
  campaign: c,
});

export const makeSuspendSave = (
  slot: SlotId | null,
  c: CampaignState,
  prepared: CampaignState,
  battle: GameState,
  now = new Date(),
): SuspendSave => ({
  version: SAVE_VERSION,
  kind: "suspend",
  savedAt: now.toISOString(),
  slot,
  campaign: c,
  prepared,
  battle,
});

// --- Loading -------------------------------------------------------------------

/** Brings older saves up to SAVE_VERSION. */
export function migrate(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) throw new SaveError("not a save file");
  let data = raw as Record<string, unknown>;
  const version = data.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) throw new SaveError("missing save version");
  if (version > SAVE_VERSION) throw new SaveError(`made by a newer version of the game (save v${version})`);
  for (let v = version + 1; v <= SAVE_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) throw new SaveError(`no migration to save v${v}`);
    data = { ...step(data), version: v };
  }
  return data;
}

function validate<T>(schema: z.ZodType, raw: unknown): T {
  const r = schema.safeParse(migrate(raw));
  if (!r.success) {
    const issue = r.error.issues[0]!;
    throw new SaveError(`damaged save (${issue.path.join(".") || "root"}: ${issue.message})`);
  }
  return r.data as T;
}

/** Every class, item and chapter a save refers to must still exist. */
function checkReferences(content: GameContent, c: CampaignState, battle?: GameState): void {
  const missing: string[] = [];
  const item = (id: string) => content.data.items[id] || missing.push(`item '${id}'`);
  const cls = (id: string) => content.data.classes[id] || missing.push(`class '${id}'`);
  if (c.chapterId !== null && !content.chapters[c.chapterId]) missing.push(`chapter '${c.chapterId}'`);
  for (const s of [...(c.skirmishes ?? []), ...(c.skirmish ? [c.skirmish] : [])]) if (!content.chapters[s.at]) missing.push(`chapter '${s.at}'`);
  for (const u of c.roster) {
    cls(u.classId);
    u.inventory.forEach((s) => item(s.itemId));
  }
  c.convoy.forEach((s) => item(s.itemId));
  const battleUnits = [...(battle?.units ?? []), ...(battle?.reinforcements.map((r) => r.unit) ?? []), ...(battle?.escaped ?? [])];
  for (const u of battleUnits.flatMap((u) => (u.carrying ? [u, u.carrying] : [u]))) {
    cls(u.classId);
    [...u.inventory, ...(u.stolen ?? [])].forEach((s) => item(s.itemId));
  }
  battle?.fallenItems?.forEach((f) => f.items.forEach((s) => item(s.itemId)));
  battle?.shops?.forEach((s) => s.items.forEach(item));
  for (const t of new Set(battle?.map.terrain ?? [])) if (!content.data.terrain[t]) missing.push(`terrain '${t}'`);
  if (missing.length > 0) throw new SaveError(`refers to content that no longer exists: ${[...new Set(missing)].join(", ")}`);
}

export function parseCampaignSave(content: GameContent, raw: unknown): CampaignSave {
  const save = validate<CampaignSave>(campaignSave, raw);
  checkReferences(content, save.campaign);
  return save;
}

export function parseSuspendSave(content: GameContent, raw: unknown): SuspendSave {
  const save = validate<SuspendSave>(suspendSave, raw);
  // A finished campaign has no next chapter; only a replay of one of its chapters can be suspended.
  if (!save.campaign.chapterId && !save.prepared?.replay) throw new SaveError("damaged save (suspended without a chapter)");
  checkReferences(content, save.campaign, save.battle);
  return save;
}
