// Builds the initial GameState for a chapter from validated content.

import { getItem, isConsumable } from "../engine/items";
import { ignite } from "../engine/terrainFx";
import { MAX_LEVEL } from "../engine/progression";
import { escortees } from "../engine/objectives";
import { RANK_THRESHOLDS, type ClassDef, type GameData, type GameState, type Objective, type Pos, type RankType, type Rect, type Stats, type UnitState } from "../engine/types";
import { campaignAt, chapterNumber, deployedUnits, prepareChapter, type CampaignState } from "./campaign";
import type { ChapterDef, GameContent } from "./load";
import type { ParsedMap } from "./tiled";
import { EXTRA_ENEMIES, pickEnemies } from "./skirmish";
import { floorCrowd } from "./trials";

/** A Trials boss (every tenth floor): stronger than the floor's level. */
const TRIALS_BOSS_BONUS = { hp: 10, str: 3, mag: 3, skl: 3, spd: 2, def: 3, res: 2 } as const;
import { generateGround, type GroundRecipe } from "./mapgen";
import { battleBonds } from "./supports";
import type { EnemySpec } from "./schema";

const STAT_KEYS = ["hp", "str", "mag", "skl", "spd", "lck", "def", "res", "con"] as const;

/**
 * Stats for a generic unit: class base stats plus average growth for each level
 * gained ("auto-levelling", rounded), plus an optional fixed bonus.
 */
export function genericStats(cls: ClassDef, level: number, bonus: { readonly [K in keyof Stats]?: number | undefined } = {}): Stats {
  const out = {} as Record<(typeof STAT_KEYS)[number], number>;
  for (const k of STAT_KEYS) {
    out[k] = Math.max(0, cls.baseStats[k] + Math.round(((level - 1) * cls.growths[k]) / 100) + (bonus[k] ?? 0));
  }
  out.hp = Math.max(1, out.hp);
  return out;
}

/** The battle for the campaign's current chapter; pass a campaign from prepareChapter(). */
export function createBattle(
  content: GameContent,
  campaign: CampaignState,
  seed: number = (Math.random() * 2 ** 32) >>> 0,
): GameState {
  const chapterId = campaign.chapterId;
  const chapter = chapterId ? content.chapters[chapterId] : undefined;
  if (!chapterId || !chapter) throw new Error(`Unknown chapter '${String(chapterId)}'`);
  const parsed = content.maps[chapter.map];
  if (!parsed) throw new Error(`Chapter '${chapterId}' uses missing map '${chapter.map}'`);

  const party = partyOnMap(campaign, parsed);

  // Hard mode (and New Game+) strengthens the enemies, except those who can be talked into joining.
  const recruitable = new Set(chapter.talks.filter((t) => t.recruit).map((t) => t.to));
  const hard = (e: EnemySpec) => campaign.mode === "hard" && !recruitable.has(e.spawn);
  const plus = (e: EnemySpec) => (recruitable.has(e.spawn) ? 0 : (campaign.plus ?? 0));
  // A replay (chapter select) leaves out the characters already in the army, and recruits nobody.
  const inArmy = new Set(campaign.roster.map((u) => u.id));
  const present = (e: EnemySpec) => !(campaign.replay && e.unit && inArmy.has(e.unit));
  const talks = campaign.replay ? [] : chapter.talks;
  const enemies = chapter.enemies.filter(present).map((e) => enemyUnit(content, chapter, e, hard(e), plus(e)));
  const objective = resolveObjective(chapter, content);
  // The unit to escort walks to the goal on its own.
  const escorted = (u: UnitState): UnitState =>
    objective.type === "escort" && escortees(objective).includes(u.id) ? { ...u, ai: u.ai ?? "travel", aiExit: objective.at } : u;
  const allies = chapter.allies.filter(present).map((e) => escorted({ ...enemyUnit(content, chapter, e), id: allyId(e.spawn), faction: "ally" as const }));
  const tide = chapter.tide ? rectTiles(parsed.objects.get(chapter.tide.at)!.rect) : null;
  const objectPos = (name: string) => parsed.objects.get(name)!.pos;

  const bonds = battleBonds(content, campaign, party.map((u) => u.id));
  const state: GameState = {
    ...(bonds.length > 0 ? { bonds } : {}),
    ...(campaign.gold ? { gold: campaign.gold } : {}),
    map: parsed.map,
    units: [...party, ...allies, ...enemies],
    turn: 1,
    phase: "player",
    objective,
    ...(tide && chapter.tide
      ? { tide: { tiles: tide, low: tide.map((p) => parsed.map.terrain[p.y * parsed.map.width + p.x]!), every: chapter.tide.every, high: false } }
      : {}),
    outcome: "ongoing",
    rng: seed,
    convoy: campaign.convoy,
    reinforcements: chapter.reinforcements.filter(present).map((r) => ({ turn: r.turn, unit: enemyUnit(content, chapter, r, hard(r), plus(r)) })),
    villages: chapter.villages.map((v) => ({ at: objectPos(v.at), item: v.item ?? null, ...(v.gold ? { gold: v.gold } : {}), lines: v.lines, visited: false })),
    chests: chapter.chests.map((c) => ({ at: objectPos(c.at), item: c.item })),
    // Frugal (a challenge rule) shuts the shops; a replay keeps them (nothing bought is kept).
    ...(chapter.mapShops.length > 0 && !campaign.rules?.frugal ? { shops: chapter.mapShops.map((m) => ({ at: objectPos(m.at), items: m.items })) } : {}),
    ...(chapter.fog ? { fog: true } : {}),
    ...(chapter.storm ? { storm: { every: chapter.storm.every, blowing: false } } : {}),
    ...(chapter.daylight ? { daylight: { every: chapter.daylight.every, from: chapter.daylight.from, night: chapter.daylight.from === "night" } } : {}),
    ...(campaign.mode === "casual" ? { casual: true } : {}),
    ...(campaign.instantLevel ? { instantLevel: true } : {}),
    talks: talks.map((t) => {
      const target = chapter.enemies.find((e) => e.spawn === t.to)!;
      const def = target.unit ? content.units[target.unit] : undefined;
      return {
        fromId: t.from,
        toId: enemyId(t.to),
        lines: t.lines,
        recruitAs: t.recruit && def ? { id: def.id, growths: def.growths, weaponRanks: def.weaponRanks } : null,
      };
    }),
  };
  // Fire (4.2): forests can burn here; some are burning from the start.
  if (!chapter.fire) return state;
  const burning = chapter.fire.start.flatMap((name) => rectTiles(parsed.objects.get(name)!.rect));
  return ignite(content.data, { ...state, fire: { burning: [] } }, burning).state;
}

