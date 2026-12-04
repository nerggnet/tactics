import { describe, expect, it } from "vitest";
import { createBattle } from "./battle";
import { finishChapter, newCampaign, prepareChapter, START_GOLD, type CampaignState } from "./campaign";
import { content } from "./index";
import { buyItem, sellItem, sellValue, shopStock } from "./shop";

const start = prepareChapter(content, newCampaign(content));
const ok = (r: CampaignState | string): CampaignState => {
  if (typeof r === "string") throw new Error(r);
  return r;
};
const price = (id: string) => content.data.items[id]!.price!;

describe("gold", () => {
  it("starts a campaign with enough for some healing", () => {
    expect(newCampaign(content).gold).toBe(START_GOLD);
  });

  it("is given once to a campaign from before gold existed, at its next chapter", () => {
    const { gold: _, ...old } = newCampaign(content);
    expect(prepareChapter(content, old).gold).toBe(START_GOLD);
    // A purse spent down to nothing stays empty, and a won chapter always records the purse.
    expect(prepareChapter(content, { ...newCampaign(content), gold: 0 }).gold).toBe(0);
    const last = Object.values(content.chapters).find((c) => !c.next)!;
    const ended = finishChapter(content, { ...start, chapterId: last.id, gold: 0 }, { ...createBattle(content, start, 1), gold: 0 });
    expect(ended.gold).toBe(0);
  });

  it("goes into battle, and comes out with the chapter's reward added", () => {
    const battle = createBattle(content, start, 1);
    expect(battle.gold).toBe(START_GOLD);
    const next = finishChapter(content, start, { ...battle, gold: START_GOLD + 300 }); // a village paid 300
    expect(next.gold).toBe(START_GOLD + 300 + content.chapters[start.chapterId!]!.gold);
  });

  it("has a price on everything a shop sells, and a reward for every chapter but the last", () => {
    for (const ch of Object.values(content.chapters)) {
      for (const id of ch.shop) expect(content.data.items[id]!.price, `${ch.id}: ${id}`).toBeGreaterThan(0);
      if (ch.next) expect(ch.gold, ch.id).toBeGreaterThan(0);
    }
    // Healing is always for sale; the free armory has none.
    for (const ch of Object.values(content.chapters)) expect(ch.shop, ch.id).toContain("vulnerary");
  });
});

describe("the shop", () => {
  it("sells this chapter's stock, to a unit or the convoy", () => {
    expect(shopStock(content, start)).toEqual(content.chapters[start.chapterId!]!.shop);
    const toUnit = ok(buyItem(content, start, "vulnerary", "aren"));
    expect(toUnit.gold).toBe(START_GOLD - price("vulnerary"));
    expect(toUnit.roster.find((u) => u.id === "aren")!.inventory.at(-1)).toEqual({ itemId: "vulnerary", uses: 3 });
    const toConvoy = ok(buyItem(content, start, "vulnerary", null));
    expect(toConvoy.convoy.at(-1)).toEqual({ itemId: "vulnerary", uses: 3 });
  });

  it("refuses what it can't do", () => {
    expect(buyItem(content, start, "silver_sword", "aren")).toBe("Not sold here");
    expect(buyItem(content, { ...start, gold: 10 }, "vulnerary", "aren")).toBe("Not enough gold");
    const { gold: _, ...broke } = start;
    expect(buyItem(content, broke, "vulnerary", "aren")).toBe("Not enough gold");
    const full = { ...start, roster: start.roster.map((u) => (u.id === "aren" ? { ...u, inventory: Array.from({ length: 5 }, () => ({ itemId: "vulnerary", uses: 1 })) } : u)) };
    expect(buyItem(content, full, "vulnerary", "aren")).toBe("Aren can't carry more");
  });

  it("buys back for half the price, less for worn items, and nothing without a price", () => {
    expect(sellValue(content, { itemId: "iron_sword", uses: 46 })).toBe(230);
    expect(sellValue(content, { itemId: "iron_sword", uses: 23 })).toBe(115);
    expect(sellValue(content, { itemId: "master_seal", uses: 1 })).toBeNull();
    const aren = start.roster.find((u) => u.id === "aren")!;
    const value = sellValue(content, aren.inventory[0]!)!;
    const sold = ok(sellItem(content, start, "aren", 0));
    expect(sold.gold).toBe(START_GOLD + value);
    expect(sold.roster.find((u) => u.id === "aren")!.inventory).toEqual(aren.inventory.slice(1));
    const crest = { ...start, convoy: [{ itemId: "master_seal", uses: 1 }] };
    expect(sellItem(content, crest, null, 0)).toBe("The shop won't buy that");
    expect(sellItem(content, start, "aren", 9)).toBe("No such item");
  });
});

describe("shops on the map", () => {
  it("open in their chapters, on a shop tile, and stay shut on Frugal", () => {
    for (const id of ["ch5", "ch8", "ch11"]) {
      const c = prepareChapter(content, { ...newCampaign(content), chapterId: id });
      const battle = createBattle(content, c, 1);
      expect(battle.shops?.length, id).toBe(1);
      const at = battle.shops![0]!.at;
      expect(battle.map.terrain[at.y * battle.map.width + at.x]).toBe("shop");
      expect(createBattle(content, { ...c, rules: { frugal: true } }, 1).shops).toBeUndefined();
    }
    expect(createBattle(content, start, 1).shops).toBeUndefined();
  });
});
