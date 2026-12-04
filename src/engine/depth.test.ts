import { describe, expect, it } from "vitest";
import type { Action, GameEvent } from "./actions";
import { decideAction } from "./ai";
import { aid, canRescue } from "./carry";
import { forecast } from "./combat";
import { getUnit, terrainIdAt } from "./grid";
import { computeMoveRange } from "./movement";
import { canSee, visibleTiles } from "./vision";
import { SIEGE_SLOT } from "./siege";
import { apply } from "./reducer";
import { makeState, makeUnit, testData } from "./testUtils";
import type { GameState, Stats, Talk } from "./types";

const flat = (n: number): Stats => ({ hp: n, str: n, mag: n, skl: n, spd: n, lck: n, def: n, res: n, con: n });
const open6 = ["......", "......", "......", "......"];

function ok(state: GameState, action: Action): { state: GameState; events: readonly GameEvent[] } {
  const r = apply(testData, state, action);
  if (!r.ok) throw new Error(`Expected success, got: ${r.error}`);
  return r;
}
const rejects = (state: GameState, action: Action) => expect(apply(testData, state, action).ok).toBe(false);
const types = (events: readonly GameEvent[]) => events.map((e) => e.type);

describe("zone AI", () => {
  const zone = { x: 0, y: 0, w: 3, h: 4 };
  const guard = makeUnit("g", "walker", "enemy", 0, 0, { items: ["sword"], ai: "zone", aiZone: zone });

  it("waits while nobody is in its zone, even if a target is within its move range", () => {
    const p = makeUnit("p", "walker", "player", 4, 0, { items: ["sword"] });
    const s = { ...makeState(open6, [p, guard]), phase: "enemy" as const };
    expect(decideAction(testData, s, "g")).toEqual({ type: "wait", unitId: "g", path: [{ x: 0, y: 0 }] });
  });

  it("attacks once a hostile enters the zone, and stays triggered", () => {
    const p = makeUnit("p", "walker", "player", 2, 1, { items: ["sword"], stats: { hp: 99 } });
    let s: GameState = makeState(open6, [p, guard]);
    s = ok(s, { type: "end-phase" }).state; // enemy phase begins with the intruder inside
    expect(getUnit(s, "g")!.aiTriggered).toBe(true);
    expect(decideAction(testData, s, "g").type).toBe("attack");
  });
});

describe("healer AI", () => {
  it("heals the most wounded ally in reach instead of idling", () => {
    const cleric = makeUnit("c", "walker", "enemy", 0, 0, { items: ["heal"] });
    const hurt = makeUnit("h", "walker", "enemy", 2, 0, { items: ["axe"], hp: 5 });
    const scratched = makeUnit("s", "walker", "enemy", 0, 2, { items: ["axe"], hp: 18 });
    const p = makeUnit("p", "walker", "player", 5, 3, { items: ["sword"] });
    const s = { ...makeState(open6, [cleric, hurt, scratched, p]), phase: "enemy" as const };
    const action = decideAction(testData, s, "c");
    expect(action).toMatchObject({ type: "staff", targetId: "h" });
    expect(apply(testData, s, action).ok).toBe(true);
  });
});

describe("reinforcements", () => {
  const p = makeUnit("p", "walker", "player", 0, 0);
  const e = makeUnit("e", "walker", "enemy", 5, 3);
  const arrival = makeUnit("r", "walker", "enemy", 5, 0, { items: ["axe"] });

  it("arrive at the start of enemy phase on their turn", () => {
    let s: GameState = { ...makeState(open6, [p, e]), reinforcements: [{ turn: 2, unit: arrival }] };
    s = ok(s, { type: "end-phase" }).state; // T1 enemy: too early
    expect(getUnit(s, "r")).toBeUndefined();
    s = ok(s, { type: "end-phase" }).state; // T2 player
    const r = ok(s, { type: "end-phase" }); // T2 enemy
    expect(getUnit(r.state, "r")).toBeDefined();
    expect(r.state.reinforcements).toEqual([]);
    expect(types(r.events)).toEqual(["phase-started", "unit-spawned"]);
  });

  it("wait while their tile is occupied", () => {
    const blocker = { ...p, pos: { x: 5, y: 0 } };
    const s: GameState = { ...makeState(open6, [blocker, e]), reinforcements: [{ turn: 1, unit: arrival }] };
    const r = ok(s, { type: "end-phase" });
    expect(getUnit(r.state, "r")).toBeUndefined();
    expect(r.state.reinforcements).toHaveLength(1);
  });

  it("still arrive when the map has been cleared before their turn (the enemy phase isn't skipped)", () => {
    let s: GameState = { ...makeState(open6, [p]), reinforcements: [{ turn: 2, unit: arrival }] };
    s = ok(s, { type: "end-phase" }).state; // T1: no enemies and nobody due yet, straight to T2
    expect({ phase: s.phase, turn: s.turn }).toEqual({ phase: "player", turn: 2 });
    const r = ok(s, { type: "end-phase" }); // T2 enemy phase: they come
    expect({ phase: r.state.phase, turn: r.state.turn }).toEqual({ phase: "enemy", turn: 2 });
    expect(getUnit(r.state, "r")).toBeDefined();
  });

});

