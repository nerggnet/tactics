import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import type { Action } from "../engine/actions";
import { decideAction } from "../engine/ai";
import { apply } from "../engine/reducer";
import type { GameState } from "../engine/types";
import { chapterBattle, genericStats } from "./battle";
import { content } from "./index";

const { data } = content;

function step(state: GameState, action: Action): GameState {
  const r = apply(data, state, action);
  if (!r.ok) throw new Error(`Illegal ${action.type}: ${r.error}`);
  return r.state;
}

/** Lets the AI play every faction until the battle ends (or a turn cap is hit). */
function autoplay(chapterId: string, seed: number, maxTurns = 40): GameState {
  let state = chapterBattle(content, chapterId, seed);
  while (state.outcome === "ongoing" && state.turn <= maxTurns) {
    for (const id of state.units.filter((u) => u.faction === state.phase).map((u) => u.id)) {
      if (state.outcome !== "ongoing") break;
      if (!state.units.find((u) => u.id === id && !u.hasActed)) continue; // died or asleep
      state = step(state, decideAction(data, state, id));
    }
    if (state.outcome === "ongoing") state = step(state, { type: "end-phase" });
  }
  return state;
}

const chapterIds = Object.keys(content.chapters);

describe("bundled content", () => {
  it("loads and validates", () => {
    expect(chapterIds.length).toBeGreaterThan(0);
    expect(content.chapters[content.firstChapter]).toBeDefined();
  });

  it.each(chapterIds)("chapter %s places every unit on its own passable tile", (id) => {
    const s = chapterBattle(content, id, 1);
    const seen = new Set<string>();
    for (const u of s.units) {
      const key = `${u.pos.x},${u.pos.y}`;
      expect(seen.has(key), `${u.id} overlaps another unit at ${key}`).toBe(false);
      seen.add(key);
      const terrain = data.terrain[s.map.terrain[u.pos.y * s.map.width + u.pos.x]!]!;
      const moveType = data.classes[u.classId]!.moveType;
      expect(terrain.moveCost[moveType], `${u.id} stands on impassable ${terrain.id}`).not.toBeNull();
    }
  });

  // AI-vs-AI playthroughs catch unwinnable maps (sealed rooms, unreachable bosses)
  // and any illegal action the AI might produce. Seize chapters can't be won by the
  // AI (it doesn't seize), so only rout chapters are required to conclude.
  it.each(chapterIds.flatMap((id) => [1, 2, 3, 42].map((seed) => [id, seed] as const)))(
    "chapter %s plays out legally with AI on both sides (seed %i)",
    (id, seed) => {
      const end = autoplay(id, seed);
      if (content.chapters[id]!.objective.type === "rout") expect(end.outcome).not.toBe("ongoing");
    },
  );

  it("is reproducible for a given seed", () => {
    expect(autoplay(content.firstChapter, 7)).toEqual(autoplay(content.firstChapter, 7));
  });
});

describe("genericStats", () => {
  it("adds average growth per level and a bonus", () => {
    const knight = data.classes.knight!;
    const s = genericStats(knight, 5, { hp: 4, def: 1 });
    expect(s.hp).toBe(knight.baseStats.hp + Math.round((4 * knight.growths.hp) / 100) + 4);
    expect(s.def).toBe(knight.baseStats.def + Math.round((4 * knight.growths.def) / 100) + 1);
    expect(genericStats(knight, 1)).toEqual(knight.baseStats);
  });
});

describe("chapter 2", () => {
  it("is a seize map with the boss on the seize point", () => {
    const s = chapterBattle(content, "ch2", 1);
    expect(s.objective).toEqual({ type: "seize", at: { x: 16, y: 1 } });
    expect(s.units.find((u) => u.name === "Hald")?.pos).toEqual({ x: 16, y: 1 });
    expect(s.map.terrain[1 * s.map.width + 16]).toBe("throne");
  });
});

describe("classes", () => {
  it("each have map and battle sprites for every side", () => {
    const missing = Object.keys(content.data.classes).flatMap((id) =>
      ["player", "enemy", "ally"].flatMap((side) =>
        [`assets/units/${id}_${side}.png`, `assets/battle/${id}_${side}.png`].filter((f) => !existsSync(f)),
      ),
    );
    expect(missing, "run npm run art").toEqual([]);
  });

  it("each have a skill, except the enemies' rank and file", () => {
    const without = Object.values(content.data.classes).filter((c) => !c.skill).map((c) => c.id);
    expect(without.sort()).toEqual(["brigand", "soldier"]);
  });

  it("promote into tier-2 classes, with two to choose from for all but the lord", () => {
    for (const c of Object.values(content.data.classes).filter((c) => c.tier === 1 && c.promotesTo)) {
      expect(c.promotesTo!.length, c.id).toBe(c.id === "lord" ? 1 : 2);
    }
  });
});
