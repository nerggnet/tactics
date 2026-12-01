import { describe, expect, it } from "vitest";
import { attackSpeed, forecast, resolveCombat, strikeOrder, triangleBonus } from "./combat";
import { roll100, rollTrueHit } from "./rng";
import { makeState, makeUnit, testData } from "./testUtils";
import type { UnitState, WeaponDef } from "./types";

const rows = ["....", ".f..", "...."];

// Base stats: Str 5, Skl 0, Spd 5, Lck 0, Def 0, Con 10. Test weapons: Mt 5, Hit 100, Wt 5.
function duel(a: UnitState, d: UnitState) {
  return forecast(testData, makeState(rows, [a, d]), a, d);
}

describe("forecast", () => {
  it("computes GBA damage, hit and crit", () => {
    const f = duel(makeUnit("a", "walker", "player", 0, 0, { items: ["lance"] }), makeUnit("d", "walker", "enemy", 1, 0, { items: ["lance"] }));
    // Atk 5+5 − Def 0 = 10; Hit 100 − Avoid (AS 5 × 2) = 90.
    expect(f.attacker).toMatchObject({ damage: 10, hit: 90, crit: 0, strikes: 1, canStrike: true });
    expect(f.defender).toMatchObject({ damage: 10, hit: 90, strikes: 1, canStrike: true });
  });

  it("applies the weapon triangle", () => {
    const f = duel(makeUnit("a", "walker", "player", 0, 0, { items: ["sword"] }), makeUnit("d", "walker", "enemy", 1, 0, { items: ["axe"] }));
    expect(f.attacker).toMatchObject({ damage: 11, hit: 100, triangle: 1 });
    expect(f.defender).toMatchObject({ damage: 9, hit: 75, triangle: -1 });
    expect(triangleBonus("lance", "axe")).toBe(-1);
    expect(triangleBonus("bow", "sword")).toBe(0);
  });

  it("doubles at an attack-speed lead of 4 or more", () => {
    const d = makeUnit("d", "walker", "enemy", 1, 0, { items: ["lance"] });
    expect(duel(makeUnit("a", "walker", "player", 0, 0, { items: ["lance"], stats: { spd: 9 } }), d).attacker.strikes).toBe(2);
    expect(duel(makeUnit("a", "walker", "player", 0, 0, { items: ["lance"], stats: { spd: 8 } }), d).attacker.strikes).toBe(1);
  });

  it("lets the defender double too", () => {
    const f = duel(makeUnit("a", "walker", "player", 0, 0, { items: ["lance"] }), makeUnit("d", "walker", "enemy", 1, 0, { items: ["lance"], stats: { spd: 9 } }));
    expect(f.defender.strikes).toBe(2);
    expect(strikeOrder(f)).toEqual(["attacker", "defender", "defender"]);
  });

  it("reduces attack speed by weapon weight over Con", () => {
    const u = makeUnit("a", "walker", "player", 0, 0, { stats: { spd: 8, con: 2 } });
    expect(attackSpeed(u, testData.items.sword as WeaponDef)).toBe(5);
  });

  it("triples might for effective weapons and gives fliers no terrain bonus", () => {
    const archer = makeUnit("a", "walker", "player", 1, 0, { items: ["bow"] });
    const flyer = makeUnit("d", "flyer", "enemy", 1, 2, { items: ["lance"] });
    const f = forecast(testData, makeState(rows, [archer, flyer]), archer, flyer);
    expect(f.attacker).toMatchObject({ effective: true, damage: 20 }); // 5 + 5×3
  });

  it("adds terrain defence and avoid for the defender", () => {
    // Defender stands in the forest at 1,1: +1 Def, +20 Avoid.
    const f = duel(makeUnit("a", "walker", "player", 0, 1, { items: ["lance"] }), makeUnit("d", "walker", "enemy", 1, 1, { items: ["lance"] }));
    expect(f.attacker).toMatchObject({ damage: 9, hit: 70 });
  });

  it("prevents counters out of range", () => {
    const f = duel(makeUnit("a", "walker", "player", 0, 0, { items: ["bow"] }), makeUnit("d", "walker", "enemy", 2, 0, { items: ["sword"] }));
    expect(f.attacker.canStrike).toBe(true);
    expect(f.defender).toMatchObject({ canStrike: false, strikes: 0, damage: 0 });
    expect(strikeOrder(f)).toEqual(["attacker"]);
  });

  it("an unarmed defender cannot counter", () => {
    const f = duel(makeUnit("a", "walker", "player", 0, 0, { items: ["sword"] }), makeUnit("d", "walker", "enemy", 1, 0));
    expect(f.defender.canStrike).toBe(false);
  });
});

describe("resolveCombat", () => {
  const sure = { skl: 20 }; // Hit 140 − 10 → 100%

  it("stops as soon as someone dies", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["lance"], stats: { ...sure, spd: 9 } });
    const d = makeUnit("d", "walker", "enemy", 1, 0, { items: ["lance"], hp: 8 });
    const r = resolveCombat(testData, makeState(rows, [a, d]), a, d, 42);
    expect(r.strikes).toHaveLength(1);
    expect(r.defender.hp).toBe(0);
  });

  it("plays out a full exchange with doubling", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["lance"], stats: { ...sure, spd: 9, lck: 30 } });
    const d = makeUnit("d", "walker", "enemy", 1, 0, { items: ["lance"], stats: { skl: 0, def: 5 } });
    const r = resolveCombat(testData, makeState(rows, [a, d]), a, d, 42);
    expect(r.strikes.map((s) => s.strikerId)).toEqual(["a", "d", "a"]);
    expect(r.defender.hp).toBe(10); // two hits of 5
  });

  it("spends a weapon use per strike and breaks weapons at zero", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: [{ itemId: "lance", uses: 1 }], stats: { spd: 9 } });
    const d = makeUnit("d", "walker", "enemy", 1, 0, { items: ["lance"], stats: { hp: 99 } });
    const r = resolveCombat(testData, makeState(rows, [a, d]), a, d, 42);
    expect(r.strikes[0]?.weaponBroke).toBe(true);
    expect(r.attacker.inventory).toEqual([]);
    // The broken weapon cannot be used for the follow-up strike.
    expect(r.strikes.map((s) => s.strikerId)).toEqual(["a", "d"]);
    expect(r.defender.inventory[0]?.uses).toBe(39);
  });

  it("is deterministic for a given RNG state", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["lance"] });
    const d = makeUnit("d", "walker", "enemy", 1, 0, { items: ["lance"] });
    const s = makeState(rows, [a, d]);
    expect(resolveCombat(testData, s, a, d, 7)).toEqual(resolveCombat(testData, s, a, d, 7));
  });
});

describe("rng", () => {
  it("rolls integers in [0, 99]", () => {
    let s = 123;
    for (let i = 0; i < 1000; i++) {
      const [v, next] = roll100(s);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(100);
      s = next;
    }
  });

  it("2RN never hits at 0% and always hits at 100%", () => {
    let s = 1;
    for (let i = 0; i < 500; i++) {
      const [miss] = rollTrueHit(s, 0);
      const [hit, next] = rollTrueHit(s, 100);
      expect(miss).toBe(false);
      expect(hit).toBe(true);
      s = next;
    }
  });

  it("2RN makes a displayed 80% hit roughly 92% of the time", () => {
    let s = 99;
    let hits = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const [hit, next] = rollTrueHit(s, 80);
      if (hit) hits++;
      s = next;
    }
    expect(hits / n).toBeGreaterThan(0.9);
    expect(hits / n).toBeLessThan(0.94);
  });
});