describe("villages", () => {
  const u = makeUnit("u", "walker", "player", 0, 0);
  const lines = [{ speaker: "Elder", side: "right" as const, text: "Take this." }];
  const s: GameState = { ...makeState(open6, [u]), villages: [{ at: { x: 1, y: 0 }, item: "vulnerary", lines, visited: false }] };
  const visit: Action = { type: "visit", unitId: "u", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }] };

  it("gives the item and dialogue once", () => {
    const r = ok(s, visit);
    expect(types(r.events)).toEqual(["unit-moved", "dialogue", "item-gained"]);
    expect(getUnit(r.state, "u")!.inventory.map((i) => i.itemId)).toEqual(["vulnerary"]);
    expect(r.state.villages[0]!.visited).toBe(true);
    const again = ok(r.state, { type: "end-phase" }).state;
    rejects(ok(again, { type: "end-phase" }).state, { type: "visit", unitId: "u", path: [{ x: 1, y: 0 }] });
  });

  it("sends the item to the convoy when the inventory is full", () => {
    const full = { ...u, inventory: Array.from({ length: 5 }, () => ({ itemId: "sword", uses: 1 })) };
    const r = ok({ ...s, units: [full] }, visit);
    expect(r.state.convoy.map((i) => i.itemId)).toEqual(["vulnerary"]);
    expect(r.events.find((e) => e.type === "item-gained")).toMatchObject({ toConvoy: true });
  });

  it("adds a village's gold to the army's purse", () => {
    const rich: GameState = { ...s, gold: 250, villages: [{ ...s.villages[0]!, item: null, gold: 1000 }] };
    const r = ok(rich, visit);
    expect(r.state.gold).toBe(1250);
    expect(r.events.find((e) => e.type === "gold-gained")).toEqual({ type: "gold-gained", unitId: "u", amount: 1000, total: 1250 });
    // From an empty purse too.
    const { gold: _, ...poor } = rich;
    expect(ok(poor, visit).state.gold).toBe(1000);
  });
});

describe("shops on the map", () => {
  const data = { ...testData, items: { ...testData.items, vulnerary: { ...testData.items.vulnerary!, price: 300 } } };
  const u = makeUnit("u", "walker", "player", 0, 0);
  const s: GameState = { ...makeState(open6, [u]), gold: 700, shops: [{ at: { x: 1, y: 0 }, items: ["vulnerary", "sword"] }] };
  const buy = (unitId = "u", path = [{ x: 0, y: 0 }, { x: 1, y: 0 }]): Action => ({ type: "buy", unitId, path, itemId: "vulnerary" });
  const run = (state: GameState, action: Action) => apply(data, state, action);

  it("sells an item for gold, and the unit may buy again and act but not move", () => {
    const r = run(s, buy());
    if (!r.ok) throw new Error(r.error);
    expect(r.state.gold).toBe(400);
    expect(r.events.at(-1)).toEqual({ type: "item-bought", unitId: "u", itemId: "vulnerary", price: 300, total: 400, toConvoy: false });
    const after = getUnit(r.state, "u")!;
    expect(after).toMatchObject({ pos: { x: 1, y: 0 }, hasMoved: true, hasActed: false });
    expect(after.inventory).toEqual([{ itemId: "vulnerary", uses: 3 }]);
    const again = run(r.state, buy("u", [{ x: 1, y: 0 }]));
    expect(again.ok && again.state.gold).toBe(100);
    // Out of gold now.
    if (!again.ok) throw new Error(again.error);
    expect(run(again.state, buy("u", [{ x: 1, y: 0 }])).ok).toBe(false);
  });

  it("refuses away from a shop, items it does not sell or without a price, and enemies", () => {
    expect(run(s, buy("u", [{ x: 0, y: 0 }])).ok).toBe(false);
    expect(run(s, { type: "buy", unitId: "u", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }], itemId: "axe" }).ok).toBe(false);
    expect(run(s, { type: "buy", unitId: "u", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }], itemId: "sword" }).ok).toBe(false);
    const foe = makeUnit("e", "walker", "enemy", 0, 1);
    expect(run({ ...s, units: [u, foe], phase: "enemy" }, buy("e", [{ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 }])).ok).toBe(false);
  });

  it("sends the item to the convoy when the unit's hands are full", () => {
    const full = { ...u, inventory: Array.from({ length: 5 }, () => ({ itemId: "sword", uses: 1 })) };
    const r = run({ ...s, units: [full] }, buy());
    expect(r.ok && r.state.convoy).toEqual([{ itemId: "vulnerary", uses: 3 }]);
  });
});

