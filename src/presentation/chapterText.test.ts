import { describe, expect, it } from "vitest";
import { chapterOrder, finishedCampaign } from "../content/campaign";
import { content } from "../content";
import { chapterHeading, chapterSummary, endingPages, skirmishSummary } from "./chapterText";

describe("chapter texts", () => {
  it("names chapters by number and title", () => {
    const first = chapterOrder(content)[0]!;
    expect(chapterHeading(content, first)).toBe(`Chapter 1: ${content.chapters[first]!.title}`);
  });

  it("sums up a won chapter: rank, best unit, the fallen, the save", () => {
    const won = { slot: "slot2", turns: 9, par: 10, fallen: [], best: { name: "Bryn", kills: 4 }, casual: false, cheated: false } as const;
    expect(chapterSummary(won)).toBe("Rank S · 9 turns (par 10)\nBest: Bryn, 4 defeated\nEveryone made it through.\nProgress saved to slot 2.");
    expect(chapterSummary({ ...won, slot: null, turns: 1, par: 1, fallen: ["Bryn"], best: null, cheated: true })).toBe(
      "Rank A · 1 turn (par 1)\nFallen: Bryn.\nProgress is not saved in this run.\nCheats were used in this battle; the save is marked.",
    );
    expect(chapterSummary({ ...won, fallen: ["Bryn", "Ilse"], casual: true })).toContain("Bryn, Ilse fell, and will rejoin");
    expect(chapterSummary({ ...won, gold: { reward: 800, total: 1450 } })).toContain("\nReward: 800 gold (1450 in all)\n");
    expect(chapterSummary({ ...won, gold: { reward: 0, total: 1450 } })).not.toContain("Reward");
  });

  it("sums up a won skirmish: no rank, the reward", () => {
    expect(skirmishSummary({ slot: "slot1", fallen: [], best: { name: "Tove", kills: 3 }, casual: false, cheated: false, gold: { reward: 600, total: 2100 } })).toBe(
      "Best: Tove, 3 defeated\nReward: 600 gold (2100 in all)\nEveryone made it through.\nProgress saved to slot 1.",
    );
  });

  it("ends with a page per survivor, then The End remembering the fallen", () => {
    const pages = endingPages(content, finishedCampaign(content, ["bryn"]));
    expect(pages.at(-1)).toMatchObject({ title: "The End" });
    expect(pages.at(-1)!.text).toContain("In memory of Bryn");
    expect(pages.some((p) => p.title === "Bryn")).toBe(false);
    expect(endingPages(content, finishedCampaign(content)).at(-1)!.text).toContain("Everyone came home.");
  });

  it("adds each survivor's records and the campaign's ranks to the ending", () => {
    const done = finishedCampaign(content);
    const [s, a] = [content.chapters[done.completed[0]!]!, content.chapters[done.completed[1]!]!];
    const campaign = {
      ...done,
      roster: done.roster.map((u) => (u.isLord ? { ...u, records: { chapters: 13, combats: 80, kills: 40 } } : u)),
      history: [
        { chapterId: s.id, turns: s.par, fallen: 0 },
        { chapterId: a.id, turns: a.par + 1, fallen: 0 },
      ],
    };
    const pages = endingPages(content, campaign);
    const lord = done.roster.find((u) => u.isLord)!;
    expect(pages.find((p) => p.title === lord.name)!.text).toMatch(/\n\n13 chapters, 80 fights, 40 enemies defeated\.$/);
    expect(pages.at(-1)!.text).toContain(`${s.par + a.par + 1} turns · 1 of 2 chapters ranked S`);
    // An A pair shares a page, with their fights and enemies counted together.
    const together = endingPages(content, {
      ...campaign,
      roster: campaign.roster.map((u) => (u.id === "bryn" || u.id === "corin" ? { ...u, records: { chapters: 9, combats: 10, kills: 4 } } : u)),
      bonds: { "bryn+corin": { points: 36, rank: "A" } },
    });
    expect(together.find((p) => p.title === "Bryn and Corin")!.text).toMatch(/\n\nTogether: 20 fights, 8 enemies defeated\.$/);
    // Without records (a campaign from before 1.1), the pages are as they were.
    expect(endingPages(content, done).at(-1)!.text).not.toContain("ranked");
  });
});
