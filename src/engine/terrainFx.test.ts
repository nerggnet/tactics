import { describe, expect, it } from "vitest";
import { forecast } from "./combat";
import { terrainIdAt } from "./grid";
import { apply } from "./reducer";
import { breakableFrom, daylightTurn, FIRE_DAMAGE, fireFront, ignite, NIGHT_MIGHT } from "./terrainFx";
import { makeState, makeUnit, testData } from "./testUtils";
import { visibleTiles } from "./vision";
import type { GameData, GameState } from "./types";

const none = { foot: null, armor: null, horse: null, flier: null, pirate: null };
const open = { foot: 1, armor: 1, horse: 1, flier: 1, pirate: 1 };
const data: GameData = {
  ...testData,
  terrain: {
    ...testData.terrain,
    forest: { ...testData.terrain.forest!, ignitesTo: "fire" },
    fire: { id: "fire", name: "Fire", avoid: 0, def: 0, moveCost: none, burnsOutTo: "ash" },
    ash: { id: "ash", name: "Ashes", avoid: 0, def: 0, moveCost: open },
    old_bridge: { id: "old_bridge", name: "Old Bridge", avoid: 0, def: 0, moveCost: open, breaksTo: "water" },
  },
  items: {
    ...testData.items,
    fire_tome: { id: "fire_tome", name: "Fire", kind: "anima", might: 5, hit: 100, crit: 0, weight: 1, range: [1, 2], uses: 40, rank: "E", wexp: 1, ignites: true },
    dark_tome: { id: "dark_tome", name: "Shade", kind: "dark", might: 5, hit: 100, crit: 0, weight: 1, range: [1, 2], uses: 40, rank: "E", wexp: 1 },
  },
  classes: { ...testData.classes, mage: { ...testData.classes.walker!, id: "mage", weaponTypes: ["anima", "dark"] } },
};

const at = (s: GameState, x: number, y: number) => terrainIdAt(s.map, { x, y });
const endTurn = (s: GameState): GameState => {
  let next = s;
  do {
    const r = apply(data, next, { type: "end-phase" });
    if (!r.ok) throw new Error(r.error);
    next = r.state;
  } while (next.phase !== "player");
  return next;
};

