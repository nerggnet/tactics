// Chapter ranks and unit records: how well a chapter went, and what each unit has done.
// Plain rules over campaign data, so the summary, the ending and tests agree.

import type { ChapterResult, RosterUnit } from "./campaign";
import type { GameContent } from "./load";
import type { Tally } from "../engine/types";

export const RANKS = ["S", "A", "B", "C", "D"] as const;
export type ChapterRank = (typeof RANKS)[number];

/**
 * A chapter's rank: S for winning within par with nobody fallen, one rank lower for going
 * over par, another for taking more than half as long again, and one for each fallen unit.
 */
export function chapterRank(par: number, result: Pick<ChapterResult, "turns" | "fallen">): ChapterRank {
  const slow = result.turns <= par ? 0 : result.turns <= Math.floor(par * 1.5) ? 1 : 2;
  return RANKS[Math.min(RANKS.length - 1, slow + result.fallen)]!;
}

/** The rank of a won chapter; null if the chapter no longer exists. */
export function rankOf(content: GameContent, result: ChapterResult): ChapterRank | null {
  const chapter = content.chapters[result.chapterId];
  return chapter ? chapterRank(chapter.par, result) : null;
}

/** The unit (by id) that defeated the most enemies in a battle; null if nobody did. */
export function mostKills(tally: Readonly<Record<string, Tally>> | undefined): { unitId: string; kills: number } | null {
  let best: { unitId: string; kills: number } | null = null;
  for (const [unitId, t] of Object.entries(tally ?? {})) if (t.kills > (best?.kills ?? 0)) best = { unitId, kills: t.kills };
  return best;
}

/** "9 chapters, 41 fights, 17 enemies defeated"; null before a unit's first chapter. */
export function recordsLine(u: Pick<RosterUnit, "records">): string | null {
  const r = u.records;
  if (!r) return null;
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  return `${n(r.chapters, "chapter", "chapters")}, ${n(r.combats, "fight", "fights")}, ${n(r.kills, "enemy", "enemies")} defeated`;
}
