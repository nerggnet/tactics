// Validates all content files and resolves them into engine data.
// Every problem is collected so a single run reports everything that is wrong.

import type { z } from "zod";
import { RANK_THRESHOLDS, type ClassDef, type GameData, type ItemDef, type RankType, type SkillDef, type Stats, type TerrainDef } from "../engine/types";
import {
  type EnemySpec,
  chapterFileSchema,
  classFileSchema,
  itemFileSchema,
  terrainFileSchema,
  skillFileSchema,
  supportFileSchema,
  unitFileSchema,
  type ChapterFile,
} from "./schema";
import { pairKey, type SupportDef } from "./supports";
import { basename, parseTiledMap, tiledMapSchema, tiledTilesetSchema, type ParsedMap, type TiledTileset } from "./tiled";

/** A playable character as defined in units.json. */
export type UnitDef = {
  readonly id: string;
  readonly name: string;
  readonly classId: string;
  readonly level: number;
  readonly stats: Stats;
  readonly growths: Stats;
  readonly items: readonly string[];
  /** Starting weapon experience per type. */
  readonly weaponRanks: Readonly<Partial<Record<RankType, number>>>;
  readonly isLord: boolean;
  /** Epilogue text if the character survives the campaign. */
  readonly ending?: string | undefined;
  /** Epilogue text after The Regent's Shadow (3.0), in place of `ending`. */
  readonly sequelEnding?: string | undefined;
  /** Epilogue text after The Serpent Seal (5.0), in place of `ending`. */
  readonly sealEnding?: string | undefined;
};

export type ChapterDef = ChapterFile;

export type GameContent = {
  readonly data: GameData;
  readonly units: Readonly<Record<string, UnitDef>>;
  readonly chapters: Readonly<Record<string, ChapterDef>>;
  /** Parsed maps keyed by file name without extension. */
  readonly maps: Readonly<Record<string, ParsedMap>>;
  /** The chapter no other chapter leads to. */
  readonly firstChapter: string;
  /**
   * Every way through the campaign, first chapter to last, following `next` and `branches`.
   * The first follows `next` only.
   */
  readonly routes: readonly (readonly string[])[];
  /** The Regent's Shadow (act 2 chapters): its first chapter and its routes; null without one. */
  readonly sequel: { readonly first: string; readonly routes: readonly (readonly string[])[] } | null;
  /** Before the Throne (act 0 chapters, 4.0): its first chapter and its routes; null without one. */
  readonly prequel: { readonly first: string; readonly routes: readonly (readonly string[])[] } | null;
  /** The Serpent Seal (act 3 chapters, 5.0): its first chapter and its routes; null without one. */
  readonly seal: { readonly first: string; readonly routes: readonly (readonly string[])[] } | null;
  /** Support pairs (content/supports.json). */
  readonly supports: readonly SupportDef[];
};

/** Raw file contents keyed by path; chapter and map paths only need the right file name. */
export type ContentFiles = {
  readonly terrain: unknown;
  readonly classes: unknown;
  readonly items: unknown;
  readonly units: unknown;
  readonly chapters: Readonly<Record<string, unknown>>;
  readonly maps: Readonly<Record<string, unknown>>;
  /** content/supports.json; none when absent. */
  readonly supports?: unknown;
  /** content/skills.json; none when absent. */
  readonly skills?: unknown;
};

const ZERO_STATS: Stats = { hp: 0, str: 0, mag: 0, skl: 0, spd: 0, lck: 0, def: 0, res: 0, con: 0 };

/** Drops `undefined` properties (Zod's optional output) to match the engine's exact optional types. */
function defined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

