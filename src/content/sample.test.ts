import { describe, expect, it } from "vitest";
import { decideAction } from "../engine/ai";
import { apply } from "../engine/reducer";
import type { Action } from "../engine/actions";
import type { GameState } from "../engine/types";
import { createSampleBattle, sampleData } from "./sample";

function step(state: GameState, action: Action): GameState {
  const r = apply(sampleData, state, action);
  if (!r.ok) throw new Error(`Illegal ${action.type}: ${r.error}`);
  return r.state;
}

/** Lets the AI play every faction until the battle ends (or a turn cap is hit). */
function autoplay(seed: number, maxTurns = 40): GameState {
  let state = createSampleBattle(seed);
  while (state.outcome === "ongoing" && state.turn <= maxTurns) {
    for (const id of state.units.filter((u) => u.faction === state.phase).map((u) => u.id)) {
      if (state.outcome !== "ongoing") break;
      if (!state.units.some((u) => u.id === id)) continue; // died during this phase
      state = step(state, decideAction(sampleData, state, id));
    }
    if (state.outcome === "ongoing") state = step(state, { type: "end-phase" });
  }
  return state;
}

describe("sample battle", () => {
  it("references only known content", () => {
    const s = createSampleBattle(1);
    for (const u of s.units) {
      expect(sampleData.classes[u.classId], u.id).toBeDefined();
      for (const i of u.inventory) expect(sampleData.items[i.itemId], `${u.id}: ${i.itemId}`).toBeDefined();
    }
    for (const t of s.map.terrain) expect(sampleData.terrain[t]).toBeDefined();
  });

  it.each([1, 2, 3, 42, 1337])("plays out legally to a conclusion with AI on both sides (seed %i)", (seed) => {
    const end = autoplay(seed);
    expect(end.outcome).not.toBe("ongoing");
  });

  it("is reproducible for a given seed", () => {
    expect(autoplay(7)).toEqual(autoplay(7));
  });
});
