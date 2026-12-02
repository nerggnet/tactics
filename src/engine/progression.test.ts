import { describe, expect, it } from "vitest";
import type { GameEvent } from "./actions";
import { canWield } from "./items";
import { combatExp, gainExp, gainWeaponExp, MAX_LEVEL } from "./progression";
import { apply } from "./reducer";
import { makeState, makeUnit, testData } from "./testUtils";
import type { Stats } from "./types";

const flat = (n: number): Stats => ({ hp: n, str: n, mag: n, skl: n, spd: n, lck: n, def: n, res: n, con: n });
const player = (opts: Parameters<typeof makeUnit>[5] = {}) =>
  makeUnit("p", "walker", "player", 0, 0, { growths: flat(100), ...opts });

describe("combatExp", () => {
  const me = player();
  const foe = makeUnit("e", "walker", "enemy", 1, 0);

  it("gives 1 for missing every strike", () => expect(combatExp(me, foe, false, false)).toBe(1));
  it("gives 10 for hitting a same-level enemy", () => expect(combatExp(me, foe, true, false)).toBe(10));
  it("gives 45 for killing a same-level enemy", () => expect(combatExp(me, foe, true, true)).toBe(45));
  it("adds 40 for a boss", () => expect(combatExp(me, { ...foe, isBoss: true }, true, true)).toBe(85));
  it("scales with the level difference", () => {
    expect(combatExp(me, { ...foe, level: 5 }, true, true)).toBe(11 + 47);
    expect(combatExp({ ...me, level: 15 }, foe, true, true)).toBe(5);
  });
});

describe("gainExp", () => {
  it("accumulates experience below 100", () => {
    const r = gainExp(testData, player(), 40, 1);
    expect(r.unit).toMatchObject({ exp: 40, level: 1 });
    expect(r.events).toEqual([{ type: "exp-gained", unitId: "p", amount: 40, expBefore: 0, levelBefore: 1 }]);
  });

  it("levels up with guaranteed 100% growths, healing by the HP gained", () => {
    const u = { ...player({ exp: 90 }), hp: 10 };
    const r = gainExp(testData, u, 30, 1);
    expect(r.unit).toMatchObject({ exp: 20, level: 2, hp: 11 });
    expect(r.unit.stats).toMatchObject({ hp: 21, str: 6, def: 1 });
    const levelUp = r.events.find((e): e is Extract<GameEvent, { type: "level-up" }> => e.type === "level-up");
    expect(levelUp?.gains).toMatchObject({ hp: 1, str: 1 });
  });

  it("never exceeds class caps", () => {
    const u = player({ exp: 99, stats: { str: 20 } });
    expect(gainExp(testData, u, 1, 1).unit.stats.str).toBe(20);
  });

  it("rolls growths with the seeded RNG", () => {
    const u = player({ exp: 99, growths: flat(50) });
    const a = gainExp(testData, u, 1, 123);
    expect(gainExp(testData, u, 1, 123)).toEqual(a);
    expect(a.rng).not.toBe(123);
  });

  it("stops at MAX_LEVEL", () => {
    const r = gainExp(testData, player({ level: MAX_LEVEL - 1, exp: 90 }), 50, 1);
    expect(r.unit).toMatchObject({ level: MAX_LEVEL, exp: 0 });
    expect(gainExp(testData, r.unit, 50, 1).events).toEqual([]);
  });

  it("gives enemies nothing", () => {
    const e = makeUnit("e", "walker", "enemy", 0, 0, { growths: flat(100) });
    expect(gainExp(testData, e, 50, 1).unit).toBe(e);
  });
});

describe("weapon ranks", () => {
  it("gains weapon experience in known types only", () => {
    const u = player({ weaponRanks: { sword: 30 } });
    expect(gainWeaponExp(u, "sword", 2).weaponRanks.sword).toBe(32);
    expect(gainWeaponExp(u, "lance", 2).weaponRanks.lance).toBeUndefined();
  });

  it("requires the item's rank", () => {
    const u = player({ items: ["silver"] });
    expect(canWield(testData, u, u.inventory[0]!)).toBe(false);
    expect(canWield(testData, { ...u, weaponRanks: { sword: 181 } }, u.inventory[0]!)).toBe(true);
  });

  it("is earned by attacking, together with character experience", () => {
    const a = player({ items: ["sword"], stats: { skl: 20 } });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["axe"], stats: { hp: 99 } });
    const r = apply(testData, makeState(["...."], [a, e]), { type: "attack", unitId: "p", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "e" });
    if (!r.ok) throw new Error(r.error);
    const after = r.state.units.find((u) => u.id === "p")!;
    expect(after.weaponRanks.sword).toBe(32);
    expect(after.exp).toBe(10);
    expect(r.events.map((ev) => ev.type)).toContain("exp-gained");
  });
});
