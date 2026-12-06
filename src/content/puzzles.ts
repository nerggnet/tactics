// Puzzles (4.3): small battles with no luck. Every strike lands and nothing is critical
// (`state.sure`), the enemies show what they will do (engine/foresight.ts), and nobody may
// fall: win within the turns given. A puzzle is made from a seed by `puzzleBattle`; the ones
// the game offers (content/puzzles.json) were picked by `npm run puzzles`
// (src/sim/puzzles.sim.ts), which only keeps a puzzle once it has found a way to win it, and
// stores that way so the tests can check it still wins.

import { RANK_THRESHOLDS, type GameData, type GameState, type ItemStack, type Pos, type RankType, type UnitState } from "../engine/types";
import type { Action } from "../engine/actions";
import { genericStats } from "./battle";
import type { GameContent } from "./load";
import { random } from "./mapgen";

export const PUZZLE_W = 12;
export const PUZZLE_H = 8;
/** The player's units in a puzzle. */
export const PUZZLE_SQUAD = 3;
/** Character level of everyone in a puzzle (the enemies vary around it). */
const LEVEL = 8;

/** A puzzle: how it is made, and the way it was solved (player actions; end-phase between turns). */
export type PuzzleDef = {
  readonly id: string;
  readonly seed: number;
  readonly turns: 1 | 2;
  /**
   * Enemies have this many tenths less HP (more, when negative; never above their maximum):
   * the picker tunes a puzzle until it can only just be won.
   */
  readonly ease: number;
  readonly solution: readonly Action[];
};

/** The army's characters a puzzle can field, with what they carry. */
const HEROES: readonly { readonly id: string; readonly items: readonly string[] }[] = [
  { id: "aren", items: ["iron_sword"] },
  { id: "bryn", items: ["iron_lance", "iron_sword"] },
  { id: "ilse", items: ["javelin"] },
  { id: "tove", items: ["iron_bow"] },
  { id: "dagny", items: ["iron_axe", "hand_axe"] },
  { id: "rook", items: ["steel_sword"] },
  { id: "liv", items: ["fire"] },
  { id: "wren", items: ["slim_sword"] },
];

/** Enemies a puzzle can field: class and weapons. */
const FOES: readonly { readonly classId: string; readonly items: readonly string[] }[] = [
  { classId: "brigand", items: ["iron_axe"] },
  { classId: "soldier", items: ["iron_lance"] },
  { classId: "archer", items: ["iron_bow"] },
  { classId: "mercenary", items: ["iron_sword"] },
  { classId: "fighter", items: ["hand_axe"] },
  { classId: "knight", items: ["iron_lance"] },
  { classId: "mage", items: ["fire"] },
  { classId: "soldier", items: ["javelin"] },
];

const stackOf = (data: GameData, id: string): ItemStack => ({ itemId: id, uses: data.items[id]!.uses });

/** Weapon ranks good enough for the items (C in each kind carried). */
function ranks(data: GameData, items: readonly string[]): Partial<Record<RankType, number>> {
  const out: Partial<Record<RankType, number>> = {};
  for (const id of items) out[data.items[id]!.kind as RankType] = RANK_THRESHOLDS.C;
  return out;
}