/**
 * The battle for the skirmish `prepared` is set up for: the chapter's map, a seeded pick of its
 * ordinary enemies (no bosses or named characters) at the skirmish's level, all coming for the
 * army; rout to win. No villages, chests, talks, reinforcements or fog.
 */
export function skirmishBattle(content: GameContent, prepared: CampaignState): GameState {
  const s = prepared.skirmish;
  const chapter = s ? content.chapters[s.at] : undefined;
  if (!s || !chapter) throw new Error("Not set up for a skirmish");
  if (s.ground) return groundBattle(content, prepared, s.ground);
  const parsed = content.maps[chapter.map]!;
  const party = partyOnMap(prepared, parsed);
  const recruitable = new Set(chapter.talks.map((t) => t.to));
  // Each spawn tile once (reinforcement waves often share one), never a deploy slot.
  const taken = new Set(parsed.deploySlots.map((p) => `${p.x},${p.y}`));
  const candidates = [...chapter.enemies, ...chapter.reinforcements].filter((e) => {
    const p = parsed.objects.get(e.spawn)!.pos;
    const key = `${p.x},${p.y}`;
    if (!e.classId || e.unit || e.boss || recruitable.has(e.spawn) || taken.has(key)) return false;
    taken.add(key);
    return true;
  });
  const enemies = pickEnemies(candidates.length, party.length + EXTRA_ENEMIES, s.seed).map((i) => {
    const { ai: _a, zone: _z, exit: _x, bonus: _b, name: _n, ...plain } = candidates[i]!;
    return enemyUnit(content, chapter, { ...plain, level: s.level });
  });
  const bonds = battleBonds(content, prepared, party.map((u) => u.id));
  return {
    ...(bonds.length > 0 ? { bonds } : {}),
    ...(prepared.gold ? { gold: prepared.gold } : {}),
    map: parsed.map,
    units: [...party, ...enemies],
    turn: 1,
    phase: "player",
    objective: { type: "rout" },
    outcome: "ongoing",
    rng: s.seed,
    convoy: prepared.convoy,
    reinforcements: [],
    villages: [],
    chests: [],
    talks: [],
    ...(prepared.mode === "casual" ? { casual: true } : {}),
    ...(prepared.instantLevel ? { instantLevel: true } : {}),
  };
}

