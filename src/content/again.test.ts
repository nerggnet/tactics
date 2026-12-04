import { describe, expect, it } from "vitest";
import { createBattle, PLUS_LEVELS } from "./battle";
import { campaignAt, finishChapter, finishedCampaign, finishReplay, loseCampaign, newCampaign, newGamePlus, prepareChapter, prepareReplay, replayable } from "./campaign";
import { content } from "./index";

describe("chapter select (replays)", () => {
  const done = { ...finishedCampaign(content), history: [{ chapterId: "ch2", turns: 20, fallen: 0 }] };

  it("lists every chapter a finished campaign won, and none of an unfinished one", () => {
    expect(replayable(content, done)).toEqual(done.completed);
    expect(replayable(content, campaignAt(content, "ch3"))).toEqual([]);
  });

  it("leaves out the characters already in the army, and recruits nobody", () => {
    const b = createBattle(content, prepareReplay(done, "ch2"), 1);
    expect(b.units.some((u) => u.name === "Rook" && u.faction === "enemy")).toBe(false);
    expect(b.talks).toEqual([]);
    expect(b.units.filter((u) => u.faction === "player").length).toBeGreaterThan(0);
  });

  it("keeps the best rank and nothing else", () => {
    const par = content.chapters.ch2!.par;
    const slow = finishReplay(content, done, "ch2", { turns: par * 2, fallen: 2 });
    expect(slow.rank).toBe("D");
    const fast = finishReplay(content, slow.campaign, "ch2", { turns: par, fallen: 0 });
    expect(fast).toMatchObject({ rank: "S", best: "S" });
    const again = finishReplay(content, fast.campaign, "ch2", { turns: par * 2, fallen: 2 });
    expect(again.best).toBe("S");
    const { bestRanks, ...rest } = again.campaign;
    expect(rest).toEqual(done);
    expect(bestRanks).toEqual({ ch2: "S" });
  });
});

describe("New Game+", () => {
  const done = { ...finishedCampaign(content), bonds: { "aren+bryn": { points: 36, rank: "A" as const } } };

  it("starts again from chapter 1 with the supports, a fuller purse, and counts up", () => {
    const plus = newGamePlus(content, done, "hard");
    expect(plus).toMatchObject({ chapterId: content.firstChapter, roster: [], completed: [], plus: 1, mode: "hard", bonds: done.bonds });
    expect(plus.gold).toBe(2 * newCampaign(content).gold!);
    expect(newGamePlus(content, { ...done, plus: 1 }, "classic").plus).toBe(2);
  });

  it("makes ordinary enemies two levels higher a round, but not those who can be recruited", () => {
    const base = createBattle(content, prepareChapter(content, campaignAt(content, "ch2")), 1);
    const plus = createBattle(content, prepareChapter(content, { ...campaignAt(content, "ch2"), plus: 2 }), 1);
    const level = (b: typeof base, name: string) => b.units.find((u) => u.name === name)!.level;
    expect(level(plus, "Soldier") - level(base, "Soldier")).toBe(2 * PLUS_LEVELS);
    expect(level(plus, "Rook")).toBe(level(base, "Rook"));
    const hald = (b: typeof base) => b.units.find((u) => u.name === "Hald")!;
    expect(hald(plus).stats.hp).toBeGreaterThan(hald(base).stats.hp);
  });
});

describe("challenge rules", () => {
  it("last the whole campaign, as New Game+ does (they were lost after the first chapter won)", () => {
    const c = prepareChapter(content, { ...newCampaign(content, "hard", { ironman: true, frugal: true }), plus: 2 });
    const next = finishChapter(content, c, createBattle(content, c, 1));
    expect(next).toMatchObject({ mode: "hard", plus: 2, rules: { ironman: true, frugal: true } });
    const plain = prepareChapter(content, newCampaign(content));
    const after = finishChapter(content, plain, createBattle(content, plain, 1));
    expect(after.plus).toBeUndefined();
    expect(after.rules).toBeUndefined();
  });

  it("are kept with the campaign, and only when chosen", () => {
    expect(newCampaign(content, "classic").rules).toBeUndefined();
    expect(newCampaign(content, "hard", { ironman: true }).rules).toEqual({ ironman: true });
  });

  it("Ironman: a lost chapter ends the campaign, which can't be replayed", () => {
    const lost = loseCampaign({ ...campaignAt(content, "ch4"), rules: { ironman: true } }, "ch4");
    expect(lost).toMatchObject({ chapterId: null, lost: "ch4", rules: { ironman: true } });
    expect(replayable(content, lost)).toEqual([]);
  });
});
