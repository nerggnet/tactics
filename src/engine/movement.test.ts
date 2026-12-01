import { describe, expect, it } from "vitest";
import { posKey } from "./grid";
import { computeMoveRange, extendPath, shortestPath, validatePath } from "./movement";
import { makeState, makeUnit, testData } from "./testUtils";
import type { Pos } from "./types";

const open7x7 = [".......", ".......", ".......", ".......", ".......", ".......", "......."];

const keys = (ps: Pos[]) => ps.map(posKey);

describe("computeMoveRange", () => {
  it("reaches a diamond of radius Mov on open ground", () => {
    const u = makeUnit("a", "walker", "player", 3, 3);
    const range = computeMoveRange(testData, makeState(open7x7, [u]), u);
    // Diamond of radius 3: 1 + 4 + 8 + 12 = 25 tiles.
    expect(range.nodes.size).toBe(25);
    expect(range.nodes.get("3,0")?.cost).toBe(3);
    expect(range.nodes.has("0,0")).toBe(false);
  });

  it("is clipped by the map edges", () => {
    const u = makeUnit("a", "walker", "player", 0, 0);
    const range = computeMoveRange(testData, makeState(open7x7, [u]), u);
    expect(range.nodes.size).toBe(10); // 1 + 2 + 3 + 4
  });

  it("charges terrain costs by move type", () => {
    const rows = ["f..", "...", "..."];
    const walker = makeUnit("w", "walker", "player", 1, 0);
    const rider = makeUnit("r", "rider", "player", 1, 0);
    expect(computeMoveRange(testData, makeState(rows, [walker]), walker).nodes.get("0,0")?.cost).toBe(2);
    expect(computeMoveRange(testData, makeState(rows, [rider]), rider).nodes.get("0,0")?.cost).toBe(3);
  });

  it("lets fliers cross water that blocks walkers", () => {
    const rows = [".~."];
    const walker = makeUnit("w", "walker", "player", 0, 0);
    const flyer = makeUnit("f", "flyer", "player", 0, 0);
    expect(computeMoveRange(testData, makeState(rows, [walker]), walker).nodes.has("2,0")).toBe(false);
    expect(computeMoveRange(testData, makeState(rows, [flyer]), flyer).nodes.has("2,0")).toBe(true);
  });

  it("blocks walls for everyone", () => {
    const rows = [".#."];
    const flyer = makeUnit("f", "flyer", "player", 0, 0);
    expect(computeMoveRange(testData, makeState(rows, [flyer]), flyer).nodes.has("2,0")).toBe(false);
  });

  it("passes through allies but cannot stop on them", () => {
    const rows = ["...."];
    const a = makeUnit("a", "walker", "player", 0, 0);
    const ally = makeUnit("b", "walker", "ally", 1, 0);
    const range = computeMoveRange(testData, makeState(rows, [a, ally]), a);
    expect(range.nodes.has("2,0")).toBe(true);
    expect(range.nodes.has("1,0")).toBe(true);
    expect(range.stoppable.has("1,0")).toBe(false);
    expect(range.stoppable.has("0,0")).toBe(true); // own tile
  });

  it("cannot pass through enemies", () => {
    const rows = ["...."];
    const a = makeUnit("a", "walker", "player", 0, 0);
    const enemy = makeUnit("e", "walker", "enemy", 1, 0);
    const range = computeMoveRange(testData, makeState(rows, [a, enemy]), a);
    expect(range.nodes.has("1,0")).toBe(false);
    expect(range.nodes.has("2,0")).toBe(false);
  });

  it("finds the cheaper route around forest", () => {
    // To 2,0: through the forest costs 2+1 = 3, around it (down, right, right, up) costs 4.
    const rows = [".f.", "..."];
    const u = makeUnit("a", "walker", "player", 0, 0);
    const range = computeMoveRange(testData, makeState(rows, [u]), u);
    expect(range.nodes.get("2,0")?.cost).toBe(3);
    expect(range.nodes.get("1,1")?.cost).toBe(2);
  });
});