/**
 * A Proving Ground (2.4): a skirmish on a generated map (content/mapgen.ts), against a seeded
 * pick of the ordinary enemies of every chapter the army has won, at the skirmish's level.
 */
function groundBattle(content: GameContent, prepared: CampaignState, recipe: GroundRecipe): GameState {
  const s = prepared.skirmish!;
  const ground = generateGround(recipe, s.seed);
  const party = partyOnMap(prepared, { deploySlots: ground.deploySlots });
  // Every ordinary enemy (no bosses, named or recruitable characters) of the chapters won.
  const pool = prepared.completed
    .filter((id, i, all) => content.chapters[id] && all.indexOf(id) === i)
    .flatMap((id) => {
      const ch = content.chapters[id]!;
      const recruitable = new Set(ch.talks.map((t) => t.to));
      return [...ch.enemies, ...ch.reinforcements]
        .filter((e) => e.classId && !e.unit && !e.boss && !recruitable.has(e.spawn))
        .map((e) => ({ ch, e }));
    });
  // The Trials (3.5) field more enemies every few floors, and a boss on some.
  const extra = s.floor !== undefined ? floorCrowd(s.floor) : EXTRA_ENEMIES;
  const count = Math.min(ground.spawns.length, party.length + extra);
  const enemies = pickEnemies(pool.length, count, s.seed).map((k, i) => {
    const { ch, e } = pool[k]!;
    const { ai: _a, zone: _z, exit: _x, bonus: _b, name: _n, ...plain } = e;
    const unit = { ...enemyUnit(content, ch, { ...plain, level: s.level, ...(s.boss && i === 0 ? { bonus: TRIALS_BOSS_BONUS } : {}) }), id: `enemy_ground${i}`, pos: ground.spawns[i]! };
    return s.boss && i === 0 ? { ...unit, name: "Warden", isBoss: true, trait: s.boss } : unit;
  });
  const bonds = battleBonds(content, prepared, party.map((u) => u.id));
  return {
    ...(bonds.length > 0 ? { bonds } : {}),
    ...(prepared.gold ? { gold: prepared.gold } : {}),
    map: ground.map,
    ...(ground.fire ? { fire: { burning: [] } } : {}),
    ...(ground.daylight ? { daylight: ground.daylight } : {}),
    units: [...party, ...enemies],
    turn: 1,
    phase: "player",
    objective: { type: "rout" },
    outcome: "ongoing",
    rng: s.seed,
    convoy: prepared.convoy,
    reinforcements: [],
    villages: [],
    chests: [],
    talks: [],
    ...(prepared.mode === "casual" ? { casual: true } : {}),
    ...(prepared.instantLevel ? { instantLevel: true } : {}),
  };
}

/** The deployed units on the map's deploy slots, in deployment order, at full HP. */
function partyOnMap(campaign: CampaignState, parsed: Pick<ParsedMap, "deploySlots">): UnitState[] {
  return deployedUnits(campaign, parsed.deploySlots.length).map(
    (u, i): UnitState => ({
      id: u.id,
      name: u.name,
      classId: u.classId,
      faction: "player",
      level: u.level,
      exp: u.exp,
      pos: parsed.deploySlots[i]!,
      hp: u.stats.hp,
      stats: u.stats,
      growths: u.growths,
      inventory: u.inventory,
      weaponRanks: u.weaponRanks,
      hasActed: false,
      hasMoved: false,
      ...(u.isLord ? { isLord: true } : {}),
    }),
  );
}

const enemyId = (spawn: string) => `enemy_${spawn}`;
const allyId = (spawn: string) => `ally_${spawn}`;

/** Hard mode: generic enemies are this many levels higher (one in the first chapters)… */
export const HARD_LEVELS = 2;
const HARD_EASY_CHAPTERS = 3;
/** …and named enemies (bosses) get these stats on top. */
export const HARD_BONUS: Readonly<Partial<Stats>> = { hp: 4, str: 2, mag: 2, skl: 2, spd: 2, def: 2, res: 1 };

/** An enemy (or reinforcement) on its spawn tile: a generic unit or a named character. */
/** New Game+: generic enemies are this many levels higher for each round (named ones get HARD_BONUS). */
export const PLUS_LEVELS = 2;

