import { describe, expect, it } from "vitest";
import { decideAction, scoreAttack } from "./ai";
import { apply } from "./reducer";
import { makeState, makeUnit, testData } from "./testUtils";
import type { GameState } from "./types";

const open = ["..........", "..........", "..........", ".........."];

const enemyPhase = (s: GameState): GameState => ({ ...s, phase: "enemy" });

describe("decideAction", () => {
  it("attacks a unit within reach", () => {
    const p = makeUnit("p", "walker", "player", 3, 0, { items: ["sword"] });
    const e = makeUnit("e", "walker", "enemy", 0, 0, { items: ["axe"] });
    const s = enemyPhase(makeState(open, [p, e]));
    const action = decideAction(testData, s, "e");
    expect(action).toMatchObject({ type: "attack", targetId: "p" });
    expect(apply(testData, s, action).ok).toBe(true);
  });

  it("prefers a target it can kill", () => {
    const tough = makeUnit("tough", "walker", "player", 2, 0, { items: ["sword"], stats: { hp: 40 } });
    const weak = makeUnit("weak", "walker", "player", 0, 2, { items: ["sword"], hp: 5 });
    const e = makeUnit("e", "walker", "enemy", 0, 0, { items: ["lance"], stats: { skl: 20 } });
    const action = decideAction(testData, enemyPhase(makeState(open, [tough, weak, e])), "e");
    expect(action).toMatchObject({ type: "attack", targetId: "weak" });
  });

  it("moves toward the nearest hostile when nothing is in reach", () => {
    const p = makeUnit("p", "walker", "player", 9, 0, { items: ["sword"] });
    const e = makeUnit("e", "walker", "enemy", 0, 0, { items: ["axe"] });
    const s = enemyPhase(makeState(open, [p, e]));
    const action = decideAction(testData, s, "e");
    expect(action.type).toBe("wait");
    if (action.type !== "wait") return;
    expect(action.path).toHaveLength(4); // Mov 3
    expect(action.path.at(-1)!.x).toBe(3);
    expect(apply(testData, s, action).ok).toBe(true);
  });

  it("keeps stationary units in place", () => {
    const near = makeUnit("near", "walker", "player", 1, 0, { items: ["sword"] });
    const far = makeUnit("far", "walker", "player", 3, 3, { items: ["sword"] });
    const boss = makeUnit("boss", "walker", "enemy", 0, 0, { items: ["axe"], ai: "stationary" });
    const attack = decideAction(testData, enemyPhase(makeState(open, [near, far, boss])), "boss");
    expect(attack).toMatchObject({ type: "attack", targetId: "near", path: [{ x: 0, y: 0 }] });

    const idle = decideAction(testData, enemyPhase(makeState(open, [far, boss])), "boss");
    expect(idle).toEqual({ type: "wait", unitId: "boss", path: [{ x: 0, y: 0 }] });
  });

  it("closes in as far as it can when no attack position is reachable", () => {
    const walled = ["..#..", "..#.."];
    const p = makeUnit("p", "walker", "player", 4, 0, { items: ["sword"] });
    const e = makeUnit("e", "walker", "enemy", 0, 0, { items: ["axe"] });
    const action = decideAction(testData, enemyPhase(makeState(walled, [p, e])), "e");
    expect(action).toMatchObject({ type: "wait", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }] });
  });

  it("stays put when there are no hostiles", () => {
    const e = makeUnit("e", "walker", "enemy", 0, 0, { items: ["axe"] });
    expect(decideAction(testData, enemyPhase(makeState(open, [e])), "e")).toEqual({
      type: "wait",
      unitId: "e",
      path: [{ x: 0, y: 0 }],
    });
  });
});

describe("smarter enemies", () => {
  it("finish off a wounded unit rather than spread damage", () => {
    const fresh = makeUnit("fresh", "walker", "player", 1, 0, { items: ["sword"] });
    const hurt = makeUnit("hurt", "walker", "player", 0, 1, { items: ["sword"], hp: 9 });
    const e = makeUnit("e", "walker", "enemy", 0, 0, { items: ["axe"] });
    expect(decideAction(testData, enemyPhase(makeState(open, [fresh, hurt, e])), "e")).toMatchObject({ type: "attack", targetId: "hurt" });
  });

  it("don't throw themselves at a counter that would kill them", () => {
    const killer = makeUnit("killer", "walker", "player", 2, 0, { items: ["sword"], stats: { str: 20, skl: 30, spd: 20 } });
    const e = makeUnit("e", "walker", "enemy", 0, 0, { items: ["axe"], hp: 10 });
    const action = decideAction(testData, enemyPhase(makeState(open, [killer, e])), "e");
    expect(action.type).not.toBe("attack");
  });

  it("fall back toward a healer when badly hurt", () => {
    const p = makeUnit("p", "walker", "player", 3, 0, { items: ["sword"] });
    const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["axe"], hp: 5 });
    const healer = makeUnit("h", "walker", "enemy", 0, 3, { items: ["heal"] });
    const action = decideAction(testData, enemyPhase(makeState(open, [p, e, healer])), "e");
    expect(action.type).toBe("wait");
    if (action.type !== "wait") return;
    const end = action.path.at(-1)!;
    expect(Math.abs(end.x - 3) + Math.abs(end.y - 0)).toBeGreaterThan(2); // out of the player's reach (Mov 3 + range 1 from x=3 is 4; at least moved away)
  });

  it("still go for a likely kill even when hurt", () => {
    const p = makeUnit("p", "walker", "player", 3, 0, { items: ["sword"], hp: 3 });
    const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["axe"], hp: 5, stats: { skl: 30 } });
    expect(decideAction(testData, enemyPhase(makeState(open, [p, e])), "e")).toMatchObject({ type: "attack", targetId: "p" });
  });
});

