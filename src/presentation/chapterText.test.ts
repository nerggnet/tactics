import { describe, expect, it } from "vitest";
import { chapterOrder, finishedCampaign } from "../content/campaign";
import { content } from "../content";
import { chapterHeading, chapterSummary, endingPages } from "./chapterText";

describe("chapter texts", () => {
  it("names chapters by number and title", () => {
    const first = chapterOrder(content)[0]!;
    expect(chapterHeading(content, first)).toBe(`Chapter 1: ${content.chapters[first]!.title}`);
  });

  it("sums up a won chapter", () => {
    expect(chapterSummary("slot2", [], false, false)).toBe("Progress saved to slot 2.\nEveryone made it through.");
    expect(chapterSummary(null, ["Bryn"], false, true)).toBe(
      "Progress is not saved in this run.\nFallen: Bryn.\nCheats were used in this battle; the save is marked.",
    );
    expect(chapterSummary("slot1", ["Bryn", "Ilse"], true, false)).toContain("Bryn, Ilse fell, and will rejoin");
  });

  it("ends with a page per survivor, then The End remembering the fallen", () => {
    const pages = endingPages(content, finishedCampaign(content, ["bryn"]));
    expect(pages.at(-1)).toMatchObject({ title: "The End" });
    expect(pages.at(-1)!.text).toContain("In memory of Bryn");
    expect(pages.some((p) => p.title === "Bryn")).toBe(false);
    expect(endingPages(content, finishedCampaign(content)).at(-1)!.text).toContain("Everyone came home.");
  });
});
