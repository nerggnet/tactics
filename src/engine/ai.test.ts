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