export class ContentError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid game content (${problems.length} problem${problems.length === 1 ? "" : "s"}):\n- ${problems.join("\n- ")}`);
    this.name = "ContentError";
  }
}

export function loadContent(files: ContentFiles): GameContent {
  const problems: string[] = [];
  const report = (file: string, message: string) => problems.push(`${file}: ${message}`);

  const parse = <T>(schema: z.ZodType<T>, value: unknown, file: string): T | null => {
    const r = schema.safeParse(value);
    if (r.success) return r.data;
    for (const issue of r.error.issues) report(file, `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    return null;
  };

  const byId = <T extends { id: string }>(list: readonly T[], file: string): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const item of list) {
      if (out[item.id]) report(file, `duplicate id '${item.id}'`);
      out[item.id] = item;
    }
    return out;
  };

  // --- Definitions ---------------------------------------------------------

  const terrain = byId<TerrainDef>(
    (parse(terrainFileSchema, files.terrain, "content/terrain.json") ?? []).map((t) => defined(t) as TerrainDef),
    "content/terrain.json",
  );
  const skills = byId<SkillDef>(
    (parse(skillFileSchema, files.skills ?? [], "content/skills.json") ?? []).map((s) => defined(s) as SkillDef),
    "content/skills.json",
  );
  const classes = byId<ClassDef>(
    (parse(classFileSchema, files.classes, "content/classes.json") ?? []).map((c) => {
      const { promotionGains, promotesTo, ...rest } = c;
      const gains = promotionGains ? { ...ZERO_STATS, ...defined(promotionGains) } : undefined;
      const to = promotesTo === undefined ? undefined : typeof promotesTo === "string" ? [promotesTo] : promotesTo;
      const picksLocks = c.skill && skills[c.skill]?.lockpick ? true : undefined;
      return defined({ ...rest, promotionGains: gains, promotesTo: to, picksLocks }) as ClassDef;
    }),
    "content/classes.json",
  );
  const items = byId<ItemDef>(
    (parse(itemFileSchema, files.items, "content/items.json") ?? []).map((item) => defined(item) as ItemDef),
    "content/items.json",
  );
  for (const t of Object.values(terrain)) {
    if (t.opensTo && !terrain[t.opensTo]) report("content/terrain.json", `${t.id}: opensTo unknown terrain '${t.opensTo}'`);
    if (t.lock && !t.opensTo) report("content/terrain.json", `${t.id}: a locked terrain needs opensTo`);
    if (t.razesTo && !terrain[t.razesTo]) report("content/terrain.json", `${t.id}: razesTo unknown terrain '${t.razesTo}'`);
    if (t.cracksTo && !terrain[t.cracksTo]) report("content/terrain.json", `${t.id}: cracksTo unknown terrain '${t.cracksTo}'`);
    for (const key of ["ignitesTo", "burnsOutTo", "breaksTo"] as const) {
      const to = t[key];
      if (to && !terrain[to]) report("content/terrain.json", `${t.id}: ${key} unknown terrain '${to}'`);
    }
    if (t.siege) {
      const w = items[t.siege];
      if (!w || w.kind === "staff" || w.kind === "consumable") report("content/terrain.json", `${t.id}: siege '${t.siege}' is not a weapon in items.json`);
    }
  }
  for (const c of Object.values(classes)) {
    for (const id of c.promotesTo ?? []) {
      const to = classes[id];
      if (!to) report("content/classes.json", `${c.id}: promotesTo unknown class '${id}'`);
      else if (to.tier !== 2) report("content/classes.json", `${c.id}: promotes to '${to.id}', which is not tier 2`);
    }
    if (c.promotesTo && new Set(c.promotesTo).size !== c.promotesTo.length) report("content/classes.json", `${c.id}: promotesTo names a class twice`);
    if (c.skill && !skills[c.skill]) report("content/classes.json", `${c.id}: unknown skill '${c.skill}'`);
    for (const t of Object.keys(c.terrainCosts ?? {})) {
      if (!terrain[t]) report("content/classes.json", `${c.id}: terrainCosts names unknown terrain '${t}'`);
    }
  }
  for (const s of Object.values(skills)) {
    for (const t of s.terrain ?? []) if (!terrain[t]) report("content/skills.json", `${s.id}: unknown terrain '${t}'`);
  }
  const data: GameData = { terrain, classes, items, skills };

  const checkItems = (file: string, where: string, ids: readonly string[]) => {
    for (const id of ids) if (!items[id]) report(file, `${where}: unknown item '${id}'`);
  };
  const checkClass = (file: string, where: string, id: string) => {
    if (!classes[id]) report(file, `${where}: unknown class '${id}'`);
  };

  const unitFiles = parse(unitFileSchema, files.units, "content/units.json") ?? [];
  const unitList = unitFiles.map(
    ({ ranks, isLord, ...u }): UnitDef => ({
      ...u,
      isLord: isLord ?? false,
      weaponRanks: Object.fromEntries(Object.entries(ranks).map(([k, r]) => [k, RANK_THRESHOLDS[r]])),
    }),
  );
  const units = byId(unitList, "content/units.json");
  for (const u of unitFiles) {
    checkClass("content/units.json", u.id, u.classId);
    checkItems("content/units.json", u.id, u.items);
    const cls = classes[u.classId];
    for (const kind of Object.keys(u.ranks)) {
      if (cls && !cls.weaponTypes.includes(kind as RankType)) report("content/units.json", `${u.id}: class '${cls.id}' cannot use ${kind}`);
    }
  }

  // --- Maps ----------------------------------------------------------------

  const tilesets = new Map<string, TiledTileset>();
  const rawMaps: Array<[string, unknown]> = [];
  for (const [path, json] of Object.entries(files.maps)) {
    const name = basename(path);
    if ((json as { type?: unknown } | null)?.type === "tileset") {
      const ts = parse(tiledTilesetSchema, json, `maps/${name}`);
      if (ts) tilesets.set(name, ts);
    } else {
      rawMaps.push([name, json]);
    }
  }

  const maps: Record<string, ParsedMap> = {};
  for (const [name, json] of rawMaps) {
    const file = `maps/${name}`;
    const tiled = parse(tiledMapSchema, json, file);
    if (!tiled) continue;
    const { parsed, errors } = parseTiledMap(tiled, tilesets);
    for (const e of errors) report(file, e);
    if (!parsed) continue;
    for (const t of new Set(parsed.map.terrain)) if (!terrain[t]) report(file, `unknown terrain '${t}'`);
    maps[name.replace(/\.json$/, "")] = parsed;
  }

  // --- Chapters ------------------------------------------------------------

  const chapters: Record<string, ChapterDef> = {};
  for (const [path, json] of Object.entries(files.chapters)) {
    const file = `content/chapters/${basename(path)}`;
    const ch = parse(chapterFileSchema, json, file);
    if (!ch) continue;
    if (chapters[ch.id]) report(file, `duplicate chapter id '${ch.id}'`);
    chapters[ch.id] = ch;

    const map = maps[ch.map];
    if (!map) report(file, `map '${ch.map}' not found (expected maps/${ch.map}.json)`);

    for (const id of ch.recruits) if (!units[id]) report(file, `recruits: unknown unit '${id}'`);
    if (map && map.deploySlots.length === 0) report(file, `map '${ch.map}' has no deploy slots`);
    checkItems(file, "convoy", ch.convoy);
    checkItems(file, "shop", ch.shop);
    for (const id of ch.shop) if (items[id] && !items[id].price) report(file, `shop: '${id}' has no price`);

    const object = (where: string, name: string, type?: string) => {
      const obj = map?.objects.get(name);
      if (map && !obj) report(file, `${where}: map '${ch.map}' has no object named '${name}'`);
      else if (obj && type && obj.type !== type) report(file, `${where}: object '${name}' has type '${obj.type}', expected '${type}'`);
      return obj;
    };

    const spawns = new Set<string>();
    const checkEnemy = (e: EnemySpec, where: string) => {
      if (e.classId) checkClass(file, where, e.classId);
      if (e.unit && !units[e.unit]) report(file, `${where}: unknown unit '${e.unit}'`);
      checkItems(file, where, e.items ?? []);
      if (spawns.has(e.spawn)) report(file, `${where}: spawn '${e.spawn}' used twice`);
      spawns.add(e.spawn);
      object(where, e.spawn, "spawn");
      if (e.zone) object(where, e.zone);
      if (e.exit) object(where, e.exit);
    };
    ch.enemies.forEach((e, i) => checkEnemy(e, `enemies[${i}]`));
    ch.allies.forEach((e, i) => checkEnemy(e, `allies[${i}]`));
    if (ch.objective.type === "escort") {
      const unit = ch.objective.unit;
      if (!ch.allies.some((e) => e.spawn === unit)) report(file, `objective: no ally with spawn '${unit}' to escort`);
      for (const other of ch.objective.others ?? []) if (!ch.allies.some((e) => e.spawn === other)) report(file, `objective: no ally with spawn '${other}' to escort`);
    }
    if (ch.tide) object("tide", ch.tide.at);
    for (const name of ch.fire?.start ?? []) object("fire", name);
    if (ch.sideEnding && !units[ch.sideEnding.unit]) report(file, `sideEnding: unknown unit '${ch.sideEnding.unit}'`);
    if (ch.reward) checkItems(file, "reward", [ch.reward]);
    if (ch.objective.type === "defeat") {
      const target = ch.objective.target;
      if (!ch.enemies.some((e) => e.spawn === target)) report(file, `objective: no enemy with spawn '${target}' to defeat`);
    }
    ch.reinforcements.forEach((e, i) => checkEnemy(e, `reinforcements[${i}]`));
    [...ch.enemies, ...ch.reinforcements].forEach((e) => {
      if (e.guard && !ch.enemies.some((w) => w.spawn === e.guard && w.spawn !== e.spawn)) report(file, `${e.spawn}: no enemy with spawn '${e.guard}' to guard`);
    });

    ch.villages.forEach((v, i) => {
      object(`villages[${i}]`, v.at);
      if (v.item) checkItems(file, `villages[${i}]`, [v.item]);
    });
    ch.mapShops.forEach((m, i) => {
      const obj = object(`mapShops[${i}]`, m.at);
      checkItems(file, `mapShops[${i}]`, m.items);
      for (const id of m.items) if (items[id] && !items[id].price) report(file, `mapShops[${i}]: '${id}' has no price`);
      if (obj && map && map.map.terrain[obj.pos.y * map.map.width + obj.pos.x] !== "shop") report(file, `mapShops[${i}]: object '${m.at}' is not on a shop tile`);
    });
    ch.chests.forEach((c, i) => {
      const obj = object(`chests[${i}]`, c.at);
      checkItems(file, `chests[${i}]`, [c.item]);
      const t = obj && map ? terrain[map.map.terrain[obj.pos.y * map.map.width + obj.pos.x]!] : undefined;
      if (obj && t?.lock !== "chest") report(file, `chests[${i}]: object '${c.at}' is not on a chest tile`);
    });
    for (const [part, lines] of [["intro", ch.intro], ["outro", ch.outro]] as const) {
      lines.forEach((l, i) => {
        for (const id of [l.if, l.unless, ...(l.fallback ?? [])]) if (id && !units[id]) report(file, `${part}[${i}]: unknown unit '${id}'`);
      });
    }
    ch.talks.forEach((t, i) => {
      if (!units[t.from]) report(file, `talks[${i}]: unknown unit '${t.from}'`);
      const target = ch.enemies.find((e) => e.spawn === t.to);
      if (!target) report(file, `talks[${i}]: no enemy with spawn '${t.to}'`);
      else if (t.recruit && !target.unit) report(file, `talks[${i}]: only a named enemy (with \`unit\`) can be recruited`);
    });

    if ("at" in ch.objective && map && !map.objects.has(ch.objective.at)) {
      report(file, `objective: map '${ch.map}' has no object named '${ch.objective.at}'`);
    }
  }

  // Chapters form a chain through `next`, which may fork (`branches`) and join again; the
  // first chapter is the one nothing leads to.
  // Side chapters hang off the road (`side.after`) and lead back onto it; no route runs through them.
  const leadsTo = (ch: ChapterDef) => (ch.side ? [] : [...(ch.next ? [ch.next] : []), ...ch.branches]);
  for (const ch of Object.values(chapters)) {
    for (const id of leadsTo(ch)) if (!chapters[id]) report(`content/chapters`, `chapter '${ch.id}' leads to unknown chapter '${id}'`);
    if (ch.branches.length > 0 && !ch.next) report(`content/chapters/${ch.id}.json`, "branches: a fork needs `next` too");
    if (ch.side) {
      const file = `content/chapters/${ch.id}.json`;
      const after = chapters[ch.side.after];
      if (!after) report(file, `side: unknown chapter '${ch.side.after}'`);
      else if (after.side || after.branches.length > 0) report(file, "side: must follow a chapter on the road that doesn't fork");
      else if (ch.next !== after.next) report(file, `side: must lead where '${after.id}' does ('${after.next ?? "the end"}')`);
      if (ch.branches.length > 0) report(file, "side: a side chapter can't fork");
      const u = ch.side.unlock;
      if (u && "alive" in u && !units[u.alive]) report(file, `side: unknown unit '${u.alive}'`);
      if (u && "villagesSaved" in u && !chapters[u.villagesSaved]) report(file, `side: unknown chapter '${u.villagesSaved}'`);
    }
  }
  const targets = new Set(Object.values(chapters).flatMap(leadsTo));
  const actOf = (id: string) => chapters[id]?.act ?? 1;
  const allStarts = Object.keys(chapters).filter((id) => !targets.has(id) && !chapters[id]!.side);
  const starts = allStarts.filter((id) => actOf(id) === 1);
  const sequelStarts = allStarts.filter((id) => actOf(id) === 2);
  const prequelStarts = allStarts.filter((id) => actOf(id) === 0);
  const sealStarts = allStarts.filter((id) => actOf(id) === 3);
  if (Object.keys(chapters).length === 0) report("content/chapters", "no chapters found");
  else if (starts.length !== 1) report("content/chapters", `expected exactly one first chapter, found: ${starts.join(", ") || "none (cycle)"}`);
  if (sequelStarts.length > 1) report("content/chapters", `expected at most one first chapter of act 2, found: ${sequelStarts.join(", ")}`);
  if (prequelStarts.length > 1) report("content/chapters", `expected at most one first chapter of act 0, found: ${prequelStarts.join(", ")}`);
  if (sealStarts.length > 1) report("content/chapters", `expected at most one first chapter of act 3, found: ${sealStarts.join(", ")}`);
  for (const ch of Object.values(chapters)) {
    for (const id of [...leadsTo(ch), ...(ch.side ? [ch.side.after] : [])]) {
      if (chapters[id] && actOf(id) !== actOf(ch.id)) report(`content/chapters/${ch.id}.json`, `leads across acts, to '${id}'`);
    }
  }

  const routes = starts.length === 1 ? campaignRoutes(chapters, starts[0]!, (m) => report("content/chapters", m)) : [];
  const sequelRoutes = sequelStarts.length === 1 ? campaignRoutes(chapters, sequelStarts[0]!, (m) => report("content/chapters", m)) : [];
  const prequelRoutes = prequelStarts.length === 1 ? campaignRoutes(chapters, prequelStarts[0]!, (m) => report("content/chapters", m)) : [];
  const sealRoutes = sealStarts.length === 1 ? campaignRoutes(chapters, sealStarts[0]!, (m) => report("content/chapters", m)) : [];
  // Every route keeps the chapter numbers: a chapter is as far along on every route through it.
  const depth = new Map<string, number>();
  for (const route of [...routes, ...sequelRoutes, ...prequelRoutes, ...sealRoutes]) {
    route.forEach((id, i) => {
      if (depth.has(id) && depth.get(id) !== i) report(`content/chapters/${id}.json`, `chapter ${depth.get(id)! + 1} on one route but ${i + 1} on another`);
      depth.set(id, i);
    });
  }
  for (const id of Object.keys(chapters)) {
    if (routes.length > 0 && !depth.has(id) && !chapters[id]!.side) report(`content/chapters/${id}.json`, "no route leads to this chapter");
  }

  for (const ch of Object.values(chapters)) {
    for (const [part, lines] of [["intro", ch.intro], ["outro", ch.outro]] as const) {
      lines.forEach((l, i) => {
        if (l.after && !chapters[l.after]) report(`content/chapters/${ch.id}.json`, `${part}[${i}]: unknown chapter '${l.after}'`);
      });
    }
  }

  // Walk each route, side chapters included: every unit is recruited once, and a lord is
  // present from the start.
  const sides = Object.values(chapters).filter((c) => c.side);
  // The sequel follows every road of the first campaign: nobody joins twice across both.
  // The prequel's army is its own, and so is the Serpent Seal's.
  const walks = [...(sequelRoutes.length > 0 ? routes.flatMap((r) => sequelRoutes.map((s) => [...r, ...s])) : routes), ...prequelRoutes, ...sealRoutes];
  for (const route of walks) {
    const recruited = new Map<string, string>();
    for (const id of route.flatMap((r) => [r, ...sides.filter((c) => c.side!.after === r).map((c) => c.id)])) {
      const talkRecruits = chapters[id]!.talks.flatMap((t) =>
        t.recruit ? (chapters[id]!.enemies.find((e) => e.spawn === t.to)?.unit ?? []) : [],
      );
      for (const u of [...chapters[id]!.recruits, ...talkRecruits]) {
        if (recruited.has(u)) report(`content/chapters/${id}.json`, `recruits: '${u}' already joined in ${recruited.get(u)}`);
        recruited.set(u, id);
      }
    }
  }
  for (const first of starts.length === 1 ? [...starts, ...prequelStarts, ...sealStarts] : []) {
    const ch = chapters[first]!;
    if (!ch.recruits.some((u) => units[u]?.isLord || u === ch.lord)) report(`content/chapters/${first}.json`, "recruits: the first chapter must recruit a lord");
  }
  for (const ch of Object.values(chapters)) {
    if (ch.lord && !ch.recruits.includes(ch.lord)) report(`content/chapters/${ch.id}.json`, `lord: '${ch.lord}' must be among its recruits`);
  }

  // --- Supports ------------------------------------------------------------

  const supports: SupportDef[] = [];
  const pairs = new Set<string>();
  (parse(supportFileSchema, files.supports ?? [], "content/supports.json") ?? []).forEach((s, i) => {
    const [a, b] = s.units;
    const where = `[${i}]`;
    for (const id of s.units) if (!units[id]) report("content/supports.json", `${where}: unknown unit '${id}'`);
    if (a === b) report("content/supports.json", `${where}: a unit can't support itself`);
    const key = [a, b].sort().join("+");
    if (pairs.has(key)) report("content/supports.json", `${where}: ${a} and ${b} are paired twice`);
    pairs.add(key);
    supports.push({ key: pairKey(a, b), units: [a, b], conversations: { C: s.C, B: s.B, A: s.A }, ending: s.ending });
  });

  if (problems.length > 0) throw new ContentError(problems);
  const sequel = sequelStarts.length === 1 ? { first: sequelStarts[0]!, routes: sequelRoutes } : null;
  const prequel = prequelStarts.length === 1 ? { first: prequelStarts[0]!, routes: prequelRoutes } : null;
  const seal = sealStarts.length === 1 ? { first: sealStarts[0]!, routes: sealRoutes } : null;
  return { data, units, chapters, maps, firstChapter: starts[0]!, routes, sequel, prequel, seal, supports };
}

/** Every path from `first` to a chapter with no `next`, `next` before `branches` (cycles are reported). */
function campaignRoutes(chapters: Readonly<Record<string, ChapterDef>>, first: string, report: (message: string) => void): string[][] {
  const routes: string[][] = [];
  const walk = (path: string[]): void => {
    const ch = chapters[path.at(-1)!];
    if (!ch) return;
    const onward = [...(ch.next ? [ch.next] : []), ...ch.branches];
    if (onward.length === 0) return void routes.push(path);
    for (const id of onward) {
      if (path.includes(id)) report(`the chapters loop back to '${id}'`);
      else walk([...path, id]);
    }
  };
  walk([first]);
  return routes;
}
