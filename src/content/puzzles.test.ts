import { describe, expect, it } from "vitest";
import file from "../../content/puzzles.json";
import { content } from ".";
import { dailyPuzzle, puzzleBattle, type PuzzleFile } from "./puzzles";
import { foresee } from "../engine/foresight";
import { playLine, solveThisTurn } from "../engine/solver";

const puzzles = file as unknown as PuzzleFile;
const all = [...puzzles.list, ...puzzles.daily];

describe("puzzles", () => {
  it("every puzzle on offer is still won by the way that was found for it", () => {
    for (const p of all) {
      const final = playLine(content.data, puzzleBattle(content, p.seed, p.turns, p.ease), p.solution);
      expect(final.outcome, p.id).toBe("victory");
    }
  });

  it("are made the same way from the same seed, with no luck and nobody allowed to fall", () => {
    const a = puzzleBattle(content, 7, 2, 1);
    expect(puzzleBattle(content, 7, 2, 1)).toEqual(a);
    expect(a).toMatchObject({ sure: true, limit: { turns: 2, noneFall: true }, objective: { type: "rout" } });
    expect(a.units.filter((u) => u.faction === "player")).toHaveLength(3);
  });

  it("a two-turn puzzle can't be won in one", () => {
    for (const p of puzzles.list.filter((x) => x.turns === 2)) {
      expect(solveThisTurn(content.data, puzzleBattle(content, p.seed, p.turns, p.ease), 20_000).solution, p.id).toBeNull();
    }
  });

  it("is lost once its turns are over", () => {
    const p = puzzles.list.find((x) => x.turns === 1)!;
    expect(playLine(content.data, puzzleBattle(content, p.seed, p.turns, p.ease), [{ type: "end-phase" }]).outcome).toBe("defeat");
  });

  it("foresight shows what the enemy phase really does", () => {
    for (const p of puzzles.list.filter((x) => x.turns === 2)) {
      const start = puzzleBattle(content, p.seed, p.turns, p.ease);
      const end = p.solution.findIndex((a) => a.type === "end-phase");
      const before = playLine(content.data, start, p.solution.slice(0, end));
      const seen = foresee(content.data, before);
      const after = playLine(content.data, before, [{ type: "end-phase" }]);
      for (const m of seen.moves) {
        const u = after.units.find((x) => x.id === m.unitId);
        if (u) expect(u.pos, `${p.id} ${m.unitId}`).toEqual(m.to);
      }
      for (const u of after.units.filter((x) => x.faction === "player")) {
        const hit = seen.moves.filter((m) => m.targetId === u.id).reduce((n, m) => n + (m.damage ?? 0), 0);
        expect(before.units.find((x) => x.id === u.id)!.hp - hit, `${p.id} ${u.id}`).toBe(u.hp);
      }
    }
  });

  it("today's puzzle changes each day and comes round again", () => {
    const d = (day: number) => dailyPuzzle(puzzles, new Date(2027, 0, day)).id;
    expect(d(1)).not.toBe(d(2));
    expect(dailyPuzzle(puzzles, new Date(2027, 0, 1)).id).toBe(dailyPuzzle(puzzles, new Date(2027, 0, 1 + puzzles.daily.length)).id);
  });
});