describe("doors and chests", () => {
  const rows = ["..D...", "C.....", "......", "......"];

  it("opens an adjacent door with a door key, which is used up", () => {
    const u = makeUnit("u", "walker", "player", 1, 0, { items: ["door_key"] });
    const r = ok(makeState(rows, [u]), { type: "open", unitId: "u", path: [{ x: 1, y: 0 }], keySlot: 0, at: { x: 2, y: 0 } });
    expect(terrainIdAt(r.state.map, { x: 2, y: 0 })).toBe("plains");
    expect(getUnit(r.state, "u")!.inventory).toEqual([]);
    expect(types(r.events)).toContain("terrain-changed");
  });

  it("opens a chest it stands on and takes the contents", () => {
    const u = makeUnit("u", "walker", "player", 0, 0, { items: ["chest_key"] });
    const s: GameState = { ...makeState(rows, [u]), chests: [{ at: { x: 0, y: 1 }, item: "silver" }] };
    const r = ok(s, { type: "open", unitId: "u", path: [{ x: 0, y: 0 }, { x: 0, y: 1 }], keySlot: 0, at: { x: 0, y: 1 } });
    expect(getUnit(r.state, "u")!.inventory.map((i) => i.itemId)).toEqual(["silver"]);
    expect(r.state.chests).toEqual([]);
  });

  it("needs the right key", () => {
    const u = makeUnit("u", "walker", "player", 1, 0, { items: ["chest_key"] });
    rejects(makeState(rows, [u]), { type: "open", unitId: "u", path: [{ x: 1, y: 0 }], keySlot: 0, at: { x: 2, y: 0 } });
  });
});

describe("talk", () => {
  const lord = makeUnit("lord", "walker", "player", 0, 0, { isLord: true });
  const merc = makeUnit("enemy_merc", "walker", "enemy", 2, 0, { items: ["sword"], ai: "zone", aiZone: { x: 0, y: 0, w: 1, h: 1 } });
  const lines = [{ speaker: "Merc", side: "right" as const, text: "Fine, I'm with you." }];
  const talk: Talk = { fromId: "lord", toId: "enemy_merc", lines, recruitAs: { id: "merc", growths: flat(50), weaponRanks: { sword: 31 } } };
  const s: GameState = { ...makeState(open6, [lord, merc]), talks: [talk] };

  it("recruits the target under its character id", () => {
    const r = ok(s, { type: "talk", unitId: "lord", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }], targetId: "enemy_merc" });
    expect(types(r.events)).toEqual(["unit-moved", "dialogue", "recruited"]);
    const recruit = getUnit(r.state, "merc")!;
    expect(recruit).toMatchObject({ faction: "player", hasActed: true, growths: flat(50) });
    expect(recruit.ai).toBeUndefined();
    expect(getUnit(r.state, "enemy_merc")).toBeUndefined();
    expect(r.state.talks).toEqual([]);
  });

  it("needs the right speaker and adjacency", () => {
    rejects(s, { type: "talk", unitId: "lord", path: [{ x: 0, y: 0 }], targetId: "enemy_merc" });
    const other = makeUnit("other", "walker", "player", 1, 1);
    rejects({ ...s, units: [lord, merc, other] }, { type: "talk", unitId: "other", path: [{ x: 1, y: 1 }, { x: 1, y: 0 }], targetId: "enemy_merc" });
  });
});

