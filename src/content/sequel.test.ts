import { describe, expect, it } from "vitest";
import { chapterBattle, createBattle } from "./battle";
import {
  canStartSequel,
  chapterNumber,
  chapterTag,
  epilogue,
  finishChapter,
  finishedCampaign,
  lastChapter,
  prepareChapter,
  SEQUEL_GOLD,
  sequelFinished,
  startSequel,
} from "./campaign";
import { content } from "./index";

const road = content.sequel!.routes[0]!;

describe("The Regent's Shadow", () => {
  it("is its own road of eight chapters, numbered on from the first campaign", () => {
    expect(content.sequel!.first).toBe("rs1");
    expect(road).toEqual(["rs1", "rs2", "rs3", "rs4", "rs5", "rs6", "rs7", "rs8"]);
    expect(content.routes.every((r) => !r.some((id) => road.includes(id)))).toBe(true);
    expect(chapterNumber(content, "rs1")).toBe(content.routes[0]!.length + 1);
    expect(chapterTag(content, "rs8")).toBe(String(content.routes[0]!.length + 8));
  });

  it("starts from a finished campaign with its army, and only once", () => {
    const done = finishedCampaign(content, ["rook"]);
    expect(canStartSequel(content, done)).toBe(true);
    const started = startSequel(content, { ...done, gold: 100 });
    expect(started).toMatchObject({ chapterId: "rs1", sequel: true, gold: 100 + SEQUEL_GOLD });
    expect(started.roster).toEqual(done.roster);
    expect(started.roster.find((u) => u.id === "rook")!.status).toBe("dead");
    expect(canStartSequel(content, started)).toBe(false);
    expect(canStartSequel(content, { ...started, chapterId: null })).toBe(false);
    expect(canStartSequel(content, { ...done, lost: "ch5" })).toBe(false);
  });

  it("goes on chapter by chapter, and its end changes the epilogue", () => {
    let c = startSequel(content, finishedCampaign(content));
    for (const id of road) {
      const prepared = prepareChapter(content, c);
      expect(prepared.chapterId).toBe(id);
      c = finishChapter(content, prepared, createBattle(content, prepared, 7));
      expect(c.sequel).toBe(true);
    }
    expect(c.chapterId).toBeNull();
    expect(sequelFinished(content, c)).toBe(true);
    expect(lastChapter(content, c)).toBe("rs8");
    expect(c.roster.map((u) => u.id)).toEqual(expect.arrayContaining(["halla"]));
    const aren = epilogue(content, c).endings.find((e) => e.unitIds.includes("aren"))!;
    expect(aren.text).toBe(content.units.aren!.sequelEnding);
    const before = epilogue(content, finishedCampaign(content)).endings.find((e) => e.unitIds.includes("aren"))!;
    expect(before.text).toBe(content.units.aren!.ending);
  });

  it("has a battle for every chapter, Corra to talk over and Halla joining", () => {
    for (const id of road) expect(chapterBattle(content, id, 1).units.some((u) => u.faction === "enemy")).toBe(true);
    expect(content.chapters.rs2!.recruits).toEqual(["halla"]);
    expect(content.chapters.rs5!.talks).toMatchObject([{ from: "aren", to: "corra", recruit: true }]);
  });
});
