import { describe, expect, it } from "vitest";
import { getUnit } from "./grid";
import { apply, CONVOY_SIZE, isPhaseComplete, nextPhase } from "./reducer";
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

  it("tallies fights and kills of player units, attacking or defending", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["sword"], stats: sure });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["axe"], hp: 5 });
    const tough = makeUnit("t", "walker", "enemy", 0, 1, { items: ["axe"], stats: { hp: 99 } });
    const attack = (s: GameState, unitId: string, targetId: string) =>
      ok(apply(testData, s, { type: "attack", unitId, path: [getUnit(s, unitId)!.pos], weaponSlot: 0, targetId })).state;
    const s0 = makeState(map, [a, e, tough]);
    expect(s0.tally).toBeUndefined();
    const s1 = attack(s0, "a", "t");
    expect(s1.tally).toEqual({ a: { combats: 1, kills: 0 } });
    const s2 = attack({ ...s1, units: s1.units.map((u) => ({ ...u, hasActed: false })) }, "a", "e");
    expect(s2.tally).toEqual({ a: { combats: 2, kills: 1 } });
    // An enemy attacking counts for the player unit defending; enemies have no tally.
    const s3 = attack({ ...s2, phase: "enemy" }, "t", "a");
    expect(s3.tally).toEqual({ a: { combats: 3, kills: 1 } });
  });

  it("sends a fallen player unit's items, as they are, to the convoy (as far as it has room)", () => {
    const p = makeUnit("p", "walker", "player", 0, 0, { items: ["sword", "lance"], hp: 1 });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["axe"], stats: { hp: 99, skl: 20 } });
    const lord = makeUnit("lord", "walker", "player", 3, 2, { isLord: true });
    const r = ok(apply(testData, makeState(map, [p, e, lord]), { type: "attack", unitId: "p", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "e" }));
    expect(getUnit(r.state, "p")).toBeUndefined();
    const used = p.inventory[0]!.uses - 1; // the sword struck once
    expect(r.state.convoy).toEqual([{ itemId: "sword", uses: used }, p.inventory[1]]);
    expect(r.events).toContainEqual({ type: "items-to-convoy", unitId: "p", itemIds: ["sword", "lance"], lost: [] });

    const full = { ...makeState(map, [p, e, lord]), convoy: Array.from({ length: CONVOY_SIZE - 1 }, () => ({ itemId: "axe", uses: 1 })) };
    const r2 = ok(apply(testData, full, { type: "attack", unitId: "p", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "e" }));
    expect(r2.state.convoy.length).toBe(CONVOY_SIZE);
    expect(r2.events).toContainEqual({ type: "items-to-convoy", unitId: "p", itemIds: ["sword"], lost: ["lance"] });
  });

  it("in Casual mode keeps a fallen player unit's items for its return instead", () => {
    const p = makeUnit("p", "walker", "player", 0, 0, { items: ["sword", "lance"], hp: 1 });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["axe"], stats: { hp: 99, skl: 20 } });
    const lord = makeUnit("lord", "walker", "player", 3, 2, { isLord: true });
    const s = { ...makeState(map, [p, e, lord]), casual: true };
    const r = ok(apply(testData, s, { type: "attack", unitId: "p", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "e" }));
    expect(getUnit(r.state, "p")).toBeUndefined();
    expect(r.state.convoy).toEqual([]);
    expect(r.state.fallenItems).toEqual([{ unitId: "p", items: [{ itemId: "sword", uses: p.inventory[0]!.uses - 1 }, p.inventory[1]] }]);
    expect(r.events.map((ev) => ev.type)).not.toContain("items-to-convoy");
  });

  it("with the instantlevel cheat, an action that gives EXP gives a level", () => {
    const growths = { hp: 100, str: 100, mag: 100, skl: 100, spd: 100, lck: 100, def: 100, res: 100, con: 0 };
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["sword"], stats: sure, growths, exp: 30 });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["axe"], stats: { hp: 99 } });
    const attack = { type: "attack", unitId: "a", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "e" } as const;
    const normal = ok(apply(testData, makeState(map, [a, e]), attack));
    expect(getUnit(normal.state, "a")!.level).toBe(1);
    const cheat = ok(apply(testData, { ...makeState(map, [a, e]), instantLevel: true }, attack));
    expect(cheat.events).toContainEqual(expect.objectContaining({ type: "exp-gained", unitId: "a", amount: 70 }));
    expect(getUnit(cheat.state, "a")).toMatchObject({ level: 2, exp: 0 });
  });

  it("does not send enemies' items to the convoy", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["sword"], stats: sure });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["axe"], hp: 1 });
    const e2 = makeUnit("e2", "walker", "enemy", 3, 2, { items: ["axe"] });
    const r = ok(apply(testData, makeState(map, [a, e, e2]), { type: "attack", unitId: "a", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "e" }));
    expect(r.state.convoy).toEqual([]);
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

