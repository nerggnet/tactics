import { describe, expect, it } from "vitest";
import { createBattle } from "./battle";
import { epilogue, finishChapter, finishedCampaign, newCampaign, prepareChapter, type CampaignState } from "./campaign";
import { content } from "./index";
import { BOND_POINTS, battleBonds, bondsAfterBattle, pairKey, raiseBond, supportList } from "./supports";

const support = (a: string, b: string) => content.supports.find((s) => s.key === pairKey(a, b))!;
const withBonds = (c: CampaignState, bonds: CampaignState["bonds"]): CampaignState => ({ ...c, ...(bonds ? { bonds } : {}) });

describe("support content", () => {
  it("has pairs with a conversation for every rank and an ending", () => {
    expect(content.supports.length).toBeGreaterThanOrEqual(8);
    for (const s of content.supports) {
      const names = s.units.map((id) => content.units[id]!.name);
      for (const rank of ["C", "B", "A"] as const) {
        // Only the two of them speak.
        for (const line of s.conversations[rank]) expect(names, `${s.key} ${rank}`).toContain(line.speaker);
      }
    }
  });
});

describe("bonds in the campaign", () => {
  const start = prepareChapter(content, newCampaign(content));
  const ab = support("aren", "bryn");

  it("go into battles for deployed pairs, at their rank", () => {
    const battle = createBattle(content, withBonds(start, { [ab.key]: { points: 9, rank: "C" } }), 1);
    expect(battle.bonds).toContainEqual({ a: "aren", b: "bryn", level: 1, points: 0 });
    expect(battleBonds(content, start, ["aren"])).toEqual([]);
  });

  it("keep what a battle earned, up to the next rank's points", () => {
    const earned = [{ a: "aren", b: "bryn", level: 0, points: 50 }];
    expect(bondsAfterBattle(start, earned)).toEqual({ [ab.key]: { points: BOND_POINTS.C } });
    const atC = withBonds(start, { [ab.key]: { points: 8, rank: "C" } });
    expect(bondsAfterBattle(atC, [{ ...earned[0]!, points: 3 }])).toEqual({ [ab.key]: { points: 11, rank: "C" } });
    expect(bondsAfterBattle(start, [{ ...earned[0]!, points: 0 }])).toBeUndefined();
  });

  it("are added up when a chapter is won", () => {
    const battle = createBattle(content, start, 1);
    const next = finishChapter(content, start, { ...battle, bonds: battle.bonds!.map((b) => (b.b === "bryn" && b.a === "aren" ? { ...b, points: 5 } : b)) });
    expect(next.bonds).toEqual({ [ab.key]: { points: 5 } });
  });

  it("offer a conversation once there are enough points, and raise the rank when it's watched", () => {
    const list = (c: CampaignState) => supportList(content, c).find((s) => s.support.key === ab.key)!;
    expect(list(start)).toMatchObject({ rank: undefined, points: 0, ready: null });
    const enough = withBonds(start, { [ab.key]: { points: 8 } });
    expect(list(enough).ready).toBe("C");
    const raised = raiseBond(content, enough, ab.key);
    expect(raised.bonds![ab.key]).toEqual({ points: 8, rank: "C" });
    expect(list(raised).ready).toBeNull();
    expect(() => raiseBond(content, raised, ab.key)).toThrow();
  });

  it("let each unit reach A with one partner only", () => {
    const full = finishedCampaign(content);
    const bc = support("bryn", "corin");
    const bothReady = withBonds(full, { [ab.key]: { points: 36, rank: "B" }, [bc.key]: { points: 36, rank: "B" } });
    expect(supportList(content, bothReady).filter((s) => s.ready === "A")).toHaveLength(2);
    const one = raiseBond(content, bothReady, ab.key);
    const other = supportList(content, one).find((s) => s.support.key === bc.key)!;
    expect(other).toMatchObject({ ready: null, blocked: true });
  });

  it("list only pairs with both units alive in the army", () => {
    const keys = (c: CampaignState) => supportList(content, c).map((s) => s.support.key);
    expect(keys(start)).toContain(ab.key);
    expect(keys(start)).not.toContain(support("bryn", "corin").key); // Corin hasn't joined
    const fallen = { ...start, roster: start.roster.map((u) => (u.id === "bryn" ? { ...u, status: "dead" as const } : u)) };
    expect(keys(fallen)).not.toContain(ab.key);
  });

  it("give an A pair who both survive a shared ending, in place of their own", () => {
    const bc = support("bryn", "corin");
    const done = withBonds(finishedCampaign(content), { [bc.key]: { points: 36, rank: "A" } });
    const { endings } = epilogue(content, done);
    expect(endings.find((e) => e.name === "Bryn and Corin")).toMatchObject({ text: bc.ending, unitIds: ["bryn", "corin"] });
    expect(endings.some((e) => e.name === "Bryn" || e.name === "Corin")).toBe(false);
    // If one of them fell, the other keeps their own ending.
    const lost = withBonds(finishedCampaign(content, ["corin"]), { [bc.key]: { points: 36, rank: "A" } });
    expect(epilogue(content, lost).endings.find((e) => e.name === "Bryn")?.text).toBe(content.units.bryn!.ending);
  });
});
