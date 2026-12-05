import { describe, expect, it } from "vitest";
import type { Action } from "./actions";
import { decideAction } from "./ai";
import { getUnit } from "./grid";
import { describeObjective, stormTurn, tideTurn } from "./objectives";
import { canSee, visibleTiles } from "./vision";
import { apply } from "./reducer";
import { makeState, makeUnit, testData } from "./testUtils";
import type { GameState } from "./types";

const run = (s: GameState, a: Action): GameState => {
  const r = apply(testData, s, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

describe("escorting", () => {
  const map = [".......", ".......", "......."];
  const goal = [{ x: 6, y: 1 }];
  const lord = makeUnit("lord", "walker", "player", 0, 0, { isLord: true, items: ["sword"] });
  const cart = makeUnit("cart", "walker", "ally", 1, 1, { ai: "travel", aiExit: goal });
  const foe = makeUnit("foe", "walker", "enemy", 4, 2, { items: ["sword"], stats: { str: 30, skl: 30 } });
  const start: GameState = { ...makeState(map, [lord, cart, foe]), objective: { type: "escort", unitId: "cart", at: goal } };

  it("the charge walks to its goal on its own and never fights", () => {
    const ally = { ...start, phase: "ally" as const };
    const a = decideAction(testData, ally, "cart");
    expect(a).toMatchObject({ type: "wait" });
    expect((a as Extract<Action, { type: "wait" }>).path.at(-1)!.x).toBe(4); // three steps on (Mov 3)
    const next = { ...ally, units: [lord, { ...cart, pos: { x: 3, y: 2 } }, foe] };
    expect(decideAction(testData, next, "cart").type).toBe("wait"); // next to an enemy: still no attack
  });

  it("stops short rather than walk into an enemy's reach, while it is safe where it is", () => {
    const s = { ...start, phase: "ally" as const, units: [lord, { ...cart, pos: { x: 0, y: 1 } }, { ...foe, pos: { x: 6, y: 0 } }] };
    expect(decideAction(testData, s, "cart")).toMatchObject({ path: [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }] });
  });

  it("is won when the charge reaches the goal, and lost when it falls", () => {
    const near = { ...start, phase: "ally" as const, units: [lord, { ...cart, pos: { x: 4, y: 1 } }, foe] };
    expect(run(near, decideAction(testData, near, "cart")).outcome).toBe("victory");
    const exposed = { ...start, phase: "enemy" as const, units: [lord, { ...cart, pos: { x: 4, y: 1 }, hp: 1 }, foe] };
    const r = run(exposed, { type: "attack", unitId: "foe", path: [{ x: 4, y: 2 }], weaponSlot: 0, targetId: "cart" });
    expect(r.outcome).toBe("defeat");
    expect(describeObjective(start)).toBe("Bring cart safely to the marked tiles");
  });
});

describe("the tide", () => {
  const map = ["..dd...", "..dd...", "..dd..."];
  const flats = [{ x: 2, y: 0 }, { x: 3, y: 0 }, { x: 2, y: 1 }, { x: 3, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 2 }];
  const lord = makeUnit("lord", "walker", "player", 2, 1, { isLord: true, items: ["sword"] });
  const foe = makeUnit("foe", "walker", "enemy", 6, 2, { items: ["sword"] });
  const start: GameState = { ...makeState(map, [lord, foe]), tide: { tiles: flats, low: flats.map(() => "sand"), every: 2, high: false } };
  const endTurn = (s: GameState) => run(run(s, { type: "end-phase" }), { type: "end-phase" });
  const at = (s: GameState, x: number, y: number) => s.map.terrain[y * s.map.width + x];

  it("comes in after `every` turns: sea, or shallows under whoever stands there", () => {
    expect(tideTurn(start)).toEqual({ turn: 3, rising: true });
    const t2 = endTurn(start);
    expect(t2.tide!.high).toBe(false);
    const r = apply(testData, run(t2, { type: "end-phase" }), { type: "end-phase" });
    if (!r.ok) throw new Error(r.error);
    const t3 = r.state;
    expect(t3.turn).toBe(3);
    expect(t3.tide!.high).toBe(true);
    expect(at(t3, 3, 1)).toBe("sea");
    expect(at(t3, 2, 1)).toBe("shallows"); // the lord's tile
    expect(r.events).toContainEqual({ type: "tide", rising: true });
    expect(tideTurn(t3)).toEqual({ turn: 5, rising: false });
    // Nobody is stranded: the lord can wade out, but nobody walks onto the sea.
    expect(getUnit(t3, "lord")).toBeDefined();
    expect(apply(testData, t3, { type: "wait", unitId: "lord", path: [{ x: 2, y: 1 }, { x: 1, y: 1 }] }).ok).toBe(true);
    expect(apply(testData, t3, { type: "wait", unitId: "lord", path: [{ x: 2, y: 1 }, { x: 3, y: 1 }] }).ok).toBe(false);
  });

  it("goes out again, leaving the flats as they were", () => {
    const t5 = endTurn(endTurn(endTurn(endTurn(start))));
    expect(t5.turn).toBe(5);
    expect(t5.tide!.high).toBe(false);
    for (const p of flats) expect(at(t5, p.x, p.y)).toBe("sand");
  });
});

describe("sandstorms", () => {
  const map = [".......", ".......", "......."];
  const lord = makeUnit("lord", "walker", "player", 0, 1, { isLord: true, items: ["sword"] });
  const foe = makeUnit("foe", "walker", "enemy", 6, 1, { items: ["sword"] });
  const start: GameState = { ...makeState(map, [lord, foe]), storm: { every: 2, blowing: false } };
  const endTurn = (s: GameState) => run(run(s, { type: "end-phase" }), { type: "end-phase" });

  it("blow in after `every` calm turns and hide all but the tiles next to the army", () => {
    expect(visibleTiles(testData, start)).toBeNull(); // calm: no fog on this map
    expect(stormTurn(start)).toEqual({ turn: 3, blowing: true });
    const t3 = endTurn(endTurn(start));
    expect(t3.storm!.blowing).toBe(true);
    const seen = visibleTiles(testData, t3)!;
    expect(seen.has("1,1")).toBe(true);
    expect(seen.has("2,1")).toBe(false);
    expect(canSee(seen, foe.pos)).toBe(false);
    const t5 = endTurn(endTurn(t3));
    expect(t5.storm!.blowing).toBe(false);
    expect(visibleTiles(testData, t5)).toBeNull();
  });
});

describe("escorting two at once (3.6)", () => {
  const map = [".......", ".......", "......."];
  const goal = [{ x: 6, y: 1 }, { x: 6, y: 2 }];
  const lord = makeUnit("lord", "walker", "player", 0, 0, { isLord: true, items: ["sword"] });
  const a = makeUnit("a", "walker", "ally", 5, 1, { ai: "travel", aiExit: goal, name: "Pim" });
  const b = makeUnit("b", "walker", "ally", 1, 2, { ai: "travel", aiExit: goal, name: "Tilde" });
  const start: GameState = { ...makeState(map, [lord, a, b]), phase: "ally", objective: { type: "escort", unitId: "a", others: ["b"], at: goal } };

  it("is won only once both stand on the goal", () => {
    const one = run(start, { type: "wait", unitId: "a", path: [{ x: 5, y: 1 }, { x: 6, y: 1 }] });
    expect(one.outcome).toBe("ongoing");
    const both = run({ ...one, units: one.units.map((u) => (u.id === "b" ? { ...u, pos: { x: 5, y: 2 } } : u)) }, { type: "wait", unitId: "b", path: [{ x: 5, y: 2 }, { x: 6, y: 2 }] });
    expect(both.outcome).toBe("victory");
  });

  it("names them both in the objective", () => {
    expect(describeObjective(start)).toBe("Bring Pim and Tilde safely to the marked tiles");
  });
});

