import { describe, expect, it } from "vitest";
import { BOND_BONUS, bondBonus } from "./bonds";
import { forecast } from "./combat";
import { getUnit } from "./grid";
import { apply } from "./reducer";
import { makeState, makeUnit, testData } from "./testUtils";
import type { BattleBond, GameState } from "./types";

const map = [".......", ".......", "......."];

function ok(result: ReturnType<typeof apply>) {
  if (!result.ok) throw new Error(`Expected success, got: ${result.error}`);
  return result.state;
}

/** a and b bonded at `level`; an enemy e in reach of a. */
function setup(level: number, bPos = { x: 1, y: 1 }): GameState {
  // Quick enough that the enemy's hit on a isn't clamped at 100.
  const a = makeUnit("a", "walker", "player", 1, 0, { items: ["sword"], stats: { spd: 12 } });
  const b = makeUnit("b", "walker", "player", bPos.x, bPos.y, { items: ["sword"] });
  const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["lance"], stats: { hp: 99 } });
  const bonds: BattleBond[] = [{ a: "a", b: "b", level, points: 0 }];
  return { ...makeState(map, [a, b, e]), bonds };
}

describe("bond bonus", () => {
  it("gives hit and avoid per rank for a partner within 3 tiles", () => {
    expect(bondBonus(setup(0), getUnit(setup(0), "a")!)).toBe(0);
    expect(bondBonus(setup(2), getUnit(setup(2), "a")!)).toBe(2 * BOND_BONUS);
    const far = setup(3, { x: 5, y: 0 });
    expect(bondBonus(far, getUnit(far, "a")!)).toBe(0); // 4 tiles away
    // A forecast from a tile the unit is only thinking of moving to counts from there.
    expect(bondBonus(far, { ...getUnit(far, "a")!, pos: { x: 3, y: 1 } })).toBe(3 * BOND_BONUS);
  });

  it("shows in the forecast: the attacker's hit and the defender's avoid", () => {
    const plain = setup(0);
    const bonded = setup(2);
    const f0 = forecast(testData, plain, getUnit(plain, "a")!, getUnit(plain, "e")!);
    const f2 = forecast(testData, bonded, getUnit(bonded, "a")!, getUnit(bonded, "e")!);
    expect(f2.attacker.bond).toBe(10);
    expect(f2.attacker.hit).toBe(Math.min(100, f0.attacker.hit + 10));
    // The enemy's counter faces a's raised avoid.
    expect(f0.defender.hit).toBeLessThan(100);
    expect(f2.defender.hit).toBe(f0.defender.hit - 10);
    expect(f2.defender.bond).toBe(0);
  });
});

describe("bond points", () => {
  it("are earned for ending the player phase side by side, and not by the enemy phase", () => {
    const s = setup(0);
    const after = ok(apply(testData, s, { type: "end-phase" }));
    expect(after.bonds![0]!.points).toBe(1);
    expect(ok(apply(testData, after, { type: "end-phase" })).bonds![0]!.points).toBe(1);
    const apart = setup(0, { x: 4, y: 2 });
    expect(ok(apply(testData, apart, { type: "end-phase" })).bonds![0]!.points).toBe(0);
  });

  it("are earned for fighting with the partner next to you", () => {
    const s = setup(1);
    const after = ok(apply(testData, s, { type: "attack", unitId: "a", path: [{ x: 1, y: 0 }], weaponSlot: 0, targetId: "e" }));
    expect(after.bonds![0]!.points).toBe(1);
    const apart = setup(1, { x: 0, y: 2 });
    const alone = ok(apply(testData, apart, { type: "attack", unitId: "a", path: [{ x: 1, y: 0 }], weaponSlot: 0, targetId: "e" }));
    expect(alone.bonds![0]!.points).toBe(0);
  });

  it("leave battles without bonds alone", () => {
    const s = makeState(map, [makeUnit("a", "walker", "player", 0, 0, {})]);
    expect(ok(apply(testData, s, { type: "end-phase" })).bonds).toBeUndefined();
  });
});
