import { describe, expect, it } from "vitest";
import type { Action } from "./actions";
import { decideAction } from "./ai";
import { describeObjective } from "./objectives";
import { apply } from "./reducer";
import { makeState, makeUnit, testData } from "./testUtils";
import type { GameState } from "./types";

const run = (s: GameState, a: Action): GameState => {
  const r = apply(testData, s, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

describe("escape chapters", () => {
  const map = [".....", ".....", "....."];
  const exits = [{ x: 4, y: 0 }, { x: 4, y: 1 }];
  const lord = makeUnit("lord", "walker", "player", 3, 0, { isLord: true, items: ["sword"] });
  const ally = makeUnit("ally", "walker", "player", 3, 1, { items: ["sword"] });
  const foe = makeUnit("foe", "walker", "enemy", 0, 2, { items: ["sword"] });
  const start = { ...makeState(map, [lord, ally, foe]), objective: { type: "escape" as const, at: exits } };

  it("let a unit leave from an exit tile, and only there", () => {
    expect(apply(testData, start, { type: "escape", unitId: "ally", path: [{ x: 3, y: 1 }] })).toMatchObject({ ok: false });
    const r = apply(testData, start, { type: "escape", unitId: "ally", path: [{ x: 3, y: 1 }, { x: 4, y: 1 }] });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.units.map((u) => u.id)).toEqual(["lord", "foe"]);
    expect(r.state.escaped?.map((u) => u.id)).toEqual(["ally"]);
    expect(r.state.outcome).toBe("ongoing");
    expect(r.events.at(-1)).toMatchObject({ type: "unit-escaped", unitId: "ally" });
    expect(describeObjective(r.state)).toBe("Escape by the marked tiles (1 out)");
  });

  it("are won when the last unit is out, the lord among them", () => {
    const s = run(start, { type: "escape", unitId: "lord", path: [{ x: 3, y: 0 }, { x: 4, y: 0 }] });
    expect(s.outcome).toBe("ongoing"); // the lord may go first; the battle goes on
    const end = run(s, { type: "escape", unitId: "ally", path: [{ x: 3, y: 1 }, { x: 4, y: 1 }] });
    expect(end.outcome).toBe("victory");
  });

  it("are lost if the lord falls, even with everyone else out", () => {
    const weak = { ...start, units: [{ ...lord, hp: 1 }, ally, { ...foe, pos: { x: 2, y: 0 } }] };
    const s = run(weak, { type: "escape", unitId: "ally", path: [{ x: 3, y: 1 }, { x: 4, y: 1 }] });
    const r = apply(testData, { ...s, phase: "enemy" }, { type: "attack", unitId: "foe", path: [{ x: 2, y: 0 }], weaponSlot: 0, targetId: "lord" });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.outcome).toBe("defeat");
  });

  it("are not open in other chapters", () => {
    const rout = { ...start, objective: { type: "rout" as const } };
    expect(apply(testData, rout, { type: "escape", unitId: "ally", path: [{ x: 3, y: 1 }, { x: 4, y: 1 }] })).toMatchObject({ ok: false });
  });
});

describe("thieves", () => {
  const map = ["C....", ".....", "....."];
  const exit = [{ x: 4, y: 2 }];
  const thief = makeUnit("t", "walker", "enemy", 2, 0, { ai: "thief", aiExit: exit, items: ["sword"] });
  const hero = makeUnit("hero", "walker", "player", 4, 0, { isLord: true, items: ["sword"], stats: { str: 30, skl: 30 } });
  const base: GameState = { ...makeState(map, [hero, thief]), phase: "enemy", chests: [{ at: { x: 0, y: 0 }, item: "silver" }] };

  it("open a chest without a key and keep the loot apart", () => {
    const action = decideAction(testData, base, "t");
    expect(action).toMatchObject({ type: "open", keySlot: null, at: { x: 0, y: 0 } });
    const r = apply(testData, base, action);
    if (!r.ok) throw new Error(r.error);
    const t = r.state.units.find((u) => u.id === "t")!;
    expect(t.stolen).toEqual([{ itemId: "silver", uses: 20 }]);
    expect(t.inventory.map((s) => s.itemId)).toEqual(["sword"]);
    expect(r.state.chests).toEqual([]);
    expect(r.events).toContainEqual({ type: "item-stolen", unitId: "t", itemId: "silver" });
  });

  it("run for the exit with their loot, and get away with it", () => {
    const looted: GameState = { ...base, chests: [], units: [hero, { ...thief, pos: { x: 3, y: 1 }, stolen: [{ itemId: "silver", uses: 20 }] }] };
    const action = decideAction(testData, looted, "t");
    expect(action).toMatchObject({ type: "escape" });
    const r = apply(testData, looted, action);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.units.map((u) => u.id)).toEqual(["hero"]);
    expect(r.state.escaped).toBeUndefined(); // only the army's units count as escaped
    expect(r.events).toContainEqual({ type: "unit-escaped", unitId: "t", stolen: ["silver"] });
  });

  it("drop what they stole for whoever defeats them", () => {
    const s: GameState = { ...base, phase: "player", units: [hero, { ...thief, pos: { x: 3, y: 0 }, hp: 1, stolen: [{ itemId: "silver", uses: 20 }] }] };
    const r = apply(testData, s, { type: "attack", unitId: "hero", path: [{ x: 4, y: 0 }], weaponSlot: 0, targetId: "t" });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.units.find((u) => u.id === "hero")!.inventory.map((i) => i.itemId)).toEqual(["sword", "silver"]);
    expect(r.events).toContainEqual({ type: "item-gained", unitId: "hero", itemId: "silver", toConvoy: false });
  });

  it("never attack, even when they could", () => {
    const s: GameState = { ...base, units: [{ ...hero, pos: { x: 1, y: 0 } }, thief] };
    expect(decideAction(testData, s, "t").type).not.toBe("attack");
  });
});
