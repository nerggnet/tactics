import { describe, expect, it } from "vitest";
import { getUnit } from "./grid";
import { apply, isPhaseComplete, nextPhase } from "./reducer";
import { makeState, makeUnit, testData } from "./testUtils";
import type { GameState } from "./types";

const rows = ["....", "....", "...."];

function ok(result: ReturnType<typeof apply>) {
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result;
}

describe("wait", () => {
  const a = makeUnit("a", "walker", "player", 0, 0);
  const b = makeUnit("b", "walker", "player", 3, 2);
  const e = makeUnit("e", "walker", "enemy", 3, 0);
  const state = makeState(rows, [a, b, e]);

  it("moves the unit and marks it as acted", () => {
    const r = ok(apply(testData, state, { type: "wait", unitId: "a", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }));
    expect(getUnit(r.state, "a")).toMatchObject({ pos: { x: 1, y: 0 }, hasActed: true });
    expect(r.events.map((e) => e.type)).toEqual(["unit-moved", "unit-waited"]);
  });

  it("does not mutate the input state", () => {
    const before = JSON.stringify(state);
    apply(testData, state, { type: "wait", unitId: "a", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }] });
    expect(JSON.stringify(state)).toBe(before);
  });

  it("emits no move event when staying in place", () => {
    const r = ok(apply(testData, state, { type: "wait", unitId: "a", path: [{ x: 0, y: 0 }] }));
    expect(r.events.map((e) => e.type)).toEqual(["unit-waited"]);
  });

  it("rejects a unit acting twice", () => {
    const r = ok(apply(testData, state, { type: "wait", unitId: "a", path: [{ x: 0, y: 0 }] }));
    const again = apply(testData, r.state, { type: "wait", unitId: "a", path: [{ x: 0, y: 0 }] });
    expect(again.ok).toBe(false);
  });

  it("rejects enemy units during player phase", () => {
    expect(apply(testData, state, { type: "wait", unitId: "e", path: [{ x: 3, y: 0 }] }).ok).toBe(false);
  });

  it("rejects an illegal path", () => {
    const r = apply(testData, state, { type: "wait", unitId: "a", path: [{ x: 0, y: 0 }, { x: 3, y: 2 }] });
    expect(r.ok).toBe(false);
  });
});

describe("end-phase", () => {
  const a = makeUnit("a", "walker", "player", 0, 0);
  const e = makeUnit("e", "walker", "enemy", 3, 0);

  it("goes player → enemy → player and increments the turn", () => {
    let s: GameState = makeState(rows, [a, e]);
    s = ok(apply(testData, s, { type: "end-phase" })).state;
    expect(s).toMatchObject({ phase: "enemy", turn: 1 });
    s = ok(apply(testData, s, { type: "end-phase" })).state;
    expect(s).toMatchObject({ phase: "player", turn: 2 });
  });

  it("includes the ally phase only when allies exist", () => {
    const ally = makeUnit("n", "walker", "ally", 2, 2);
    const s = { ...makeState(rows, [a, e, ally]), phase: "enemy" as const };
    expect(nextPhase(s)).toEqual({ phase: "ally", turn: 1 });
    expect(nextPhase({ ...s, units: [a, e] })).toEqual({ phase: "player", turn: 2 });
  });

  it("readies all units", () => {
    let s = makeState(rows, [a, e]);
    s = ok(apply(testData, s, { type: "wait", unitId: "a", path: [{ x: 0, y: 0 }] })).state;
    expect(isPhaseComplete(s)).toBe(true);
    const r = ok(apply(testData, s, { type: "end-phase" }));
    expect(r.state.units.every((u) => !u.hasActed)).toBe(true);
    expect(r.events).toEqual([{ type: "phase-started", phase: "enemy", turn: 1 }]);
  });
});

describe("attack", () => {
  const sure = { skl: 20 }; // 100% hit in the test setup
  const map = ["....", "....", "...."];

  it("moves, fights, removes the dead and declares victory on a rout", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["sword"], stats: sure });
    const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["axe"], hp: 5 });
    const s = makeState(map, [a, e]);
    const r = ok(apply(testData, s, { type: "attack", unitId: "a", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }], weaponSlot: 0, targetId: "e" }));
    expect(r.events.map((ev) => ev.type)).toEqual(["unit-moved", "combat", "unit-died", "battle-ended"]);
    expect(r.state.units.map((u) => u.id)).toEqual(["a"]);
    expect(r.state.outcome).toBe("victory");
    expect(getUnit(r.state, "a")).toMatchObject({ pos: { x: 1, y: 0 }, hasActed: true });
    expect(r.state.rng).not.toBe(s.rng);
  });

  it("equips the chosen weapon", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["sword", "lance"] });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["axe"], stats: { hp: 99 } });
    const r = ok(apply(testData, makeState(map, [a, e]), { type: "attack", unitId: "a", path: [{ x: 0, y: 0 }], weaponSlot: 1, targetId: "e" }));
    expect(getUnit(r.state, "a")!.inventory.map((i) => i.itemId)).toEqual(["lance", "sword"]);
  });

  it("is a defeat when the lord dies", () => {
    const lord = makeUnit("lord", "walker", "player", 0, 0, { items: ["sword"], hp: 1, isLord: true });
    const other = makeUnit("other", "walker", "player", 3, 2, { items: ["sword"] });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["axe"], stats: { ...sure, hp: 99 } });
    const r = ok(apply(testData, makeState(map, [lord, other, e]), { type: "attack", unitId: "lord", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "e" }));
    // Lord hits (or misses), the enemy counters with a guaranteed hit.
    expect(r.state.outcome).toBe("defeat");
    expect(apply(testData, r.state, { type: "end-phase" }).ok).toBe(false);
  });

  it("rejects out-of-range, friendly and unusable attacks", () => {
    const a = makeUnit("a", "rider", "player", 0, 0, { items: ["sword", "lance"] });
    const friend = makeUnit("f", "walker", "player", 1, 0, { items: ["sword"] });
    const e = makeUnit("e", "walker", "enemy", 3, 0, { items: ["axe"] });
    const s = makeState(map, [a, friend, e]);
    const stay = [{ x: 0, y: 0 }];
    expect(apply(testData, s, { type: "attack", unitId: "a", path: stay, weaponSlot: 1, targetId: "e" }).ok).toBe(false);
    expect(apply(testData, s, { type: "attack", unitId: "a", path: stay, weaponSlot: 1, targetId: "f" }).ok).toBe(false);
    // Riders cannot wield swords.
    const adjacent = { ...s, units: [a, { ...e, pos: { x: 0, y: 1 } }] };
    expect(apply(testData, adjacent, { type: "attack", unitId: "a", path: stay, weaponSlot: 0, targetId: "e" }).ok).toBe(false);
    expect(apply(testData, adjacent, { type: "attack", unitId: "a", path: stay, weaponSlot: 1, targetId: "e" }).ok).toBe(true);
  });
});