describe("rescue and drop", () => {
  const big = makeUnit("big", "walker", "player", 0, 0, { stats: { con: 10 } }); // aid 9
  const small = makeUnit("small", "walker", "player", 1, 0, { stats: { con: 6 } });
  const heavy = makeUnit("heavy", "walker", "player", 0, 1, { stats: { con: 12 } });

  it("follows the aid rules", () => {
    expect(aid(testData, big)).toBe(9);
    expect(aid(testData, makeUnit("r", "rider", "player", 0, 0, { stats: { con: 10 } }))).toBe(15);
    expect(canRescue(testData, big, small)).toBe(true);
    expect(canRescue(testData, big, heavy)).toBe(false);
  });

  it("carries the ally off the map, halves Skl and Spd, and drops it again", () => {
    const enemy = makeUnit("e", "walker", "enemy", 3, 3, { items: ["axe"] });
    let s = makeState(open6, [{ ...big, inventory: [{ itemId: "sword", uses: 40 }], stats: { ...big.stats, skl: 10, spd: 10 } }, small, enemy]);
    s = ok(s, { type: "rescue", unitId: "big", path: [{ x: 0, y: 0 }], targetId: "small" }).state;
    expect(getUnit(s, "small")).toBeUndefined();
    const carrier = getUnit(s, "big")!;
    expect(carrier.carrying?.id).toBe("small");
    const f = forecast(testData, s, { ...carrier, pos: { x: 3, y: 2 } }, enemy);
    const fFree = forecast(testData, s, { ...carrier, carrying: undefined as never, pos: { x: 3, y: 2 } }, enemy);
    expect(f.attacker.crit).toBe(2); // Skl 10 → 5 while carrying: crit ⌊5/2⌋
    expect(fFree.attacker.crit).toBe(5);

    s = ok(ok(ok(s, { type: "end-phase" }).state, { type: "end-phase" }).state, { type: "drop", unitId: "big", path: [{ x: 0, y: 0 }], at: { x: 0, y: 1 } }).state;
    expect(getUnit(s, "small")).toMatchObject({ pos: { x: 0, y: 1 }, hasActed: true });
    expect(getUnit(s, "big")!.carrying).toBeUndefined();
  });

  it("puts the carried unit down when the carrier falls", () => {
    const carrier = { ...big, hp: 1, carrying: small, inventory: [{ itemId: "sword", uses: 40 }] };
    const killer = makeUnit("k", "walker", "enemy", 1, 0, { items: ["axe"], stats: { skl: 30 } });
    const s = { ...makeState(open6, [carrier, killer]), phase: "enemy" as const };
    const r = ok(s, { type: "attack", unitId: "k", path: [{ x: 1, y: 0 }], weaponSlot: 0, targetId: "big" });
    expect(getUnit(r.state, "big")).toBeUndefined();
    expect(getUnit(r.state, "small")).toMatchObject({ pos: { x: 0, y: 0 } });
  });
});

describe("promotion", () => {
  const u = makeUnit("u", "walker", "player", 0, 0, { level: 10, exp: 50, items: ["seal"], hp: 15, growths: flat(50) });

  it("promotes with a Mentor Crest at level 10", () => {
    const r = ok(makeState(open6, [u]), { type: "use-item", unitId: "u", path: [{ x: 0, y: 0 }], slot: 0 });
    const p = getUnit(r.state, "u")!;
    expect(p).toMatchObject({ classId: "hero", level: 1, exp: 0, hp: 19, inventory: [], hasActed: true });
    expect(p.stats).toMatchObject({ hp: 24, str: 7, con: 11 });
    expect(p.weaponRanks.anima).toBe(1); // new weapon type starts at E
    expect(types(r.events)).toEqual(["promoted"]);
  });

  it("is refused below level 10 or for classes without a promotion", () => {
    rejects(makeState(open6, [{ ...u, level: 9 }]), { type: "use-item", unitId: "u", path: [{ x: 0, y: 0 }], slot: 0 });
    rejects(makeState(open6, [{ ...u, classId: "rider" }]), { type: "use-item", unitId: "u", path: [{ x: 0, y: 0 }], slot: 0 });
  });
});

