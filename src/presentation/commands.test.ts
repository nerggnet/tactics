import { describe, expect, it } from "vitest";
import { chapterBattle } from "../content/battle";
import { content } from "../content";
import type { GameState } from "../engine/types";
import { completeLine, completions, runCommand, type BattleHandle, type ConsoleHost } from "./commands";

function setup(chapter = "ch1") {
  let state: GameState = chapterBattle(content, chapter, 1);
  const calls: string[] = [];
  const battle = (): BattleHandle => ({
    state,
    cursorUnitId: "aren",
    cursor: state.units.find((u) => u.id === "aren")!.pos,
    busy: null,
    update: (s) => {
      state = s;
    },
  });
  const host: ConsoleHost = {
    content,
    battle,
    restart: () => (calls.push("restart"), true),
    jumpTo: (id) => void calls.push(`jump ${id}`),
    crash: () => void calls.push("crash"),
    epilogue: (f) => void calls.push(`epilogue ${f.join(",")}`),
    setSpeed: (s) => void calls.push(`speed ${s}`),
  };
  const run = (line: string) => runCommand(host, line);
  return { run, host, calls, get state() { return state; } };
}

describe("console commands", () => {
  it("lists commands and explains one", () => {
    const { run } = setup();
    expect(run("help").join("\n")).toContain("heal");
    expect(run("help kill")[0]).toBe("kill <unit|enemies|boss>");
    expect(run("nonsense")[0]).toContain("Unknown command");
  });

  it("shows stats for the unit under the cursor or a named one", () => {
    const { run } = setup();
    expect(run("stats")[0]).toContain("Aren");
    expect(run("stats bry")[0]).toContain("Bryn"); // prefixes work
    expect(run("units enemies").every((l) => l.startsWith("enemy"))).toBe(true);
  });

  it("heals, sets stats and levels up", () => {
    const t = setup();
    t.run("set aren hp 3");
    expect(t.state.units.find((u) => u.id === "aren")!.hp).toBe(3);
    t.run("heal all");
    expect(t.state.units.filter((u) => u.faction === "player").every((u) => u.hp === u.stats.hp)).toBe(true);
    const before = t.state.units.find((u) => u.id === "aren")!.level;
    t.run("level aren 3");
    expect(t.state.units.find((u) => u.id === "aren")!.level).toBe(before + 3);
    t.run("set str 30");
    expect(t.state.units.find((u) => u.id === "aren")!.stats.str).toBe(30);
    t.run("set aren sleep 2");
    expect(t.state.units.find((u) => u.id === "aren")!.sleep).toBe(2);
    t.run("set aren sleep 0");
    expect(t.state.units.find((u) => u.id === "aren")).not.toHaveProperty("sleep");
  });

  it("lists items by kind or text, with the ids 'give' takes", () => {
    const t = setup();
    const all = t.run("items");
    expect(all).toContain("sword:");
    expect(all.some((l) => l.includes("silver_sword") && l.includes("Silver Sword"))).toBe(true);
    const swords = t.run("items swords");
    expect(swords[0]).toBe("sword:");
    expect(swords.filter((l) => l.endsWith(":"))).toEqual(["sword:"]);
    expect(t.run("items staves")[0]).toBe("staff:");
    const weapons = t.run("items weapons").filter((l) => l.endsWith(":"));
    expect(weapons).toContain("lance:");
    expect(weapons).not.toContain("staff:");
    expect(weapons).not.toContain("consumable:");
    expect(t.run("items silver").filter((l) => l.startsWith("  ")).every((l) => l.includes("silver"))).toBe(true);
    expect(t.run("items nothing like this")[0]).toContain("No items match");
  });

  it("gives items by id or name, to the convoy when the unit is full", () => {
    const t = setup();
    expect(t.run("give aren silver sword")[0]).toBe("Aren received Silver Sword");
    for (let i = 0; i < 5; i++) t.run("give aren vulnerary");
    expect(t.state.units.find((u) => u.id === "aren")!.inventory).toHaveLength(5);
    expect(t.state.convoy.some((s) => s.itemId === "vulnerary")).toBe(true);
    expect(t.run("give aren excalibur")[0]).toContain("No item");
  });

  it("wins by killing all enemies on a rout map, or with 'win'", () => {
    const t = setup("ch1");
    t.run("kill enemies");
    expect(t.state.outcome).toBe("victory");
    expect(t.run("heal")[0]).toBe("The battle is already over");
    const u = setup("ch2");
    u.run("win");
    expect(u.state.outcome).toBe("victory");
  });

  it("moves units, refreshes them and toggles fog", () => {
    const t = setup();
    expect(t.run("move aren 99 99")[0]).toContain("off the map");
    t.run("move aren 0 0");
    expect(t.state.units.find((u) => u.id === "aren")!.pos).toEqual({ x: 0, y: 0 });
    t.run("fog on");
    expect(t.state.fog).toBe(true);
  });

  it("lights a forest and makes it night", () => {
    const t = setup();
    const i = t.state.map.terrain.indexOf("forest");
    const x = i % t.state.map.width;
    const y = Math.floor(i / t.state.map.width);
    expect(t.run(`fire ${x} ${y}`)[0]).toContain("Fire at");
    expect(t.state.map.terrain[i]).toBe("fire");
    expect(t.state.fire?.burning).toEqual([{ at: { x, y }, age: 0 }]);
    expect(t.run("fire 0 0")[0]).toMatch(/Nothing to burn|Fire at/);
    t.run("night on");
    expect(t.state.daylight?.night).toBe(true);
    t.run("night");
    expect(t.state.daylight?.night).toBe(false);
    expect(t.state.cheated).toBe(true);
  });

  it("toggles instant level-ups", () => {
    const t = setup();
    t.run("instantlevel");
    expect(t.state).toMatchObject({ instantLevel: true, cheated: true });
    t.run("instantlevel off");
    expect(t.state.instantLevel).toBe(false);
  });

  it("passes chapter jumps, the ending and speed to the host", () => {
    const t = setup();
    expect(t.run("chapter").length).toBeGreaterThanOrEqual(13);
    t.run("chapter 3");
    t.run("epilogue bryn liv");
    t.run("speed fast");
    t.run("restart");
    expect(t.calls).toEqual(["jump ch3", "epilogue bryn,liv", "speed fast", "restart"]);
  });

  it("marks the battle as cheated only when a command changes it", () => {
    const t = setup();
    t.run("stats");
    t.run("units");
    t.run("help");
    expect(t.state.cheated).toBeUndefined();
    t.run("heal");
    expect(t.state.cheated).toBe(true);
    const w = setup();
    w.run("win");
    expect(w.state.cheated).toBe(true);
  });

  it("completes command names", () => {
    expect(completions("he")).toEqual(["help", "heal"]);
    expect(completeLine(setup().host, "giv")).toEqual({ text: "give ", options: [] });
  });

  it("completes items after give, by id or by name", () => {
    const { host } = setup();
    expect(completeLine(host, "give aren silver_s")).toEqual({ text: "give aren silver_sword ", options: [] });
    expect(completeLine(host, "give aren mentor")).toEqual({ text: "give aren master_seal ", options: [] }); // by name
    expect(completeLine(host, "give vuln")).toEqual({ text: "give vulnerary ", options: [] }); // unit omitted
    const silver = completeLine(host, "give aren silv");
    expect(silver.text).toBe("give aren silver_"); // as far as the matches agree
    expect(silver.options).toEqual(expect.arrayContaining(["silver_sword", "silver_lance", "silver_bow"]));
    expect(completeLine(host, "give are")).toEqual({ text: "give aren ", options: [] }); // the unit first
    expect(completeLine(host, "give ar").options).toEqual(["aren", "enemy_archer1"]); // by id or name
    expect(completeLine(host, "give aren ar").options).toEqual([]); // units only come first
    expect(completeLine(host, "heal ar")).toEqual({ text: "heal ar", options: [] }); // no argument completion
  });
});
