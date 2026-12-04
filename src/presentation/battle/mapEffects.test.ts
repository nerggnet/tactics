import { describe, expect, it } from "vitest";
import { makeState, makeUnit } from "../../engine/testUtils";
import type { GameState, MapState } from "../../engine/types";
import { MapEffects, tideWaves } from "./mapEffects";

const map = (rows: string[], legend: Record<string, string>): MapState => ({
  width: rows[0]!.length,
  height: rows.length,
  terrain: rows.join("").split("").map((c) => legend[c]!),
});

describe("tideWaves", () => {
  const legend = { s: "sea", ".": "sand", "#": "wall" };
  it("reaches the tidal tiles nearest the open sea first", () => {
    const m = map(["s...", "s...", "s..#"], legend);
    const tiles = [{ x: 3, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 1 }, { x: 1, y: 2 }];
    expect(tideWaves(m, tiles)).toEqual([[{ x: 1, y: 0 }, { x: 1, y: 2 }], [{ x: 2, y: 1 }], [{ x: 3, y: 0 }]]);
  });

  it("floods everything at once without open water, and keeps unreachable tiles", () => {
    const m = map(["....", "...."], legend);
    expect(tideWaves(m, [{ x: 0, y: 0 }, { x: 3, y: 1 }])).toEqual([[{ x: 0, y: 0 }, { x: 3, y: 1 }]]);
  });
});

describe("MapEffects", () => {
  const base: GameState = makeState(["......", "......", "......"], [makeUnit("u", "walker", "player", 0, 0)]);

  it("snows only with weather, more in heavy snow", () => {
    const fx = new MapEffects();
    fx.reset(base, null);
    expect(fx.debugInfo()).toMatchObject({ weather: null, flakes: 0 });
    fx.reset(base, "snow");
    const heavy = fx.debugInfo().flakes;
    fx.reset(base, "flurries");
    expect(heavy).toBeGreaterThan(fx.debugInfo().flakes);
    expect(fx.debugInfo().flakes).toBeGreaterThan(0);
  });

  it("blows sand while the storm blows, and lets it run out after", () => {
    const fx = new MapEffects();
    fx.reset(base, null);
    fx.sync({ ...base, storm: { every: 2, blowing: true } });
    fx.update(16);
    expect(fx.debugInfo().sand).toBeGreaterThan(0);
    fx.sync({ ...base, storm: { every: 2, blowing: false } });
    for (let i = 0; i < 60; i++) fx.update(50);
    expect(fx.debugInfo().sand).toBe(0);
  });

  it("smokes over burned villages", () => {
    const fx = new MapEffects();
    const burned = { at: { x: 1, y: 1 }, item: null, lines: [], visited: true, razed: true };
    fx.reset({ ...base, villages: [burned, { ...burned, at: { x: 2, y: 2 }, razed: false, visited: false }] }, null);
    expect(fx.debugInfo().smoke).toBe(1);
    fx.update(1000);
  });
});
