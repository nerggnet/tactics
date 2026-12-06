import { describe, expect, it } from "vitest";
import { content } from ".";
import { campaignAt, chapterNumber, epilogue, finishChapter, lastChapter, newSeal, prepareChapter } from "./campaign";
import { createBattle } from "./battle";

describe("The Serpent Seal (5.0)", () => {
  it("is a campaign of its own: six chapters, numbered from 1, led by Caius", () => {
    expect(content.seal?.routes[0]).toEqual(["ss1", "ss2", "ss3", "ss4", "ss5", "ss6"]);
    expect(chapterNumber(content, "ss1")).toBe(1);
    expect(chapterNumber(content, "ss6")).toBe(6);
    const c = prepareChapter(content, newSeal(content));
    expect(c).toMatchObject({ chapterId: "ss1", seal: true });
    expect(c.roster.find((u) => u.id === "caius")?.isLord).toBe(true);
    expect(c.roster.filter((u) => u.isLord).map((u) => u.id)).toEqual(["caius"]);
    expect(lastChapter(content, c)).toBe("ss6");
  });

  it("Caius isn't a lord in the first campaign, where he joins at Varn Keep", () => {
    expect(content.units.caius!.isLord).toBe(false);
    const keep = campaignAt(content, "ch13");
    expect(keep.roster.find((u) => u.id === "caius")?.isLord ?? false).toBe(false);
  });

  it("uses the living terrain: fire in Harrowdale, night in Saltreach and on the road to Varn Keep", () => {
    const at = (id: string) => createBattle(content, prepareChapter(content, campaignAt(content, id)), 1);
    expect(at("ss2").fire?.burning.length).toBeGreaterThan(0);
    expect(at("ss4").daylight).toMatchObject({ night: true, every: 4 });
    expect(at("ss6").daylight).toMatchObject({ night: false, every: 3 });
    expect(at("ss3").map.terrain.filter((t) => t === "old_bridge").length).toBe(4);
    expect(at("ss5").map.terrain.filter((t) => t === "cracked_wall").length).toBeGreaterThan(0);
  });

  it("ends with the Seal's own endings", () => {
    const c = campaignAt(content, "ss6");
    const done = finishChapter(content, prepareChapter(content, c), createBattle(content, prepareChapter(content, c), 1));
    expect(done.chapterId).toBeNull();
    expect(done.seal).toBe(true);
    const caius = epilogue(content, done).endings.find((e) => e.unitIds.includes("caius"));
    expect(caius?.text).toBe(content.units.caius!.sealEnding);
  });
});
