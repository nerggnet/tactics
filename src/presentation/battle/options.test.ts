import { describe, expect, it } from "vitest";
import { makeState, makeUnit, testData } from "../../engine/testUtils";
import { actionMenu, attackOptions, staffOptions, tradePartners } from "./options";

const rows = [".....", "....."];

describe("action menu", () => {
  it("offers Attack only with a target in reach, Trade next to an ally, and Wait right after Attack, or first", () => {
    const me = makeUnit("me", "walker", "player", 0, 0, { items: ["sword"] });
    const foe = makeUnit("foe", "walker", "enemy", 2, 0, { items: ["axe"] });
    const friend = makeUnit("friend", "walker", "player", 1, 1, { items: ["lance"] });
    const s = makeState(rows, [me, foe, friend]);
    expect(actionMenu(testData, s, null, me, { x: 0, y: 0 })).toEqual(["Wait", "Item"]);
    expect(actionMenu(testData, s, null, me, { x: 1, y: 0 })).toEqual(["Attack", "Wait", "Item", "Trade"]);
    expect(attackOptions(testData, s, null, me, { x: 1, y: 0 })).toEqual([{ slot: 0, targets: [foe] }]);
    expect(tradePartners(s, me, { x: 1, y: 0 }).map((u) => u.id)).toEqual(["friend"]);
  });

  it("puts Staff above Wait for a healer with someone to heal", () => {
    const me = makeUnit("me", "walker", "player", 0, 0, { items: ["heal"] });
    const hurt = makeUnit("hurt", "walker", "player", 0, 1, { hp: 5 });
    expect(actionMenu(testData, makeState(rows, [me, hurt]), null, me, { x: 0, y: 0 }).slice(0, 2)).toEqual(["Staff", "Wait"]);
  });

  it("hides targets in the fog, and offers healing only for hurt allies", () => {
    const me = makeUnit("me", "walker", "player", 0, 0, { items: ["sword", "heal"] });
    const foe = makeUnit("foe", "walker", "enemy", 1, 0, { items: ["axe"] });
    const hurt = makeUnit("hurt", "walker", "player", 0, 1, { hp: 5 });
    const s = makeState(rows, [me, foe, hurt]);
    expect(attackOptions(testData, s, new Set(["0,0"]), me, { x: 0, y: 0 })).toEqual([]); // foe not seen
    expect(staffOptions(testData, s, null, me, { x: 0, y: 0 })).toEqual([{ slot: 1, targets: [hurt] }]);
  });
});
