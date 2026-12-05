import { describe, expect, it } from "vitest";
import { apply } from "../../engine/reducer";
import { makeState, makeUnit, testData } from "../../engine/testUtils";
import { appendLog, LOG_SIZE, logLines } from "./battleLog";

describe("battle log", () => {
  it("tells each strike of a fight, and who fell", () => {
    const me = makeUnit("me", "walker", "player", 0, 0, { items: ["sword"], name: "Aren" });
    const foe = makeUnit("foe", "walker", "enemy", 1, 0, { items: ["axe"], hp: 1, name: "Brigand" });
    const before = makeState([".....", "....."], [me, foe]);
    const r = apply(testData, before, { type: "attack", unitId: "me", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "foe" });
    if (!r.ok) throw new Error(r.error);
    const lines = logLines(testData, before, r.state, r.events);
    expect(lines[0]).toMatch(/^Aren (hit|crit|missed) Brigand/);
    if (!r.state.units.some((u) => u.id === "foe")) expect(lines).toContain("Brigand fell");
  });

  it("announces a phase, with its reinforcements right after it", () => {
    const s = makeState(["."], []);
    const lines = logLines(testData, s, s, [
      { type: "unit-spawned", unitId: "x" },
      { type: "phase-started", phase: "enemy", turn: 2 },
      { type: "unit-spawned", unitId: "y" },
    ]);
    expect(lines).toEqual(["— Turn 2: Enemy Phase —", "Reinforcements: 2 more"]);
  });

  it("keeps only the latest lines", () => {
    const log = appendLog(Array.from({ length: LOG_SIZE }, (_, i) => `old ${i}`), ["new"]);
    expect(log).toHaveLength(LOG_SIZE);
    expect(log.at(-1)).toBe("new");
    expect(log[0]).toBe("old 1");
  });
});