describe("shortestPath", () => {
  it("returns origin-to-target inclusive", () => {
    const u = makeUnit("a", "walker", "player", 0, 0);
    const range = computeMoveRange(testData, makeState(open7x7, [u]), u);
    const path = shortestPath(range, { x: 2, y: 1 })!;
    expect(path[0]).toEqual({ x: 0, y: 0 });
    expect(path.at(-1)).toEqual({ x: 2, y: 1 });
    expect(path).toHaveLength(4);
  });

  it("returns null for unreachable tiles", () => {
    const u = makeUnit("a", "walker", "player", 0, 0);
    const range = computeMoveRange(testData, makeState(open7x7, [u]), u);
    expect(shortestPath(range, { x: 6, y: 6 })).toBeNull();
  });
});

describe("extendPath", () => {
  const u = makeUnit("a", "walker", "player", 3, 3);
  const state = makeState(open7x7, [u]);
  const range = computeMoveRange(testData, state, u);
  const start = [{ x: 3, y: 3 }];

  it("appends adjacent steps the player traces", () => {
    let path = extendPath(testData, state, u, range, start, { x: 4, y: 3 });
    path = extendPath(testData, state, u, range, path, { x: 4, y: 2 });
    expect(keys(path)).toEqual(["3,3", "4,3", "4,2"]);
  });

  it("truncates when backtracking", () => {
    let path = extendPath(testData, state, u, range, start, { x: 4, y: 3 });
    path = extendPath(testData, state, u, range, path, { x: 5, y: 3 });
    path = extendPath(testData, state, u, range, path, { x: 4, y: 3 });
    expect(keys(path)).toEqual(["3,3", "4,3"]);
  });

  it("falls back to a shortest path when the traced path would exceed Mov", () => {
    // Trace a detour: right, up, left (cost 3), then down-left needs a 4th step.
    let path: Pos[] = start;
    for (const p of [{ x: 4, y: 3 }, { x: 4, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 2 }]) {
      path = extendPath(testData, state, u, range, path, p);
    }
    expect(path).toHaveLength(3); // 3,3 → … → 2,2 in two steps
    expect(path.at(-1)).toEqual({ x: 2, y: 2 });
  });

  it("ignores targets outside the range", () => {
    const path = extendPath(testData, state, u, range, start, { x: 0, y: 0 });
    expect(keys(path)).toEqual(["3,3"]);
  });
});

describe("validatePath", () => {
  const rows = ["....", "...."];
  const a = makeUnit("a", "walker", "player", 0, 0);
  const b = makeUnit("b", "walker", "player", 1, 0);
  const e = makeUnit("e", "walker", "enemy", 0, 1);
  const state = makeState(rows, [a, b, e]);

  it("accepts a legal path through an ally", () => {
    expect(validatePath(testData, state, a, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }])).toBeNull();
  });

  it("accepts staying in place", () => {
    expect(validatePath(testData, state, a, [{ x: 0, y: 0 }])).toBeNull();
  });

  it("rejects a path not starting at the unit", () => {
    expect(validatePath(testData, state, a, [{ x: 1, y: 1 }])).toMatch(/start/);
  });

  it("rejects gaps", () => {
    expect(validatePath(testData, state, a, [{ x: 0, y: 0 }, { x: 2, y: 0 }])).toMatch(/contiguous/);
  });

  it("rejects ending on an ally", () => {
    expect(validatePath(testData, state, a, [{ x: 0, y: 0 }, { x: 1, y: 0 }])).toMatch(/occupied/);
  });

  it("rejects moving through an enemy", () => {
    expect(validatePath(testData, state, a, [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }])).toMatch(/hostile/);
  });

  it("rejects paths longer than Mov", () => {
    const path = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }];
    expect(validatePath(testData, state, a, path)).toMatch(/Mov/);
  });
});