function enemyUnit(content: GameContent, chapter: ChapterDef, e: EnemySpec, hard = false, plus = 0): UnitState {
  const parsed = content.maps[chapter.map]!;
  const def = e.unit ? content.units[e.unit]! : undefined;
  const classId = def?.classId ?? e.classId!;
  const cls = content.data.classes[classId]!;
  // Promoted enemies are already the elite: one level more is plenty for them.
  const extra = chapterNumber(content, chapter.id) <= HARD_EASY_CHAPTERS || cls.tier === 2 ? Math.min(1, chapter.hardLevels ?? 1) : (chapter.hardLevels ?? HARD_LEVELS);
  const level = Math.min(MAX_LEVEL, (def?.level ?? e.level!) + (hard && !def ? extra : 0) + (def ? 0 : plus * PLUS_LEVELS));
  const bonusRounds = (hard ? 1 : 0) + plus;
  const stats = def ? addStats(def.stats, HARD_BONUS, bonusRounds) : genericStats(cls, level, e.bonus);
  const items = e.items ?? def?.items ?? [];
  return {
    id: enemyId(e.spawn),
    name: e.name ?? def?.name ?? cls.name,
    classId,
    faction: "enemy",
    level,
    exp: 0,
    pos: parsed.objects.get(e.spawn)!.pos,
    hp: stats.hp,
    stats,
    inventory: stacks(content, items),
    weaponRanks: ranksFor(content.data, items),
    hasActed: false,
    hasMoved: false,
    ...(e.ai ? { ai: e.ai } : {}),
    ...(e.zone ? { aiZone: parsed.objects.get(e.zone)!.rect } : {}),
    ...(e.exit ? { aiExit: rectTiles(parsed.objects.get(e.exit)!.rect) } : {}),
    ...(e.group ? { aiGroup: e.group } : {}),
    ...(e.guard ? { aiGuard: enemyId(e.guard) } : {}),
    // Hard: every enemy weighs the counter before it attacks.
    ...(hard ? { cautious: true } : {}),
    ...(e.boss ? { isBoss: true } : {}),
    ...(e.trait ? { trait: e.trait } : {}),
    // Hard: the elite (promoted enemies and bosses) fight with their class skills.
    ...(hard && (cls.tier === 2 || e.boss) ? { skilled: true } : {}),
  };
}

const addStats = (s: Stats, bonus: Readonly<Partial<Stats>>, times = 1): Stats =>
  Object.fromEntries(STAT_KEYS.map((k) => [k, s[k] + (bonus[k] ?? 0) * times])) as Stats;

const stacks = (content: GameContent, ids: readonly string[]) =>
  ids.map((itemId) => ({ itemId, uses: content.data.items[itemId]!.uses }));

/** Generic units get exactly the weapon ranks their items require. */
function ranksFor(data: GameData, itemIds: readonly string[]): Partial<Record<RankType, number>> {
  const ranks: Partial<Record<RankType, number>> = {};
  for (const id of itemIds) {
    const item = getItem(data, id);
    if (isConsumable(item)) continue;
    ranks[item.kind] = Math.max(ranks[item.kind] ?? 0, RANK_THRESHOLDS[item.rank]);
  }
  return ranks;
}

function resolveObjective(chapter: ChapterDef, content: GameContent): Objective {
  const o = chapter.objective;
  switch (o.type) {
    case "rout":
      return { type: "rout" };
    case "survive":
      return { type: "survive", turns: o.turns };
    case "seize":
      return { type: "seize", at: content.maps[chapter.map]!.objects.get(o.at)!.pos };
    case "defeat":
      return { type: "defeat", targetId: enemyId(o.target) };
    case "defend":
      return { type: "defend", at: content.maps[chapter.map]!.objects.get(o.at)!.pos, turns: o.turns };
    case "arrive":
      return { type: "arrive", at: content.maps[chapter.map]!.objects.get(o.at)!.pos };
    case "escape":
      return { type: "escape", at: rectTiles(content.maps[chapter.map]!.objects.get(o.at)!.rect) };
    case "escort":
      return {
        type: "escort",
        unitId: allyId(o.unit),
        at: rectTiles(content.maps[chapter.map]!.objects.get(o.at)!.rect),
        ...(o.others ? { others: o.others.map(allyId) } : {}),
      };
  }
}

/** Every tile of a rectangle, row by row. */
const rectTiles = (r: Rect): Pos[] => Array.from({ length: r.w * r.h }, (_, i) => ({ x: r.x + (i % r.w), y: r.y + Math.floor(i / r.w) }));

/** A fresh battle for any chapter, with everyone recruited up to it (dev and tests). */
export function chapterBattle(content: GameContent, chapterId: string, seed?: number): GameState {
  return createBattle(content, prepareChapter(content, campaignAt(content, chapterId)), seed);
}