describe("defeat objective", () => {
  const map = ["....", "...."];
  const lord = makeUnit("lord", "walker", "player", 0, 0, { isLord: true, items: ["sword"], stats: { skl: 20 } });
  const boss = makeUnit("boss", "walker", "enemy", 1, 0, { items: ["axe"], hp: 1 });
  const grunt = makeUnit("grunt", "walker", "enemy", 0, 1, { items: ["axe"], hp: 1 });
  const s: GameState = { ...makeState(map, [lord, boss, grunt]), objective: { type: "defeat", targetId: "boss" } };

  it("is won when the target falls, even with other enemies left", () => {
    const r = ok(s, { type: "attack", unitId: "lord", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "boss" });
    expect(r.state.outcome).toBe("victory");
    expect(getUnit(r.state, "grunt")).toBeDefined();
  });

  it("is not won by defeating someone else", () => {
    const r = ok(s, { type: "attack", unitId: "lord", path: [{ x: 0, y: 0 }], weaponSlot: 0, targetId: "grunt" });
    expect(r.state.outcome).toBe("ongoing");
  });
});

describe("lock picking", () => {
  const rows = ["..D...", "C....."];
  it("lets a thief open doors and chests without a key", () => {
    const thief = makeUnit("t", "thief", "player", 1, 0);
    const s: GameState = { ...makeState(rows, [thief]), chests: [{ at: { x: 0, y: 1 }, item: "vulnerary" }] };
    const door = ok(s, { type: "open", unitId: "t", path: [{ x: 1, y: 0 }], keySlot: null, at: { x: 2, y: 0 } });
    expect(terrainIdAt(door.state.map, { x: 2, y: 0 })).toBe("plains");
    const next = ok(ok(door.state, { type: "end-phase" }).state, { type: "end-phase" }).state;
    const chest = ok(next, { type: "open", unitId: "t", path: [{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }], keySlot: null, at: { x: 0, y: 1 } });
    expect(getUnit(chest.state, "t")!.inventory.map((i) => i.itemId)).toEqual(["vulnerary"]);
  });

  it("still requires a key from everyone else", () => {
    const u = makeUnit("u", "walker", "player", 1, 0);
    rejects(makeState(rows, [u]), { type: "open", unitId: "u", path: [{ x: 1, y: 0 }], keySlot: null, at: { x: 2, y: 0 } });
  });
});

describe("defend objective", () => {
  const rows = ["......", "......", "......"];
  const at = { x: 5, y: 1 };
  const lord = makeUnit("lord", "walker", "player", 0, 1, { isLord: true });
  const raider = makeUnit("raider", "walker", "enemy", 3, 1, { items: ["axe"] });
  const s: GameState = { ...makeState(rows, [lord, raider]), objective: { type: "defend", at, turns: 2 }, phase: "enemy" };

  it("makes enemies go for the tile and loses when one stands on it", () => {
    const action = decideAction(testData, s, "raider");
    expect(action).toMatchObject({ type: "wait" });
    if (action.type !== "wait") return;
    expect(action.path.at(-1)).toEqual(at);
    const r = ok(s, action);
    expect(r.state.outcome).toBe("defeat");
    expect(types(r.events)).toContain("battle-ended");
  });

  it("is won once the last turn is over", () => {
    let st: GameState = { ...s, phase: "player", units: [lord, { ...raider, pos: { x: 0, y: 2 }, ai: "stationary" as const }] };
    for (let i = 0; i < 3; i++) st = ok(st, { type: "end-phase" }).state;
    const r = ok(st, { type: "end-phase" });
    expect(r.state.outcome).toBe("victory");
  });

  it("holds while a player unit blocks the tile", () => {
    const blocked: GameState = { ...s, units: [lord, { ...makeUnit("guard", "walker", "player", 5, 1, { stats: { hp: 99 } }) }, raider] };
    const action = decideAction(testData, blocked, "raider");
    expect(action.type).toBe("attack");
    expect(ok(blocked, action).state.outcome).toBe("ongoing");
  });
});

