// `npm run puzzles`: picks the puzzles the game offers (content/puzzles.json). For each seed
// it makes the puzzle (content/puzzles.ts) and keeps it only if
// - a way to win is found: for one turn by searching every order of attacks
//   (engine/solver.ts), for two by trying many first turns at random and searching the second;
// - it isn't too easy: random attacks seldom win it, and a two-turn puzzle can't be won in
//   one. (Advice is off in puzzles; whether the tactician would win shows in the report.)
// The way found is stored with it; puzzles.test.ts replays it so a later change to the rules
// or the AI can't quietly make a puzzle impossible. With WRITE_PUZZLES=1 it writes the file.

import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { content } from "../content";
import { puzzleBattle, type PuzzleDef } from "../content/puzzles";
import type { Action } from "../engine/actions";
import { random } from "../content/mapgen";
import { apply } from "../engine/reducer";
import { attackActions, playLine, solveThisTurn } from "../engine/solver";
import { advise, newTacticianMemory } from "../engine/tactician";
import { computeMoveRange, shortestPath } from "../engine/movement";
import type { GameState } from "../engine/types";

const data = content.data;
/** How many puzzles to pick of each kind (the list), and for the daily puzzle. */
const LIST = { 1: 8, 2: 8 } as const;
const DAILY = 60;
const PLAYOUTS = 160;

const ready = (s: GameState) => s.units.filter((u) => u.faction === "player" && !u.hasActed);

/** The tactician playing every unit for `turns` turns: does it win? */
function tacticianWins(start: GameState): boolean {
  const memory = newTacticianMemory();
  let s = start;
  for (let guard = 0; s.outcome === "ongoing" && guard < 40; guard++) {
    const u = ready(s)[0];
    s = playLine(data, s, [u ? advise(data, s, u.id, memory).action : { type: "end-phase" }]);
  }
  return s.outcome === "victory";
}

/** Random attacks (any unit, any attack) until none is left: the share of such tries that win. */
function randomWinRate(start: GameState, seed: number, tries = 200): number {
  const r = random(seed);
  let wins = 0;
  for (let k = 0; k < tries; k++) {
    let s = start;
    for (;;) {
      const options = ready(s).flatMap((u) => attackActions(data, s, u.id, 1));
      if (options.length === 0 || s.outcome !== "ongoing") break;
      const res = apply(data, s, options[r.int(0, options.length - 1)]!);
      if (!res.ok) break;
      s = res.state;
    }
    if (s.outcome === "victory") wins++;
  }
  return wins / tries;
}

/** A random first turn: each unit attacks something (half the time, if it can) or moves somewhere. */
function randomTurn(start: GameState, r: ReturnType<typeof random>): Action[] {
  let s = start;
  const line: Action[] = [];
  const order = ready(s).map((u) => u.id).sort(() => r.next() - 0.5);
  for (const id of order) {
    const attacks = attackActions(data, s, id, 1);
    let a: Action;
    if (attacks.length > 0 && r.chance(0.5)) a = attacks[r.int(0, attacks.length - 1)]!;
    else {
      const u = s.units.find((x) => x.id === id)!;
      const range = computeMoveRange(data, s, u);
      const tiles = [...range.stoppable];
      const [x, y] = tiles[r.int(0, tiles.length - 1)]!.split(",").map(Number) as [number, number];
      a = { type: "wait", unitId: id, path: shortestPath(range, { x, y })! };
    }
    const res = apply(data, s, a);
    if (!res.ok || res.state.outcome !== "ongoing") continue;
    s = res.state;
    line.push(a);
  }
  return [...line, { type: "end-phase" }];
}

type Verdict = { readonly solution: Action[] | null; readonly why: string; readonly ease: number };

/**
 * Tunes puzzle `seed` until it can only just be won, then judges it: from the toughest
 * enemies (more HP) toward weaker ones, a tenth at a time; the first that can be won counts.
 */
export function judge(seed: number, turns: 1 | 2): Verdict {
  for (let ease = turns === 1 ? -5 : 0; ease <= 6; ease++) {
    const v = judgeAt(seed, turns, ease);
    if (v.why !== "unsolved") return { ...v, ease };
  }
  return { solution: null, why: "unsolved", ease: 0 };
}

function judgeAt(seed: number, turns: 1 | 2, ease: number): Omit<Verdict, "ease"> {
  const start = puzzleBattle(content, seed, turns, ease);
  const now = solveThisTurn(data, start, 60_000);
  if (turns === 1) {
    if (!now.solution) return { solution: null, why: "unsolved" };
    const rate = randomWinRate(start, seed);
    if (rate > 0.25) return { solution: null, why: `easy (${rate})` };
    return { solution: now.solution, why: `ok (${rate}${tacticianWins(start) ? ", tactician wins" : ""})` };
  }
  if (now.solution) return { solution: null, why: "wins in one turn" };
  const r = random(seed ^ 0x7e57);
  let wins = 0;
  let found: Action[] | null = null;
  for (let k = 0; k < PLAYOUTS; k++) {
    const first = randomTurn(start, r);
    const mid = playLine(data, start, first);
    if (mid.outcome !== "ongoing") continue;
    const second = solveThisTurn(data, mid, 4_000);
    if (!second.solution) continue;
    wins++;
    found ??= [...first, ...second.solution];
  }
  if (!found) return { solution: null, why: "unsolved" };
  if (wins / PLAYOUTS > 0.35) return { solution: null, why: `easy (${wins / PLAYOUTS})` };
  return { solution: found, why: `ok (${wins / PLAYOUTS}${tacticianWins(start) ? ", tactician wins" : ""})` };
}

it("reports how puzzles fare", () => {
  if (process.env.WRITE_PUZZLES) return;
  const t0 = Date.now();
  for (const turns of [1, 2] as const) {
    const verdicts: string[] = [];
    for (let seed = 1; seed <= Number(process.env.PUZZLE_SEEDS ?? 20); seed++) {
      const v = judge(seed, turns);
      verdicts.push(`${seed}: ${v.why} ease ${v.ease}`);
    }
    console.log(`${turns} turn(s):\n  ${verdicts.join("\n  ")}`);
  }
  console.log(`${Date.now() - t0} ms`);
});

it.skipIf(!process.env.WRITE_PUZZLES)("writes content/puzzles.json", () => {
  const pick = (turns: 1 | 2, from: number, count: number): PuzzleDef[] => {
    const out: PuzzleDef[] = [];
    for (let seed = from; out.length < count; seed++) {
      const v = judge(seed, turns);
      if (v.solution) out.push({ id: `${turns}-${seed}`, seed, turns, ease: v.ease, solution: v.solution });
    }
    return out;
  };
  const list = [...pick(1, 1, LIST[1]), ...pick(2, 1, LIST[2])];
  const daily: PuzzleDef[] = [];
  for (let i = 0; daily.length < DAILY; i++) daily.push(...pick(i % 3 === 2 ? 2 : 1, 10_000 + i * 1000, 1));
  const file = { list, daily };
  expect(list).toHaveLength(LIST[1] + LIST[2]);
  writeFileSync("content/puzzles.json", `${JSON.stringify(file, null, 1)}\n`);
});
