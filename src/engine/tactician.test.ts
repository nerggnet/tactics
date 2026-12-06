import { describe, expect, it } from "vitest";
import { apply } from "./reducer";
import { advise, newTacticianMemory } from "./tactician";
import { makeState, makeUnit, testData } from "./testUtils";

const open = ["..........", "..........", "..........", ".........."];

describe("advise", () => {
  it("attacks a weak enemy in reach and says how likely the kill is", () => {
    const p = makeUnit("p", "walker", "player", 0, 0, { items: ["sword"], stats: { str: 10 } });
    const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["axe"], hp: 4 });
    const s = makeState(open, [p, e]);
    const advice = advise(testData, s, "p", newTacticianMemory());
    expect(advice.action).toMatchObject({ type: "attack", targetId: "e" });
    expect(advice.reason).toMatchObject({ kind: "attack", targetId: "e", kill: 100 });
    expect(apply(testData, s, advice.action).ok).toBe(true);
  });

  it("does not attack when the counter could kill", () => {
    const p = makeUnit("p", "walker", "player", 0, 0, { items: ["sword"], hp: 3 });
    const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["axe"], stats: { hp: 40 } });
    const advice = advise(testData, makeState(open, [p, e]), "p", newTacticianMemory());
    expect(advice.action.type).not.toBe("attack");
  });

  it("drinks when badly hurt", () => {
    const p = makeUnit("p", "walker", "player", 0, 0, { items: ["sword", "vulnerary"], hp: 5 });
    const e = makeUnit("e", "walker", "enemy", 9, 3, { items: ["axe"] });
    const advice = advise(testData, makeState(open, [p, e]), "p", newTacticianMemory());
    expect(advice.action).toMatchObject({ type: "use-item", slot: 1 });
    expect(advice.reason.kind).toBe("drink");
  });

  it("has the lord seize the goal when it can reach it", () => {
    const lord = makeUnit("lord", "walker", "player", 0, 0, { items: ["sword"], isLord: true });
    const e = makeUnit("e", "walker", "enemy", 9, 3, { items: ["axe"] });
    const s = { ...makeState(open, [lord, e]), objective: { type: "seize" as const, at: { x: 2, y: 0 } } };
    const advice = advise(testData, s, "lord", newTacticianMemory());
    expect(advice.action.type).toBe("seize");
    expect(advice.reason.kind).toBe("seize");
    expect(apply(testData, s, advice.action).ok).toBe(true);
  });

  it("keeps the lord out of reach when there is no goal", () => {
    const lord = makeUnit("lord", "walker", "player", 4, 1, { items: ["sword"], isLord: true, stats: { hp: 10 } });
    const e = makeUnit("e", "walker", "enemy", 9, 1, { items: ["axe"], stats: { str: 12, hp: 40 } });
    const advice = advise(testData, makeState(open, [lord, e]), "lord", newTacticianMemory());
    expect(advice.reason.kind).toBe("shelter");
    const end = advice.action.type === "wait" ? advice.action.path.at(-1)! : null;
    expect(end).not.toBeNull();
    expect(Math.abs(end!.x - 9) + Math.abs(end!.y - 1)).toBeGreaterThan(4); // beyond the axe's Mov 3 + reach 1
  });
});