describe("fire", () => {
  const rows = ["fff.", "ffff", "...."];

  it("spreads to the forest next to it each turn and burns out to ash", () => {
    const p = makeUnit("p", "walker", "player", 3, 2, { items: ["sword"] });
    let s = ignite(data, { ...makeState(rows, [p]), fire: { burning: [] } }, [{ x: 0, y: 0 }]).state;
    expect(at(s, 0, 0)).toBe("fire");
    expect(fireFront(data, s)).toEqual([{ x: 1, y: 0 }, { x: 0, y: 1 }]);
    s = endTurn(s);
    expect([at(s, 0, 0), at(s, 1, 0), at(s, 0, 1), at(s, 2, 0)]).toEqual(["fire", "fire", "fire", "forest"]);
    s = endTurn(s);
    expect([at(s, 0, 0), at(s, 1, 0), at(s, 2, 0), at(s, 1, 1)]).toEqual(["ash", "fire", "fire", "fire"]);
  });

  it("does nothing on maps without fire", () => {
    const s = ignite(data, makeState(rows, []), [{ x: 0, y: 0 }]).state;
    expect(at(s, 0, 0)).toBe("forest");
  });

  it("a Fire hit sets the target's forest alight", () => {
    const mage = makeUnit("m", "mage", "player", 3, 2, { items: [{ itemId: "fire_tome", uses: 40 }], weaponRanks: { anima: 31 }, stats: { mag: 3 } });
    const e = makeUnit("e", "walker", "enemy", 3, 1, { items: ["sword"], stats: { hp: 40 } });
    const s: GameState = { ...makeState(rows, [mage, e]), fire: { burning: [] } };
    const r = apply(data, s, { type: "attack", unitId: "m", path: [{ x: 3, y: 2 }], weaponSlot: 0, targetId: "e" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(at(r.state, 3, 1)).toBe("fire");
    expect(r.events).toContainEqual({ type: "ignited", at: { x: 3, y: 1 } });
  });

  it("burns a unit standing in it at the start of its phase, never its last HP", () => {
    const p = makeUnit("p", "walker", "player", 0, 0, { items: ["sword"], hp: FIRE_DAMAGE + 2 });
    const e = makeUnit("e", "walker", "enemy", 0, 1, { items: ["sword"], hp: 3 });
    let s = ignite(data, { ...makeState(rows, [p, e]), fire: { burning: [] } }, [{ x: 0, y: 0 }, { x: 0, y: 1 }]).state;
    const r = apply(data, s, { type: "end-phase" });
    if (!r.ok) throw new Error(r.error);
    expect(r.state.units.find((u) => u.id === "e")!.hp).toBe(1);
    expect(r.state.units.find((u) => u.id === "p")!.hp).toBe(FIRE_DAMAGE + 2);
    s = endTurn(s);
    expect(s.units.find((u) => u.id === "p")!.hp).toBe(2);
  });

  it("can't be walked into", () => {
    const p = makeUnit("p", "walker", "player", 3, 1, { items: ["sword"] });
    const s = ignite(data, { ...makeState(rows, [p]), fire: { burning: [] } }, [{ x: 2, y: 1 }]).state;
    expect(apply(data, s, { type: "wait", unitId: "p", path: [{ x: 3, y: 1 }, { x: 2, y: 1 }] }).ok).toBe(false);
  });
});

describe("break", () => {
  const withBridge = (s: GameState): GameState => {
    const terrain = [...s.map.terrain];
    terrain[2] = "old_bridge";
    return { ...s, map: { ...s.map, terrain } };
  };

  it("an axe breaks an old bridge next to the unit, at the cost of a use", () => {
    const p = makeUnit("p", "walker", "player", 2, 1, { items: ["sword", "axe"] });
    const s = withBridge(makeState(["~~.~~", "....."], [p]));
    expect(breakableFrom(data, s, p, p.pos)).toEqual([{ x: 2, y: 0 }]);
    const r = apply(data, s, { type: "break", unitId: "p", path: [p.pos], at: { x: 2, y: 0 } });
    if (!r.ok) throw new Error(r.error);
    expect(at(r.state, 2, 0)).toBe("water");
    expect(r.state.units[0]!.inventory[1]!.uses).toBe(testData.items.axe!.uses - 1);
    expect(r.state.units[0]!.hasActed).toBe(true);
  });

  it("needs an axe, and nobody on the tile", () => {
    const p = makeUnit("p", "walker", "player", 2, 1, { items: ["sword"] });
    const s = withBridge(makeState(["~~.~~", "....."], [p]));
    expect(breakableFrom(data, s, p, p.pos)).toEqual([]);
    const q = makeUnit("q", "walker", "player", 2, 1, { items: ["axe"] });
    const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["axe"] });
    expect(breakableFrom(data, withBridge(makeState(["~~.~~", "....."], [q, e])), q, q.pos)).toEqual([]);
  });
});

describe("day and night", () => {
  const rows = ["..........", ".........."];

  it("turns to night after `every` turns, fogging the map", () => {
    const p = makeUnit("p", "walker", "player", 0, 0, { items: ["sword"] });
    let s: GameState = { ...makeState(rows, [p]), daylight: { every: 2, from: "day", night: false } };
    expect(visibleTiles(data, s)).toBeNull();
    expect(daylightTurn(s)).toEqual({ turn: 3, night: true });
    s = endTurn(endTurn(s));
    expect(s.turn).toBe(3);
    expect(s.daylight!.night).toBe(true);
    expect(visibleTiles(data, s)?.has("9,1")).toBe(false);
    s = endTurn(endTurn(s));
    expect(s.daylight!.night).toBe(false);
  });

  it("makes dark magic stronger at night", () => {
    const m = makeUnit("m", "mage", "player", 0, 0, { items: [{ itemId: "dark_tome", uses: 40 }], weaponRanks: { dark: 31 }, stats: { mag: 5 } });
    const e = makeUnit("e", "walker", "enemy", 1, 0, { items: ["sword"], stats: { res: 0, hp: 40 } });
    const day: GameState = { ...makeState(rows, [m, e]), daylight: { every: 2, from: "day", night: false } };
    const night: GameState = { ...day, daylight: { every: 2, from: "night", night: true } };
    const d = forecast(data, day, m, e).attacker.damage;
    expect(forecast(data, night, m, e).attacker.damage).toBe(d + NIGHT_MIGHT);
    expect(forecast(data, night, m, e).attacker.skills).toContain("Night");
  });
});
