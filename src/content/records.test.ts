import { describe, expect, it } from "vitest";
import { content } from "./index";
import { chapterRank, mostKills, rankOf, recordsLine } from "./records";

describe("chapter ranks", () => {
  it("is S within par with nobody fallen, and drops for slow turns and each fallen unit", () => {
    expect(chapterRank(10, { turns: 10, fallen: 0 })).toBe("S");
    expect(chapterRank(10, { turns: 11, fallen: 0 })).toBe("A");
    expect(chapterRank(10, { turns: 15, fallen: 0 })).toBe("A");
    expect(chapterRank(10, { turns: 16, fallen: 0 })).toBe("B");
    expect(chapterRank(10, { turns: 8, fallen: 1 })).toBe("A");
    expect(chapterRank(10, { turns: 16, fallen: 2 })).toBe("D");
    expect(chapterRank(10, { turns: 40, fallen: 9 })).toBe("D");
  });

  it("ranks a won chapter by its par, and not a chapter that no longer exists", () => {
    const first = content.chapters[content.firstChapter]!;
    expect(rankOf(content, { chapterId: first.id, turns: first.par, fallen: 0 })).toBe("S");
    expect(rankOf(content, { chapterId: "gone", turns: 1, fallen: 0 })).toBeNull();
  });

  it("gives every chapter a par", () => {
    for (const ch of Object.values(content.chapters)) {
      expect(ch.par, ch.id).toBeGreaterThan(0);
      // Survive and defend can't be won later than their last turn (but may end sooner).
      if (ch.objective.type === "survive" || ch.objective.type === "defend") expect(ch.par, ch.id).toBeLessThanOrEqual(ch.objective.turns);
    }
  });
});

describe("unit records", () => {
  it("finds who defeated the most enemies", () => {
    expect(mostKills(undefined)).toBeNull();
    expect(mostKills({ a: { combats: 2, kills: 0 } })).toBeNull();
    expect(mostKills({ a: { combats: 2, kills: 1 }, b: { combats: 3, kills: 3 }, c: { combats: 3, kills: 3 } })).toEqual({ unitId: "b", kills: 3 });
  });

  it("describes a unit's records", () => {
    expect(recordsLine({})).toBeNull();
    expect(recordsLine({ records: { chapters: 1, combats: 1, kills: 1 } })).toBe("1 chapter, 1 fight, 1 enemy defeated");
    expect(recordsLine({ records: { chapters: 9, combats: 41, kills: 17 } })).toBe("9 chapters, 41 fights, 17 enemies defeated");
  });
});