describe("smarter enemies (3.2)", () => {
  const wide = ["..............", "..............", "..............", ".............."];

  it("drink a Salve when hurt and unable to finish anyone", () => {
    const p = makeUnit("p", "walker", "player", 3, 0, { items: ["sword"] });
    const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["axe", "vulnerary"], hp: 8 });
    const s = enemyPhase(makeState(open, [p, e]));
    const action = decideAction(testData, s, "e");
    expect(action).toMatchObject({ type: "use-item", slot: 1 });
    expect(apply(testData, s, action).ok).toBe(true);
  });

  it("still go for a likely kill instead of drinking", () => {
    const p = makeUnit("p", "walker", "player", 3, 0, { items: ["sword"], hp: 3 });
    const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["axe", "vulnerary"], hp: 8, stats: { skl: 30 } });
    expect(decideAction(testData, enemyPhase(makeState(open, [p, e])), "e")).toMatchObject({ type: "attack" });
  });

  it("keep a squad together: one ahead of the rest waits for them", () => {
    const p = makeUnit("p", "walker", "player", 13, 0, { items: ["sword"] });
    const rear = makeUnit("rear", "walker", "enemy", 0, 0, { items: ["axe"], aiGroup: "g" });
    const ahead = makeUnit("ahead", "walker", "enemy", 3, 0, { items: ["axe"], aiGroup: "g" });
    // The rear is 13 tiles from the player, so the one ahead (already at 10) may not go nearer than 11.
    expect(decideAction(testData, enemyPhase(makeState(wide, [p, rear, ahead])), "ahead")).toMatchObject({ type: "wait", path: [{ x: 3, y: 0 }] });
    // Ungrouped, it goes its whole Mov.
    const { aiGroup: _, ...loner } = ahead;
    const alone = decideAction(testData, enemyPhase(makeState(wide, [p, rear, loner])), "ahead");
    if (alone.type !== "wait") throw new Error("expected a move");
    expect(alone.path.at(-1)!).toEqual({ x: 6, y: 0 });
  });

  it("let a squad loose once one of them is hurt", () => {
    const p = makeUnit("p", "walker", "player", 13, 0, { items: ["sword"] });
    const rear = makeUnit("rear", "walker", "enemy", 0, 0, { items: ["axe"], aiGroup: "g", hp: 10 });
    const ahead = makeUnit("ahead", "walker", "enemy", 3, 0, { items: ["axe"], aiGroup: "g" });
    const action = decideAction(testData, enemyPhase(makeState(wide, [p, rear, ahead])), "ahead");
    if (action.type !== "wait") throw new Error("expected a move");
    expect(action.path.at(-1)!).toEqual({ x: 6, y: 0 });
  });

  it("keep a guard near its ward: it fights only from there, and otherwise holds", () => {
    const boss = makeUnit("boss", "walker", "enemy", 0, 0, { items: ["axe"], ai: "stationary" });
    const guard = makeUnit("guard", "walker", "enemy", 1, 0, { items: ["axe"], ai: "guard", aiGuard: "boss" });
    const far = makeUnit("p", "walker", "player", 6, 0, { items: ["sword"] });
    const hold = decideAction(testData, enemyPhase(makeState(wide, [boss, guard, far])), "guard");
    expect(hold).toMatchObject({ type: "wait", path: [{ x: 1, y: 0 }] });
    const near = makeUnit("p", "walker", "player", 3, 0, { items: ["sword"] });
    expect(decideAction(testData, enemyPhase(makeState(wide, [boss, guard, near])), "guard")).toMatchObject({ type: "attack", targetId: "p" });
    // Without its ward it is an ordinary enemy.
    const loose = decideAction(testData, enemyPhase(makeState(wide, [guard, far])), "guard");
    if (loose.type !== "wait") throw new Error("expected a move");
    expect(loose.path.at(-1)!).toEqual({ x: 4, y: 0 });
  });

  it("weigh the counter harder when cautious (Hard)", () => {
    const f = {
      attacker: { hp: 10, maxHp: 10, damage: 3, strikes: 1, hit: 70, crit: 0 },
      defender: { hp: 20, maxHp: 20, damage: 10, strikes: 1, hit: 60, crit: 0 },
    } as unknown as Parameters<typeof scoreAttack>[0];
    expect(scoreAttack(f, true)).toBeLessThan(scoreAttack(f));
    expect(scoreAttack(f, true)).toBeLessThan(0);
  });
});
