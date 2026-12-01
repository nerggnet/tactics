import { describe, expect, it } from "vitest";
import { decideAction } from "./ai";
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