describe("pirates and razing", () => {
  it("lets pirates cross water that stops walkers", () => {
    const rows = [".~..", "####"];
    const pirate = makeUnit("p", "raider", "enemy", 0, 0);
    const walker = makeUnit("w", "walker", "enemy", 0, 0);
    const range = computeMoveRange(testData, makeState(rows, [pirate]), pirate);
    expect(range.nodes.get("1,0")?.cost).toBe(2);
    expect(range.nodes.has("2,0")).toBe(true);
    expect(computeMoveRange(testData, makeState(rows, [walker]), walker).nodes.has("2,0")).toBe(false);
  });

  const rows = ["....v", "....."];
  const village = { at: { x: 4, y: 0 }, item: "vulnerary", lines: [], visited: false };

  it("makes raiders go for villages and burn them", () => {
    const raider = makeUnit("r", "raider", "enemy", 1, 0, { items: ["axe"] });
    const p = makeUnit("p", "walker", "player", 0, 1, { items: ["sword"] });
    const s: GameState = { ...makeState(rows, [p, raider]), villages: [village], phase: "enemy" };
    const action = decideAction(testData, s, "r");
    expect(action).toMatchObject({ type: "visit" });
    const r = ok(s, action);
    expect(types(r.events)).toContain("village-razed");
    expect(terrainIdAt(r.state.map, village.at)).toBe("ruins");
    expect(r.state.villages[0]!.visited).toBe(true);
  });

  it("does not let other enemies or razed villages be visited", () => {
    const soldier = makeUnit("s", "walker", "enemy", 4, 1, { items: ["lance"] });
    const s: GameState = { ...makeState(rows, [soldier]), villages: [village], phase: "enemy" };
    rejects(s, { type: "visit", unitId: "s", path: [{ x: 4, y: 1 }, { x: 4, y: 0 }] });
    const razed: GameState = { ...makeState(rows, [makeUnit("p", "walker", "player", 4, 1)]), villages: [{ ...village, visited: true }] };
    rejects(razed, { type: "visit", unitId: "p", path: [{ x: 4, y: 1 }, { x: 4, y: 0 }] });
  });
});

describe("fog of war", () => {
  const rows = ["..........", ".........."];
  it("sees everything without fog", () => {
    expect(visibleTiles(testData, makeState(rows, [makeUnit("p", "walker", "player", 0, 0)]))).toBeNull();
  });

  it("sees a diamond of the vision range around player and allied units only", () => {
    const s: GameState = {
      ...makeState(rows, [makeUnit("p", "walker", "player", 0, 0), makeUnit("a", "walker", "ally", 9, 1), makeUnit("e", "walker", "enemy", 5, 0)]),
      fog: true,
    };
    const seen = visibleTiles(testData, s)!;
    expect(canSee(seen, { x: 3, y: 0 })).toBe(true);
    expect(canSee(seen, { x: 3, y: 1 })).toBe(false); // distance 4
    expect(canSee(seen, { x: 6, y: 1 })).toBe(true); // the ally's view
    expect(canSee(seen, { x: 5, y: 0 })).toBe(false); // enemies don't light anything up
  });

  it("gives some classes longer sight", () => {
    const data = { ...testData, classes: { ...testData.classes, thief: { ...testData.classes.thief!, vision: 6 } } };
    const s: GameState = { ...makeState(rows, [makeUnit("t", "thief", "player", 0, 0)]), fog: true };
    expect(canSee(visibleTiles(data, s), { x: 6, y: 0 })).toBe(true);
  });
});

