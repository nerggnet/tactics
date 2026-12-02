// The words around the battles: chapter headings, the summary after a victory, and the
// ending's pages.

import { chapterNumber, epilogue, type CampaignState } from "../content/campaign";
import type { GameContent } from "../content/load";
import type { SlotId } from "../platform/saveFormat";

/** "Chapter 3: Hold the Pass". */
export function chapterHeading(content: GameContent, chapterId: string): string {
  return `Chapter ${chapterNumber(content, chapterId)}: ${content.chapters[chapterId]!.title}`;
}

/** The message after a won chapter: where it was saved, who fell, whether cheats were used. */
export function chapterSummary(slot: SlotId | null, fallen: readonly string[], casual: boolean, cheated: boolean): string {
  return [
    slot ? `Progress saved to slot ${slot.slice(-1)}.` : "Progress is not saved in this run.",
    fallen.length === 0
      ? "Everyone made it through."
      : casual
        ? `${fallen.join(", ")} fell, and will rejoin for the next chapter.`
        : `Fallen: ${fallen.join(", ")}.`,
    ...(cheated ? ["Cheats were used in this battle; the save is marked."] : []),
  ].join("\n");
}

/** After the final chapter: one page per surviving character, then "The End". */
export function endingPages(content: GameContent, campaign: CampaignState): Array<{ title: string; text: string }> {
  const { endings, fallen } = epilogue(content, campaign);
  return [
    ...endings.map((e) => ({ title: e.name, text: e.text })),
    {
      title: "The End",
      text: [
        "Thank you for playing!",
        fallen.length > 0 ? `In memory of ${fallen.join(", ")}.` : "Everyone came home.",
        ...(campaign.cheated ? ["(Cheats were used in this playthrough.)"] : []),
      ].join("\n\n"),
    },
  ];
}
