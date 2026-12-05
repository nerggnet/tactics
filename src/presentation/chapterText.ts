// The words around the battles: chapter headings, the summary after a victory, and the
// ending's pages.

import { chapterTag, epilogue, type CampaignState } from "../content/campaign";
import type { GameContent } from "../content/load";
import type { SlotId } from "../platform/saveFormat";
import { chapterRank, rankOf, recordsLine } from "../content/records";
import { t } from "./strings";

/** "Chapter 3: Hold the Pass". */
export function chapterHeading(content: GameContent, chapterId: string): string {
  return t("chapter.heading", { tag: chapterTag(content, chapterId), title: content.chapters[chapterId]!.title });
}

export type ChapterSummary = {
  /** Where progress was saved; null for unsaved (development) runs. */
  readonly slot: SlotId | null;
  readonly turns: number;
  readonly par: number;
  readonly fallen: readonly string[];
  /** The unit that defeated the most enemies, if anyone did. */
  readonly best: { readonly name: string; readonly kills: number } | null;
  readonly casual: boolean;
  readonly cheated: boolean;
  /** Gold paid for the victory, and what the army has now. */
  readonly gold?: { readonly reward: number; readonly total: number };
  /** An item given for the victory (its name). */
  readonly item?: string;
};

/** The message after a won chapter: turns and rank, who did best, who fell, where it was saved. */
export function chapterSummary(s: ChapterSummary): string {
  const rank = chapterRank(s.par, { turns: s.turns, fallen: s.fallen.length });
  return [
    t(s.turns === 1 ? "chapter.rankTurn" : "chapter.rankTurns", { rank, turns: s.turns, par: s.par }),
    ...summaryLines(s, "chapter.rejoinChapter"),
  ].join("\n");
}

/** The message after a won skirmish: who did best, the reward, who fell, where it was saved. */
export function skirmishSummary(s: Omit<ChapterSummary, "turns" | "par">): string {
  return summaryLines(s, "chapter.rejoinBattle").join("\n");
}

/** A won battle's lines after the rank: who did best, the reward, who fell, where it was saved. */
function summaryLines(s: Omit<ChapterSummary, "turns" | "par">, rejoin: "chapter.rejoinChapter" | "chapter.rejoinBattle"): string[] {
  const names = s.fallen.join(", ");
  return [
    ...(s.best ? [t("chapter.best", { name: s.best.name, kills: s.best.kills })] : []),
    ...(s.gold && s.gold.reward > 0 ? [t("chapter.reward", { reward: s.gold.reward, total: s.gold.total })] : []),
    ...(s.item ? [t("chapter.rewardItem", { item: s.item })] : []),
    s.fallen.length === 0 ? t("chapter.everyone") : s.casual ? t(rejoin, { names }) : t("chapter.fallen", { names }),
    s.slot ? t("chapter.saved", { n: s.slot.slice(-1) }) : t("chapter.notSaved"),
    ...(s.cheated ? [t("chapter.cheated")] : []),
  ];
}

/** After the final chapter: one page per surviving character, then "The End". */
export function endingPages(content: GameContent, campaign: CampaignState): Array<{ title: string; text: string }> {
  const { endings, fallen } = epilogue(content, campaign);
  const unit = (id: string) => campaign.roster.find((u) => u.id === id);
  const ranks = (campaign.history ?? []).map((r) => rankOf(content, r)).filter((r) => r !== null);
  const turns = (campaign.history ?? []).reduce((sum, r) => sum + r.turns, 0);
  return [
    ...endings.map((e) => {
      const records = e.unitIds.map((id) => unit(id)?.records).filter((r) => r !== undefined);
      let line: string | null = null;
      if (e.unitIds.length === 1) line = recordsLine({ ...(records[0] ? { records: records[0] } : {}) });
      else if (records.length > 0) {
        // A pair's shared ending counts their fights and enemies together.
        const fights = records.reduce((n, r) => n + r.combats, 0);
        const kills = records.reduce((n, r) => n + r.kills, 0);
        line = t("chapter.together", {
          fights,
          fightsWord: t(fights === 1 ? "chapter.fight" : "chapter.fights"),
          kills,
          killsWord: t(kills === 1 ? "chapter.enemy" : "chapter.enemies"),
        });
      }
      return { title: e.name, text: line ? `${e.text}\n\n${line}.` : e.text };
    }),
    {
      title: t("chapter.theEnd"),
      text: [
        t("chapter.thanks"),
        fallen.length > 0 ? t("chapter.inMemory", { names: fallen.join(", ") }) : t("chapter.cameHome"),
        ...(ranks.length > 0 ? [t("chapter.ranks", { turns, s: ranks.filter((r) => r === "S").length, count: ranks.length })] : []),
        ...(campaign.cheated ? [t("chapter.cheatedRun")] : []),
      ].join("\n\n"),
    },
  ];
}
