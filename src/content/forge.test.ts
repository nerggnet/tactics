import { describe, expect, it } from "vitest";
import { createBattle } from "./battle";
import { newCampaign, prepareChapter, type CampaignState } from "./campaign";
import { forgeCost, forgeItem, FORGE_STEPS } from "./forge";
import { content } from "./index";
import { sellValue } from "./shop";
import { equippedWeapon, stackName } from "../engine/items";

const rich = { ...prepareChapter(content, newCampaign(content)), gold: 100_000 };
const ok = (r: CampaignState | string): CampaignState => {
  if (typeof r === "string") throw new Error(r);
  return r;
};
const aren = (c: CampaignState) => c.roster.find((u) => u.id === "aren")!;

describe("the forge", () => {
  it("raises a weapon's numbers a step at a time, for a growing price", () => {
    const sword = aren(rich).inventory[0]!;
    const base = content.data.items[sword.itemId]!;
    const first = forgeCost(content, sword)!;
    const once = ok(forgeItem(content, rich, "aren", 0, "might"));
    expect(once.gold).toBe(rich.gold - first);
    const forged = aren(once).inventory[0]!;
    expect(forged.forge).toEqual({ might: 1, hit: 0, crit: 0 });
    expect(forged.uses).toBe(sword.uses);
    expect(forgeCost(content, forged)!).toBeGreaterThan(first);
    expect(stackName(content.data, forged)).toBe(`${base.name}+1`);

    const twice = ok(forgeItem(content, once, "aren", 0, "hit"));
    const weapon = equippedWeapon(content.data, createBattle(content, twice, 1).units.find((u) => u.id === "aren")!)!.item;
    expect(weapon).toMatchObject({ might: (base as { might: number }).might + 1, hit: (base as { hit: number }).hit + 5, name: `${base.name}+2` });
  });

  it("stops after the last step, and when the gold runs out", () => {
    let c: CampaignState = rich;
    for (let i = 0; i < FORGE_STEPS; i++) c = ok(forgeItem(content, c, "aren", 0, "crit"));
    expect(aren(c).inventory[0]!.forge!.crit).toBe(5 * FORGE_STEPS);
    expect(forgeItem(content, c, "aren", 0, "crit")).toBe("Forged as far as it goes");
    expect(forgeItem(content, { ...rich, gold: 0 }, "aren", 0, "might")).toBe("Not enough gold");
  });

  it("only forges weapons, never on Frugal, and a forged weapon can't be sold", () => {
    const withSalve = { ...rich, convoy: [{ itemId: "vulnerary", uses: 3 }] };
    expect(forgeItem(content, withSalve, null, 0, "might")).toBe("Only weapons can be forged");
    expect(forgeItem(content, { ...rich, rules: { frugal: true } }, "aren", 0, "might")).toBe("No forge on a Frugal campaign");
    const once = ok(forgeItem(content, rich, "aren", 0, "might"));
    expect(sellValue(content, aren(once).inventory[0]!)).toBeNull();
  });

  it("goes into battle with the army", () => {
    const once = ok(forgeItem(content, rich, "aren", 0, "might"));
    const battle = createBattle(content, once, 1);
    expect(battle.units.find((u) => u.id === "aren")!.inventory[0]!.forge).toEqual({ might: 1, hit: 0, crit: 0 });
  });
});
