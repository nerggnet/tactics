// The words around the battles: chapter headings, the summary after a victory, and the
// ending's pages.

import { chapterNumber, epilogue, type CampaignState } from "../content/campaign";
import type { GameContent } from "../content/load";
import type { SlotId } from "../platform/saveFormat";
import { chapterRank, rankOf, recordsLine } from "../content/records";

/** "Chapter 3: Hold the Pass". */
export function chapterHeading(content: GameContent, chapterId: string): string {
  return `Chapter ${chapterNumber(content, chapterId)}: ${content.chapters[chapterId]!.title}`;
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
};

/** The message after a won chapter: turns and rank, who did best, who fell, where it was saved. */
export function chapterSummary(s: ChapterSummary): string {
  const rank = chapterRank(s.par, { turns: s.turns, fallen: s.fallen.length });
  return [
    `Rank ${rank} · ${s.turns} ${s.turns === 1 ? "turn" : "turns"} (par ${s.par})`,
    ...(s.best ? [`Best: ${s.best.name}, ${s.best.kills} defeated`] : []),
    ...(s.gold && s.gold.reward > 0 ? [`Reward: ${s.gold.reward} gold (${s.gold.total} in all)`] : []),
    s.fallen.length === 0
      ? "Everyone made it through."
      : s.casual
        ? `${s.fallen.join(", ")} fell, and will rejoin for the next chapter.`
        : `Fallen: ${s.fallen.join(", ")}.`,
    s.slot ? `Progress saved to slot ${s.slot.slice(-1)}.` : "Progress is not saved in this run.",
    ...(s.cheated ? ["Cheats were used in this battle; the save is marked."] : []),
  ].join("\n");
}

/** The message after a won skirmish: who did best, the reward, who fell, where it was saved. */
export function skirmishSummary(s: Omit<ChapterSummary, "turns" | "par">): string {
  return [
    ...(s.best ? [`Best: ${s.best.name}, ${s.best.kills} defeated`] : []),
    ...(s.gold && s.gold.reward > 0 ? [`Reward: ${s.gold.reward} gold (${s.gold.total} in all)`] : []),
    s.fallen.length === 0
      ? "Everyone made it through."
      : s.casual
        ? `${s.fallen.join(", ")} fell, and will rejoin for the next battle.`
        : `Fallen: ${s.fallen.join(", ")}.`,
    s.slot ? `Progress saved to slot ${s.slot.slice(-1)}.` : "Progress is not saved in this run.",
    ...(s.cheated ? ["Cheats were used in this battle; the save is marked."] : []),
  ].join("\n");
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
        line = `Together: ${fights} ${fights === 1 ? "fight" : "fights"}, ${kills} ${kills === 1 ? "enemy" : "enemies"} defeated`;
      }
      return { title: e.name, text: line ? `${e.text}\n\n${line}.` : e.text };
    }),
    {
      title: "The End",
      text: [
        "Thank you for playing!",
        fallen.length > 0 ? `In memory of ${fallen.join(", ")}.` : "Everyone came home.",
        ...(ranks.length > 0 ? [`${turns} turns · ${ranks.filter((r) => r === "S").length} of ${ranks.length} chapters ranked S`] : []),
        ...(campaign.cheated ? ["(Cheats were used in this playthrough.)"] : []),
      ].join("\n\n"),
    },
  ];
}
