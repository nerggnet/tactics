// tools/maps/plan.mjs turns map plans (text) into Tiled maps and back. Every map in maps/ must
// survive the round trip, so any of them can be edited as a plan.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Plan = { rows: string[]; objects: Array<{ name: string; type: string; x: number; y: number; w: number; h: number }> };
type Tiled = { width: number; height: number; layers: Array<{ type: string; data?: number[]; objects?: Array<{ name: string; type?: string; x: number; y: number; width?: number; height?: number }> }> };
const tool = (await import(new URL("../../tools/maps/plan.mjs", import.meta.url).href)) as {
  planOf: (map: Tiled) => Plan;
  buildMap: (plan: Plan) => Tiled;
  parsePlan: (text: string) => Plan;
  planText: (plan: Plan) => string;
};

const maps = readdirSync("maps").filter((f) => f.endsWith(".json") && f !== "terrain-tileset.json");

describe("map plans", () => {
  it.each(maps)("%s survives a round trip through a plan", (file) => {
    const map = JSON.parse(readFileSync(`maps/${file}`, "utf8")) as Tiled;
    const again = tool.buildMap(tool.parsePlan(tool.planText(tool.planOf(map))));
    expect([again.width, again.height]).toEqual([map.width, map.height]);
    const tiles = (m: Tiled) => m.layers.find((l) => l.type === "tilelayer")!.data!;
    expect(tiles(again)).toEqual(tiles(map));
    const objects = (m: Tiled) =>
      m.layers.flatMap((l) => l.objects ?? []).map((o) => [o.name, o.type ?? "", Math.floor(o.x / 16), Math.floor(o.y / 16), Math.round((o.width ?? 16) / 16), Math.round((o.height ?? 16) / 16)]);
    expect(objects(again)).toEqual(objects(map));
  });

  it("report mistakes in a plan", () => {
    expect(() => tool.buildMap(tool.parsePlan("...\n..\n---\n"))).toThrow("Row 1 is 2 wide, not 3");
    expect(() => tool.buildMap(tool.parsePlan("..?\n---\n"))).toThrow("Unknown terrain '?'");
    expect(() => tool.buildMap(tool.parsePlan("...\n---\nhome deploy 5 0\n"))).toThrow("off the map");
  });
});
