import { describe, expect, it } from "vitest";
import { terrainAt } from "./grid";
import { apply } from "./reducer";
import { makeState, makeUnit, testData } from "./testUtils";

describe("thin ice (3.6)", () => {
  const map = ["iii.", "...."];

  it("breaks into water once a unit moves off it, right after the move", () => {
    const u = makeUnit("u", "walker", "player", 0, 0, { items: ["sword"] });
    const other = makeUnit("o", "walker", "player", 3, 1);
    const s = makeState(map, [u, other]);
    const r = apply(testData, s, { type: "wait", unitId: "u", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] });
    if (!r.ok) throw new Error(r.error);
    expect(terrainAt(testData, r.state.map, { x: 0, y: 0 }).id).toBe("water");
    // Only the tile it left: the ones it crossed, and the one it stands on, hold.
    expect(terrainAt(testData, r.state.map, { x: 1, y: 0 }).id).toBe("ice");
    expect(terrainAt(testData, r.state.map, { x: 2, y: 0 }).id).toBe("ice");
    expect(r.events.map((e) => e.type).slice(0, 2)).toEqual(["unit-moved", "terrain-changed"]);
  });

  it("holds while the unit stays on it", () => {
    const u = makeUnit("u", "walker", "player", 0, 0);
    const r = apply(testData, makeState(map, [u, makeUnit("o", "walker", "player", 3, 1)]), { type: "wait", unitId: "u", path: [{ x: 0, y: 0 }] });
    if (!r.ok) throw new Error(r.error);
    expect(terrainAt(testData, r.state.map, { x: 0, y: 0 }).id).toBe("ice");
  });
});
