// Builds the initial GameState for a chapter from validated content.

import { getItem, isConsumable } from "../engine/items";
import { RANK_THRESHOLDS, type ClassDef, type GameData, type GameState, type Objective, type RankType, type Stats, type UnitState } from "../engine/types";
import type { ChapterDef, GameContent } from "./load";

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

export function createBattle(
  content: GameContent,
  chapterId: string,
  seed: number = (Math.random() * 2 ** 32) >>> 0,
): GameState {
  const chapter = content.chapters[chapterId];
  if (!chapter) throw new Error(`Unknown chapter '${chapterId}'`);
  const parsed = content.maps[chapter.map];
  if (!parsed) throw new Error(`Chapter '${chapterId}' uses missing map '${chapter.map}'`);

  const party = chapter.party.map((id, i): UnitState => {
    const def = content.units[id]!;
    return {
      id: def.id,
      name: def.name,
      classId: def.classId,
      faction: "player",
      level: def.level,
      exp: 0,
      pos: parsed.deploySlots[i]!,
      hp: def.stats.hp,
      stats: def.stats,
      growths: def.growths,
      inventory: stacks(content, def.items),
      weaponRanks: def.weaponRanks,
      hasActed: false,
      hasMoved: false,
      ...(def.isLord ? { isLord: true } : {}),
    };
  });

  const enemies = chapter.enemies.map((e): UnitState => {
    const cls = content.data.classes[e.classId]!;
    const stats = genericStats(cls, e.level, e.bonus);
    return {
      id: `enemy_${e.spawn}`,
      name: e.name ?? cls.name,
      classId: e.classId,
      faction: "enemy",
      level: e.level,
      exp: 0,
      pos: parsed.objects.get(e.spawn)!.pos,
      hp: stats.hp,
      stats,
      inventory: stacks(content, e.items),
      weaponRanks: ranksFor(content.data, e.items),
      hasActed: false,
      hasMoved: false,
      ...(e.ai ? { ai: e.ai } : {}),
      ...(e.boss ? { isBoss: true } : {}),
    };
  });

  return {
    map: parsed.map,
    units: [...party, ...enemies],
    turn: 1,
    phase: "player",
    objective: resolveObjective(chapter, content),
    outcome: "ongoing",
    rng: seed,
    convoy: stacks(content, chapter.convoy),
  };
}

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
  }
}