/** The battle for puzzle `seed`: win within `turns`. Same seed, turns and ease, same puzzle. */
export function puzzleBattle(content: GameContent, seed: number, turns: 1 | 2, ease = 0): GameState {
  const data = content.data;
  const r = random((seed * 2654435761) >>> 0);
  const W = PUZZLE_W;
  const H = PUZZLE_H;

  // The ground: open fields with woods, hills and perhaps a wall or a stream.
  const g: string[][] = Array.from({ length: H }, () => Array.from({ length: W }, () => "plains"));
  const set = (x: number, y: number, t: string) => {
    if (x >= 0 && y >= 0 && x < W && y < H) g[y]![x] = t;
  };
  for (let i = 0; i < r.int(3, 6); i++) {
    const [cx, cy] = [r.int(1, W - 2), r.int(0, H - 1)];
    for (let k = 0; k < r.int(1, 4); k++) set(cx + r.int(-1, 1), cy + r.int(-1, 1), "forest");
  }
  for (let i = 0; i < r.int(1, 3); i++) set(r.int(3, W - 3), r.int(0, H - 1), r.chance(0.5) ? "mountain" : "fort");
  if (r.chance(0.35)) {
    const x = r.int(5, 7);
    const gap = r.int(1, H - 2);
    for (let y = 0; y < H; y++) if (Math.abs(y - gap) > 0) set(x, y, r.chance(0.8) ? "wall" : "cracked_wall");
  } else if (r.chance(0.4)) {
    const x = r.int(5, 7);
    const crossings = [r.int(0, 3), r.int(4, H - 1)];
    for (let y = 0; y < H; y++) set(x, y, crossings.includes(y) ? (y === crossings[0] ? "bridge" : "old_bridge") : "water");
  }

  // The army on the left, the enemy to the right: near for one turn, farther for two.
  const free = (p: Pos, taken: readonly Pos[]) =>
    data.terrain[g[p.y]![p.x]!]!.moveCost.foot !== null && !taken.some((q) => q.x === p.x && q.y === p.y);
  const placeIn = (x0: number, x1: number, taken: Pos[]): Pos => {
    for (let k = 0; k < 200; k++) {
      const p = { x: r.int(x0, x1), y: r.int(0, H - 1) };
      if (free(p, taken)) return (taken.push(p), p);
    }
    throw new Error(`puzzle ${seed}: no room`);
  };
  const taken: Pos[] = [];
  const pool = [...HEROES];
  const squad: UnitState[] = [];
  for (let i = 0; i < PUZZLE_SQUAD; i++) {
    const hero = pool.splice(r.int(0, pool.length - 1), 1)[0]!;
    const def = content.units[hero.id]!;
    const cls = data.classes[def.classId]!;
    const stats = genericStats(cls, LEVEL);
    squad.push({
      id: hero.id,
      name: def.name,
      classId: def.classId,
      faction: "player",
      level: LEVEL,
      exp: 0,
      pos: placeIn(0, 2, taken),
      hp: stats.hp,
      stats,
      inventory: hero.items.map((id) => stackOf(data, id)),
      weaponRanks: ranks(data, hero.items),
      hasActed: false,
      hasMoved: false,
      ...(hero.id === "aren" ? { isLord: true } : {}),
    });
  }
  // A unit defeats at most one enemy a turn: as many foes as units for one turn, perhaps one
  // more for two.
  const foes = turns === 1 ? PUZZLE_SQUAD : PUZZLE_SQUAD + r.int(0, 1);
  const enemies: UnitState[] = [];
  for (let i = 0; i < foes; i++) {
    const foe = FOES[r.int(0, FOES.length - 1)]!;
    const cls = data.classes[foe.classId]!;
    const level = LEVEL + r.int(-4, 1);
    const stats = genericStats(cls, level);
    // Most arrive hurt: a puzzle is about who can finish whom, and in what order.
    const hp = r.chance(0.8) ? r.int(Math.ceil(stats.hp * 0.25), stats.hp) : stats.hp;
    enemies.push({
      id: `foe${i}`,
      name: cls.name,
      classId: foe.classId,
      faction: "enemy",
      level,
      exp: 0,
      pos: turns === 1 ? placeIn(3, 7, taken) : placeIn(7, W - 1, taken),
      hp: Math.min(stats.hp, Math.max(1, Math.round((hp * (10 - ease)) / 10))),
      stats,
      inventory: foe.items.map((id) => stackOf(data, id)),
      weaponRanks: ranks(data, foe.items),
      hasActed: false,
      hasMoved: false,
    });
  }

  return {
    map: { width: W, height: H, terrain: g.flat() },
    units: [...squad, ...enemies],
    turn: 1,
    phase: "player",
    objective: { type: "rout" },
    outcome: "ongoing",
    rng: seed >>> 0,
    convoy: [],
    reinforcements: [],
    villages: [],
    chests: [],
    talks: [],
    sure: true,
    limit: { turns, noneFall: true },
    ...(g.flat().includes("forest") && squad.concat(enemies).some((u) => u.inventory.some((s) => s.itemId === "fire")) ? { fire: { burning: [] } } : {}),
  };
}

/** The puzzles the game offers: a numbered list, and one for each day in turn. */
export type PuzzleFile = { readonly list: readonly PuzzleDef[]; readonly daily: readonly PuzzleDef[] };

/** Days since 1 January 1970 for a calendar date (the player's own day, wherever they are). */
export const dayNumber = (date: Date): number => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);

/** Today's puzzle: the daily ones in turn, one a day. */
export const dailyPuzzle = (file: PuzzleFile, date: Date): PuzzleDef => file.daily[dayNumber(date) % file.daily.length]!;
