import { describe, expect, it } from "vitest";
import { getUnit } from "./grid";
import { apply } from "./reducer";
import { makeState, makeUnit, testData } from "./testUtils";
import type { Action, GameEvent } from "./actions";
import type { GameState } from "./types";

const map = ["....", "....", "...."];

function ok(state: GameState, action: Action): { state: GameState; events: readonly GameEvent[] } {
  const r = apply(testData, state, action);
  if (!r.ok) throw new Error(`Expected success, got: ${r.error}`);
  return r;
}
const rejects = (state: GameState, action: Action) => expect(apply(testData, state, action).ok).toBe(false);
const items = (s: GameState, id: string) => getUnit(s, id)!.inventory.map((i) => `${i.itemId}:${i.uses}`);

describe("staff", () => {
  const healer = makeUnit("h", "walker", "player", 0, 0, { items: ["heal"], stats: { mag: 3 }, growths: { hp: 0, str: 0, mag: 0, skl: 0, spd: 0, lck: 0, def: 0, res: 0, con: 0 } });
  const hurt = makeUnit("t", "walker", "player", 2, 0, { hp: 5 });
  const s = makeState(map, [healer, hurt]);
  const heal: Action = { type: "staff", unitId: "h", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }], slot: 0, targetId: "t" };

  it("heals Mag + power, spends a use and gives experience", () => {
    const r = ok(s, heal);
    expect(getUnit(r.state, "t")!.hp).toBe(18);
    expect(items(r.state, "h")).toEqual(["heal:1"]);
    expect(getUnit(r.state, "h")).toMatchObject({ exp: 11, hasActed: true, pos: { x: 1, y: 0 } });
    expect(getUnit(r.state, "h")!.weaponRanks.staff).toBe(32);
    expect(r.events.map((e) => e.type)).toEqual(["unit-moved", "healed", "exp-gained"]);
  });

  it("does not overheal and breaks the staff on its last use", () => {
    const s2 = makeState(map, [{ ...healer, inventory: [{ itemId: "heal", uses: 1 }] }, { ...hurt, hp: 19 }]);
    const r = ok(s2, heal);
    expect(getUnit(r.state, "t")!.hp).toBe(20);
    expect(items(r.state, "h")).toEqual([]);
    expect(r.events.map((e) => e.type)).toContain("item-broke");
  });

  it("rejects healthy, distant and hostile targets", () => {
    rejects(makeState(map, [healer, { ...hurt, hp: 20 }]), heal);
    rejects(s, { ...heal, path: [{ x: 0, y: 0 }] });
    rejects(makeState(map, [healer, { ...hurt, faction: "enemy" }]), heal);
  });
});

describe("items", () => {
  const u = makeUnit("u", "walker", "player", 0, 0, { items: ["vulnerary", "sword", "lance"], hp: 4 });
  const s = makeState(map, [u]);

  it("uses a vulnerary, ending the turn", () => {
    const r = ok(s, { type: "use-item", unitId: "u", path: [{ x: 0, y: 0 }], slot: 0 });
    expect(getUnit(r.state, "u")).toMatchObject({ hp: 14, hasActed: true });
    expect(items(r.state, "u")[0]).toBe("vulnerary:2");
    rejects(makeState(map, [{ ...u, hp: 20 }]), { type: "use-item", unitId: "u", path: [{ x: 0, y: 0 }], slot: 0 });
    rejects(s, { type: "use-item", unitId: "u", path: [{ x: 0, y: 0 }], slot: 1 });
  });

  it("equips and discards without ending the turn", () => {
    let r = ok(s, { type: "equip", unitId: "u", slot: 2 });
    expect(items(r.state, "u")).toEqual(["lance:40", "vulnerary:3", "sword:40"]);
    r = ok(r.state, { type: "discard", unitId: "u", slot: 1 });
    expect(items(r.state, "u")).toEqual(["lance:40", "sword:40"]);
    expect(getUnit(r.state, "u")!.hasActed).toBe(false);
    rejects(s, { type: "equip", unitId: "u", slot: 0 }); // not a weapon
  });
});

describe("trade", () => {
  const a = makeUnit("a", "walker", "player", 0, 0, { items: ["sword", "vulnerary"] });
  const b = makeUnit("b", "walker", "player", 2, 0, { items: ["lance"] });
  const s = makeState(map, [a, b, makeUnit("e", "walker", "enemy", 3, 2, { items: ["axe"] })]);
  // Combined list: 0 sword, 1 vulnerary, 2 lance.
  const trade: Action = { type: "trade", unitId: "a", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }], targetId: "b", keep: [2, 0] };

  it("exchanges items and locks movement but not the action", () => {
    const r = ok(s, trade);
    expect(items(r.state, "a")).toEqual(["lance:40", "sword:40"]);
    expect(items(r.state, "b")).toEqual(["vulnerary:3"]);
    expect(getUnit(r.state, "a")).toMatchObject({ pos: { x: 1, y: 0 }, hasMoved: true, hasActed: false });
    rejects(r.state, { type: "wait", unitId: "a", path: [{ x: 1, y: 0 }, { x: 1, y: 1 }] });
    expect(ok(r.state, { type: "wait", unitId: "a", path: [{ x: 1, y: 0 }] }).state.units[0]!.hasActed).toBe(true);
  });

  it("resets the movement lock at the next phase", () => {
    const r = ok(ok(s, trade).state, { type: "end-phase" });
    expect(getUnit(r.state, "a")!.hasMoved).toBe(false);
  });

  it("rejects bad partitions and distant or hostile partners", () => {
    rejects(s, { ...trade, keep: [0, 0] });
    rejects(s, { ...trade, keep: [7] });
    rejects(s, { ...trade, path: [{ x: 0, y: 0 }] });
    rejects(s, { ...trade, targetId: "e" });
  });
});

describe("supply", () => {
  const lord = makeUnit("lord", "walker", "player", 0, 0, { items: ["sword"], isLord: true });
  const friend = makeUnit("f", "walker", "player", 3, 0, { items: ["lance"] });
  const s: GameState = { ...makeState(map, [lord, friend]), convoy: [{ itemId: "vulnerary", uses: 3 }] };

  it("lets the lord exchange items with the convoy", () => {
    // Combined: 0 sword, 1 vulnerary (convoy).
    const r = ok(s, { type: "supply", unitId: "lord", path: [{ x: 0, y: 0 }], keep: [0, 1] });
    expect(items(r.state, "lord")).toEqual(["sword:40", "vulnerary:3"]);
    expect(r.state.convoy).toEqual([]);
  });

  it("lets units next to the lord use it, but not others", () => {
    rejects(s, { type: "supply", unitId: "f", path: [{ x: 3, y: 0 }], keep: [] });
    const r = ok(s, { type: "supply", unitId: "f", path: [{ x: 3, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 0 }], keep: [] });
    expect(items(r.state, "f")).toEqual([]);
    expect(r.state.convoy.map((i) => i.itemId)).toEqual(["lance", "vulnerary"]);
  });
});
