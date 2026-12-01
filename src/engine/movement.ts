import { areAllied, getClass, inBounds, manhattan, neighbors, posKey, samePos, terrainAt, unitAt } from "./grid";
import type { GameData, GameState, Pos, UnitState } from "./types";

export type ReachNode = {
  readonly pos: Pos;
  /** Cheapest movement cost from the origin. */
  readonly cost: number;
  /** Previous tile on a cheapest path; null for the origin. */
  readonly prev: Pos | null;
};

export type MoveRange = {
  readonly unitId: string;
  readonly origin: Pos;
  readonly mov: number;
  /** Every tile the unit can move through, keyed by posKey. */
  readonly nodes: ReadonlyMap<string, ReachNode>;
  /** Tiles the unit can end its move on (reachable and unoccupied, or its own tile). */
  readonly stoppable: ReadonlySet<string>;
};

export function unitMov(data: GameData, unit: UnitState): number {
  return getClass(data, unit.classId).mov;
}

/**
 * Cost for `unit` to enter tile `p`, or null if it cannot enter it at all
 * (impassable terrain, off-map, or occupied by a hostile unit).
 */
export function enterCost(data: GameData, state: GameState, unit: UnitState, p: Pos): number | null {
  if (!inBounds(state.map, p)) return null;
  const occupant = unitAt(state, p);
  if (occupant && occupant.id !== unit.id && !areAllied(occupant.faction, unit.faction)) return null;
  const moveType = getClass(data, unit.classId).moveType;
  const terrain = terrainAt(data, state.map, p);
  const override = getClass(data, unit.classId).terrainCosts?.[terrain.id];
  return override !== undefined ? override : terrain.moveCost[moveType];
}

/**
 * Dijkstra over terrain costs, bounded by the unit's Mov (or by `maxCost`,
 * e.g. Infinity to find paths to distant targets).
 */
export function computeMoveRange(
  data: GameData,
  state: GameState,
  unit: UnitState,
  maxCost: number = unitMov(data, unit),
): MoveRange {
  const mov = maxCost;
  const nodes = new Map<string, ReachNode>();
  const done = new Set<string>();
  const origin: ReachNode = { pos: unit.pos, cost: 0, prev: null };
  nodes.set(posKey(unit.pos), origin);
  const frontier: ReachNode[] = [origin];

  while (frontier.length > 0) {
    // Maps are small; a linear scan is plenty fast and keeps tie-breaking deterministic.
    let best = 0;
    for (let i = 1; i < frontier.length; i++) {
      if (frontier[i]!.cost < frontier[best]!.cost) best = i;
    }
    const current = frontier.splice(best, 1)[0]!;
    const key = posKey(current.pos);
    if (done.has(key)) continue;
    done.add(key);

    for (const next of neighbors(state.map, current.pos)) {
      const step = enterCost(data, state, unit, next);
      if (step === null) continue;
      const cost = current.cost + step;
      if (cost > mov) continue;
      const nextKey = posKey(next);
      const known = nodes.get(nextKey);
      if (known && known.cost <= cost) continue;
      const node: ReachNode = { pos: next, cost, prev: current.pos };
      nodes.set(nextKey, node);
      frontier.push(node);
    }
  }

  const stoppable = new Set<string>();
  for (const [key, node] of nodes) {
    const occupant = unitAt(state, node.pos);
    if (!occupant || occupant.id === unit.id) stoppable.add(key);
  }

  return { unitId: unit.id, origin: unit.pos, mov, nodes, stoppable };
}

/** Cheapest path from the range's origin to `to`, inclusive of both ends. */
export function shortestPath(range: MoveRange, to: Pos): Pos[] | null {
  let node = range.nodes.get(posKey(to));
  if (!node) return null;
  const path: Pos[] = [node.pos];
  while (node.prev) {
    const prev: ReachNode | undefined = range.nodes.get(posKey(node.prev));
    if (!prev) throw new Error("Corrupt move range: broken prev chain");
    node = prev;
    path.push(node.pos);
  }
  return path.reverse();
}

/** Total entry cost of a path (the first tile is the start and is free). */
export function pathCost(data: GameData, state: GameState, unit: UnitState, path: readonly Pos[]): number | null {
  let total = 0;
  for (const p of path.slice(1)) {
    const c = enterCost(data, state, unit, p);
    if (c === null) return null;
    total += c;
  }
  return total;
}

/**
 * GBA-style path drawing: as the cursor moves to `to`, extend the current path
 * by one step when that stays within Mov; backtracking truncates the path;
 * otherwise fall back to a cheapest path. Targets outside the range leave the path unchanged.
 */
export function extendPath(
  data: GameData,
  state: GameState,
  unit: UnitState,
  range: MoveRange,
  path: readonly Pos[],
  to: Pos,
): Pos[] {
  if (!range.nodes.has(posKey(to))) return [...path];

  const existing = path.findIndex((p) => samePos(p, to));
  if (existing >= 0) return path.slice(0, existing + 1);

  const last = path[path.length - 1];
  if (last && manhattan(last, to) === 1) {
    const candidate = [...path, to];
    const cost = pathCost(data, state, unit, candidate);
    if (cost !== null && cost <= range.mov) return candidate;
  }

  return shortestPath(range, to) ?? [...path];
}

/** Returns null if the path is a legal move for the unit, otherwise a reason. */
export function validatePath(data: GameData, state: GameState, unit: UnitState, path: readonly Pos[]): string | null {
  const first = path[0];
  if (!first || !samePos(first, unit.pos)) return "Path must start at the unit's position";

  const seen = new Set<string>([posKey(first)]);
  for (let i = 1; i < path.length; i++) {
    const p = path[i]!;
    if (manhattan(path[i - 1]!, p) !== 1) return `Path is not contiguous at step ${i}`;
    if (seen.has(posKey(p))) return `Path revisits ${posKey(p)}`;
    seen.add(posKey(p));
  }

  const cost = pathCost(data, state, unit, path);
  if (cost === null) return "Path crosses an impassable or hostile-occupied tile";
  if (cost > unitMov(data, unit)) return `Path costs ${cost}, more than Mov ${unitMov(data, unit)}`;

  const end = path[path.length - 1]!;
  const occupant = unitAt(state, end);
  if (occupant && occupant.id !== unit.id) return "Cannot end a move on an occupied tile";
  return null;
}