describe("seize", () => {
  const map = ["....", "....", "...."];
  const seizeAt = { x: 3, y: 0 };

  it("wins when a lord seizes the objective tile", () => {
    const lord = makeUnit("lord", "walker", "player", 1, 0, { isLord: true });
    const e = makeUnit("e", "walker", "enemy", 0, 2, { items: ["axe"] });
    const s = { ...makeState(map, [lord, e]), objective: { type: "seize" as const, at: seizeAt } };
    const r = ok(apply(testData, s, { type: "seize", unitId: "lord", path: [{ x: 1, y: 0 }, { x: 2, y: 0 }, seizeAt] }));
    expect(r.state.outcome).toBe("victory");
    expect(r.events.map((e) => e.type)).toEqual(["unit-moved", "battle-ended"]);
  });

  it("rejects non-lords, wrong tiles and other objectives", () => {
    const lord = makeUnit("lord", "walker", "player", 3, 1, { isLord: true });
    const other = makeUnit("other", "walker", "player", 2, 0);
    const s = { ...makeState(map, [lord, other]), objective: { type: "seize" as const, at: seizeAt } };
    expect(apply(testData, s, { type: "seize", unitId: "other", path: [{ x: 2, y: 0 }, seizeAt] }).ok).toBe(false);
    expect(apply(testData, s, { type: "seize", unitId: "lord", path: [{ x: 3, y: 1 }] }).ok).toBe(false);
    expect(apply(testData, { ...s, objective: { type: "rout" } }, { type: "seize", unitId: "lord", path: [{ x: 3, y: 1 }, seizeAt] }).ok).toBe(false);
  });

  it("is not won by killing every enemy", () => {
    const lord = makeUnit("lord", "walker", "player", 0, 0, { isLord: true, items: ["sword"], stats: { skl: 20 } });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["axe"], hp: 1 });
    const s = { ...makeState(map, [lord, e]), objective: { type: "seize" as const, at: seizeAt } };
    const r = ok(apply(testData, s, { type: "attack", unitId: "lord", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "e" }));
    expect(r.state.outcome).toBe("ongoing");
  });
});

describe("survive", () => {
  it("wins when the last required turn has passed", () => {
    const a = makeUnit("a", "walker", "player", 0, 0);
    const e = makeUnit("e", "walker", "enemy", 3, 2);
    let s: GameState = { ...makeState(rows, [a, e]), objective: { type: "survive", turns: 2 } };
    s = ok(apply(testData, s, { type: "end-phase" })).state; // T1 enemy
    s = ok(apply(testData, s, { type: "end-phase" })).state; // T2 player
    expect(s).toMatchObject({ turn: 2, outcome: "ongoing" });
    s = ok(apply(testData, s, { type: "end-phase" })).state; // T2 enemy
    const r = ok(apply(testData, s, { type: "end-phase" })); // would be T3
    expect(r.state.outcome).toBe("victory");
    expect(r.events).toEqual([{ type: "battle-ended", outcome: "victory" }]);
  });

  it("wins early once every enemy is defeated and no reinforcements are still to come", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["sword"], stats: { str: 30, skl: 20 } });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { hp: 1 });
    const later = makeUnit("r", "walker", "enemy", 3, 2);
    const attack = { type: "attack", unitId: "a", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "e" } as const;
    for (const objective of [{ type: "survive", turns: 5 }, { type: "defend", at: { x: 3, y: 0 }, turns: 5 }] as const) {
      const s: GameState = { ...makeState(rows, [a, e]), objective };
      const won = ok(apply(testData, s, attack));
      expect(won.state.outcome).toBe("victory");
      expect(won.events).toContainEqual({ type: "battle-ended", outcome: "victory" });
      // A reinforcement still due by the last turn: hold on until it has come and gone.
      const waiting = ok(apply(testData, { ...s, reinforcements: [{ turn: 4, unit: later }] }, attack));
      expect(waiting.state.outcome).toBe("ongoing");
      // One due only after the last turn doesn't count.
      const tooLate = ok(apply(testData, { ...s, reinforcements: [{ turn: 6, unit: later }] }, attack));
      expect(tooLate.state.outcome).toBe("victory");
    }
  });
});