describe("sleep staff", () => {
  const data = testData;
  const rows = ["......", "......"];
  const caster = makeUnit("c", "walker", "player", 0, 0, { items: ["sleep"], stats: { mag: 20, skl: 20 }, growths: { hp: 0, str: 0, mag: 0, skl: 0, spd: 0, lck: 0, def: 0, res: 0, con: 0 } });
  const foe = makeUnit("e", "walker", "enemy", 3, 0, { items: ["axe"] });

  it("puts an enemy to sleep: it skips its phases and cannot counter", () => {
    let s = makeState(rows, [caster, foe]);
    const r = apply(data, s, { type: "staff", unitId: "c", path: [{ x: 0, y: 0 }], slot: 0, targetId: "e" });
    if (!r.ok) throw new Error(r.error);
    expect(r.events.find((e) => e.type === "status")).toMatchObject({ hit: true });
    s = r.state;
    expect(getUnit(s, "e")!.sleep).toBe(2);

    // While asleep it cannot counter-attack...
    const hitter = makeUnit("h", "walker", "player", 2, 0, { items: ["sword"] });
    const withHitter = { ...s, units: [...s.units, hitter] };
    expect(forecast(data, withHitter, hitter, getUnit(withHitter, "e")!).defender.canStrike).toBe(false);
    // ...and its next enemy phase is spent asleep.
    s = ok(s, { type: "end-phase" }).state;
    expect(getUnit(s, "e")).toMatchObject({ hasActed: true, sleep: 1 });
  });

  it("wakes up after the given number of its phases", () => {
    let s: GameState = { ...makeState(rows, [caster, { ...foe, sleep: 1 }]) };
    s = ok(s, { type: "end-phase" }).state; // enemy phase: asleep this once
    expect(getUnit(s, "e")!.sleep).toBeUndefined();
    s = ok(ok(s, { type: "end-phase" }).state, { type: "end-phase" }).state; // next enemy phase
    expect(getUnit(s, "e")!.hasActed).toBe(false);
  });

  it("can only target awake enemies", () => {
    const s = makeState(rows, [caster, { ...foe, sleep: 1 }]);
    expect(apply(data, s, { type: "staff", unitId: "c", path: [{ x: 0, y: 0 }], slot: 0, targetId: "e" }).ok).toBe(false);
  });

  it("is used by enemy casters on the most dangerous target in reach", () => {
    const enemyCaster = { ...caster, id: "ec", faction: "enemy" as const };
    const weak = makeUnit("w", "walker", "player", 3, 0, { stats: { str: 1 } });
    const strong = makeUnit("st", "walker", "player", 3, 1, { stats: { str: 15 } });
    const s: GameState = { ...makeState(rows, [weak, strong, enemyCaster]), phase: "enemy" };
    expect(decideAction(data, s, "ec")).toMatchObject({ type: "staff", targetId: "st" });
  });
});

describe("arrive objective", () => {
  it("is won as soon as a lord reaches the tile", () => {
    const lord = makeUnit("lord", "walker", "player", 0, 0, { isLord: true });
    const other = makeUnit("o", "walker", "player", 0, 1);
    const s: GameState = { ...makeState(["....", "...."], [lord, other, makeUnit("e", "walker", "enemy", 3, 1)]), objective: { type: "arrive", at: { x: 2, y: 0 } } };
    expect(ok(s, { type: "wait", unitId: "o", path: [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }] }).state.outcome).toBe("ongoing");
    const r = ok(s, { type: "wait", unitId: "lord", path: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] });
    expect(r.state.outcome).toBe("victory");
    expect(types(r.events)).toContain("battle-ended");
  });
});

describe("ballistae", () => {
  const rows = ["B.......", "........"];
  const archer = makeUnit("a", "walker", "player", 0, 0, { items: ["bow"], stats: { skl: 20 } });
  const foe = makeUnit("e", "walker", "enemy", 6, 0, { items: ["sword"], stats: { hp: 99 } });

  it("lets a bow user fire the ballista at long range without a counter", () => {
    const s = makeState(rows, [archer, foe]);
    const r = ok(s, { type: "attack", unitId: "a", path: [{ x: 0, y: 0 }], weaponSlot: SIEGE_SLOT, targetId: "e" });
    const combat = r.events.find((e) => e.type === "combat");
    expect(combat && "strikes" in combat ? combat.strikes.map((x) => x.strikerId) : []).toEqual(["a"]);
    expect(getUnit(r.state, "e")!.hp).toBe(99 - 13); // Str 5 + bolt 8
    // The ballista stays on the ship: the archer's inventory is unchanged.
    expect(getUnit(r.state, "a")!.inventory.map((i) => i.itemId)).toEqual(["bow"]);
  });

  it("can't be fired by classes without bows, or from elsewhere", () => {
    const rider = makeUnit("r", "rider", "player", 0, 0, { items: ["lance"] });
    rejects(makeState(rows, [rider, foe]), { type: "attack", unitId: "r", path: [{ x: 0, y: 0 }], weaponSlot: SIEGE_SLOT, targetId: "e" });
    const offTile = makeState(rows, [{ ...archer, pos: { x: 1, y: 0 } }, foe]);
    rejects(offTile, { type: "attack", unitId: "a", path: [{ x: 1, y: 0 }], weaponSlot: SIEGE_SLOT, targetId: "e" });
  });

  it("is used by enemy archers", () => {
    const enemyArcher = { ...archer, id: "ea", faction: "enemy" as const, ai: "stationary" as const };
    const target = makeUnit("p", "walker", "player", 6, 0, { items: ["sword"] });
    const s: GameState = { ...makeState(rows, [target, enemyArcher]), phase: "enemy" };
    expect(decideAction(testData, s, "ea")).toMatchObject({ type: "attack", weaponSlot: SIEGE_SLOT, targetId: "p" });
  });
});

