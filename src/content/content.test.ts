import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import type { Action } from "../engine/actions";
import { decideAction } from "../engine/ai";
import { apply } from "../engine/reducer";
import type { GameState } from "../engine/types";
import { chapterBattle, genericStats } from "./battle";
import { BACKDROPS } from "./schema";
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
  it("each have map sprites for every side and a battle sheet", () => {
    const missing = Object.keys(content.data.classes).flatMap((id) => [
      ...["player", "enemy", "ally"].map((side) => `assets/units/${id}_${side}.png`).filter((f) => !existsSync(f)),
      ...(existsSync(`assets/battle/${id}.png`) ? [] : [`assets/battle/${id}.png`]),
    ]);
    expect(missing, "run npm run art").toEqual([]);
  });

  it("each have a battle animation for every weapon type they fight with", () => {
    const fighters = JSON.parse(readFileSync("assets/battle/fighters.json", "utf8")) as {
      classes: Record<string, { count: number; anims: Record<string, Array<[number, number, string?]>> }>;
    };
    for (const cls of Object.values(content.data.classes)) {
      const meta = fighters.classes[cls.id];
      expect(meta, cls.id).toBeDefined();
      for (const anim of ["idle", "dodge", "hit"]) expect(meta!.anims[anim], `${cls.id} ${anim}`).toBeDefined();
      for (const t of cls.weaponTypes.filter((w) => w !== "staff")) {
        const attack = meta!.anims[`attack_${t}`];
        expect(attack, `${cls.id} attack_${t}`).toBeDefined();
        // The blow lands (or the shot leaves) exactly once, and every frame exists.
        expect(attack!.filter((s) => s[2] === "hit" || s[2] === "launch"), `${cls.id} ${t}`).toHaveLength(1);
        for (const [frame] of Object.values(meta!.anims).flat()) expect(frame).toBeLessThan(meta!.count);
      }
    }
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

describe("faces", () => {
  it("every line with an expression has a speaker with a strip of faces", () => {
    const tagged = new Set<string>();
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (node && typeof node === "object") {
        const o = node as { speaker?: unknown; face?: unknown };
        if (typeof o.speaker === "string" && o.face) tagged.add(o.speaker.toLowerCase());
        Object.values(node).forEach(walk);
      }
    };
    walk(Object.values(content.chapters));
    expect(tagged.size).toBeGreaterThan(30);
    const missing = [...tagged].filter((s) => !existsSync(`assets/portraits/${s}.faces.png`));
    expect(missing).toEqual([]);
  });
});

describe("backdrops", () => {
  it("every chapter has one, and every backdrop has its picture", () => {
    expect(Object.values(content.chapters).filter((c) => !c.backdrop).map((c) => c.id)).toEqual([]);
    expect(BACKDROPS.filter((b) => !existsSync(`assets/backdrops/${b}.png`))).toEqual([]);
  });
});

describe("Hold the Pass (chapter 3)", () => {
  it("ends early once every wave is beaten, even if the map was cleared before the last one", () => {
    const b = chapterBattle(content, "ch3", 1);
    // Turn 5: everything so far beaten; the turn-6 wave is still to come.
    const lastWave = b.reinforcements.filter((r) => r.turn === 6);
    let s: GameState = { ...b, turn: 5, phase: "player", units: b.units.filter((u) => u.faction === "player"), reinforcements: lastWave };
    s = step(s, { type: "end-phase" }); // no enemy phase on turn 5: nobody there, nobody due
    expect({ phase: s.phase, turn: s.turn }).toEqual({ phase: "player", turn: 6 });
    s = step(s, { type: "end-phase" }); // turn 6: the wave arrives (its phase used to be skipped)
    expect(s.units.filter((u) => u.faction === "enemy")).toHaveLength(lastWave.length);
    expect(s.reinforcements).toEqual([]);
  });
});