describe("tonics", () => {
  it("raise a stat permanently, within the cap", () => {
    const u = makeUnit("u", "walker", "player", 0, 0, { items: ["tonic", "tonic"] });
    const r = ok(makeState(["..."], [u]), { type: "use-item", unitId: "u", path: [{ x: 0, y: 0 }], slot: 0 });
    expect(getUnit(r.state, "u")!.stats.str).toBe(7);
    expect(types(r.events)).toEqual(["stat-boosted"]);
    const capped = { ...u, stats: { ...u.stats, str: 20 } };
    rejects(makeState(["..."], [capped]), { type: "use-item", unitId: "u", path: [{ x: 0, y: 0 }], slot: 0 });
  });
});

describe("brave weapons", () => {
  const data = testData;
  const rows = ["....", "...."];

  it("strike twice in a row when the wielder attacks", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["brave_sword"], stats: { skl: 30 } });
    const d = makeUnit("d", "walker", "enemy", 1, 0, { items: ["axe"], stats: { hp: 60 } });
    const s = makeState(rows, [a, d]);
    expect(forecast(data, s, a, d).attacker.strikes).toBe(2);
    const r = ok(s, { type: "attack", unitId: "a", path: [{ x: 0, y: 0 }], targetId: "d", weaponSlot: 0 });
    const combat = r.events.find((e): e is Extract<GameEvent, { type: "combat" }> => e.type === "combat")!;
    expect(combat.strikes.map((e) => e.strikerId)).toEqual(["a", "a", "d"]);
  });

  it("strike four times when the wielder also doubles", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["brave_sword"], stats: { spd: 15 } });
    const d = makeUnit("d", "walker", "enemy", 1, 0, { items: ["axe"], stats: { hp: 60 } });
    expect(forecast(data, makeState(rows, [a, d]), a, d).attacker.strikes).toBe(4);
  });

  it("strike only once when countering", () => {
    const a = makeUnit("a", "walker", "player", 0, 0, { items: ["axe"] });
    const d = makeUnit("d", "walker", "enemy", 1, 0, { items: ["brave_sword"] });
    expect(forecast(data, makeState(rows, [a, d]), a, d).defender.strikes).toBe(1);
  });
});

describe("healing terrain", () => {
  it("restores units of the faction whose phase begins", () => {
    const p = makeUnit("p", "walker", "player", 0, 0, { hp: 5 });
    const e = makeUnit("e", "walker", "enemy", 3, 0, { hp: 5 });
    let s = makeState(["o..o"], [p, e]);
    let r = ok(s, { type: "end-phase" });
    expect(getUnit(r.state, "e")!.hp).toBe(9); // ceil(20 × 20%) = 4
    expect(getUnit(r.state, "p")!.hp).toBe(5);
    expect(r.events).toContainEqual(expect.objectContaining({ type: "healed", unitId: "e", amount: 4 }));
    s = r.state;
    r = ok(s, { type: "end-phase" });
    expect(getUnit(r.state, "p")!.hp).toBe(9);
  });

  it("never heals above max HP", () => {
    const e = makeUnit("e", "walker", "enemy", 0, 0, { hp: 19 });
    const r = ok(makeState(["o."], [makeUnit("p", "walker", "player", 1, 0), e]), { type: "end-phase" });
    expect(getUnit(r.state, "e")!.hp).toBe(20);
  });
});

describe("class terrain costs", () => {
  it("let nomads cross sand at plains cost while other horses wade", () => {
    const rows = ["dddd"];
    const nomad = makeUnit("n", "nomad", "player", 0, 0);
    const rider = makeUnit("r", "rider", "player", 0, 0);
    const reach = (u: typeof nomad) => computeMoveRange(testData, makeState(rows, [u]), u).stoppable.size;
    expect(reach(nomad)).toBe(4);
    expect(reach(rider)).toBe(2);
  });
});
