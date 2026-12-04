import { describe, expect, it } from "vitest";
import classes from "../../content/classes.json";
import items from "../../content/items.json";
import terrain from "../../content/terrain.json";
import units from "../../content/units.json";
import skills from "../../content/skills.json";
import ch1 from "../../content/chapters/ch1.json";
import map1 from "../../maps/ch1.json";
import tileset from "../../maps/terrain-tileset.json";
import { ContentError, loadContent, type ContentFiles } from "./load";

const clone = <T>(v: T): T => structuredClone(v);

function files(overrides: Partial<ContentFiles> = {}): ContentFiles {
  const { next: _next, ...lonely } = ch1; // a one-chapter campaign
  return {
    terrain: clone(terrain),
    classes: clone(classes),
    items: clone(items),
    units: clone(units),
    chapters: { "ch1.json": clone(lonely) },
    maps: { "ch1.json": clone(map1), "terrain-tileset.json": clone(tileset) },
    skills: clone(skills),
    ...overrides,
  };
}

function problems(f: ContentFiles): readonly string[] {
  try {
    loadContent(f);
  } catch (e) {
    if (e instanceof ContentError) return e.problems;
    throw e;
  }
  return [];
}

describe("loadContent", () => {
  it("accepts valid content", () => {
    const c = loadContent(files());
    expect(c.firstChapter).toBe("ch1");
    expect(c.maps.ch1!.deploySlots).toHaveLength(5);
  });

  it("reports schema errors with file and path", () => {
    const bad = clone(classes);
    (bad[0] as { mov: unknown }).mov = "fast";
    expect(problems(files({ classes: bad }))).toContainEqual(expect.stringMatching(/^content\/classes\.json: 0\.mov: /));
  });

  it("reports unknown references", () => {
    const ch = { ...clone(ch1), next: undefined, recruits: ["aren", "nobody"] };
    ch.enemies[0]!.items = ["banana"];
    ch.enemies[1]!.spawn = "nowhere";
    const p = problems(files({ chapters: { "ch1.json": ch } }));
    expect(p).toContainEqual(expect.stringContaining("recruits: unknown unit 'nobody'"));
    expect(p).toContainEqual(expect.stringContaining("unknown item 'banana'"));
    expect(p).toContainEqual(expect.stringContaining("no object named 'nowhere'"));
  });

  it("reports map problems", () => {
    const m = clone(map1);
    m.layers[0]!.data![0] = 999;
    const p = problems(files({ maps: { "ch1.json": m, "terrain-tileset.json": clone(tileset) } }));
    expect(p).toContainEqual(expect.stringContaining("no 'terrain' property"));
  });

  it("requires a single first chapter", () => {
    const a = { ...clone(ch1), next: "ch1" };
    expect(problems(files({ chapters: { "ch1.json": a } }))).toContainEqual(expect.stringContaining("first chapter"));
  });

  it("reports shop items that are unknown or have no price", () => {
    const shopping = { ...clone(ch1), shop: ["vulnerary", "banana", "master_seal"] };
    const { next: _n, ...lonely } = shopping;
    const found = problems(files({ chapters: { "ch1.json": lonely } }));
    expect(found).toContain("content/chapters/ch1.json: shop: unknown item 'banana'");
    expect(found).toContain("content/chapters/ch1.json: shop: 'master_seal' has no price");
  });

  it("loads skills, derives lock-picking from them, and reports bad references", () => {
    const c = loadContent(files());
    expect(c.data.classes.thief).toMatchObject({ skill: "lockpick", picksLocks: true, promotesTo: ["rogue", "nightblade"] });
    expect(c.data.classes.nightblade!.picksLocks).toBeUndefined();
    expect(c.data.classes.lord!.promotesTo).toEqual(["great_lord"]);
    const bad = clone(classes);
    Object.assign(bad[0]!, { skill: "flying", promotesTo: ["great_lord", "great_lord"] });
    const badSkills = [...clone(skills), { id: "swim", name: "Swim", text: "+5 avoid in lava", avoid: 5, terrain: ["lava"] }];
    const found = problems(files({ classes: bad, skills: badSkills }));
    expect(found).toContain("content/classes.json: lord: unknown skill 'flying'");
    expect(found).toContain("content/classes.json: lord: promotesTo names a class twice");
    expect(found).toContain("content/skills.json: swim: unknown terrain 'lava'");
  });

  it("loads supports and reports bad pairs", () => {
    const lines = [{ speaker: "Aren", side: "left", text: "Hello." }];
    const pair = (a: string, b: string) => ({ units: [a, b], C: lines, B: lines, A: lines, ending: "The end." });
    expect(loadContent(files({ supports: [pair("aren", "bryn")] })).supports).toMatchObject([{ key: "aren+bryn", units: ["aren", "bryn"] }]);
    expect(loadContent(files()).supports).toEqual([]);
    const found = problems(files({ supports: [pair("aren", "nobody"), pair("bryn", "bryn"), pair("aren", "ilse"), pair("ilse", "aren")] }));
    expect(found).toEqual([
      "content/supports.json: [0]: unknown unit 'nobody'",
      "content/supports.json: [1]: a unit can't support itself",
      "content/supports.json: [3]: ilse and aren are paired twice",
    ]);
  });

  it("follows forks in the road: every route, chapters numbered alike on each, joining again", () => {
    // ch1 forks to "a" or "b" (two chapters each, on the same map), which both lead to "end".
    const { next: _n, ...base } = clone(ch1);
    const ch = (id: string, more: object) => ({ ...clone(base), id, recruits: [], ...more });
    const chapters = {
      "ch1.json": { ...clone(ch1), next: "a1", branches: ["b1"] },
      "a1.json": ch("a1", { next: "a2" }),
      "a2.json": ch("a2", { next: "end" }),
      "b1.json": ch("b1", { next: "b2" }),
      "b2.json": ch("b2", { next: "end" }),
      "end.json": ch("end", {}),
    };
    expect(loadContent(files({ chapters })).routes).toEqual([
      ["ch1", "a1", "a2", "end"],
      ["ch1", "b1", "b2", "end"],
    ]);
    // A shortcut would number "end" 4 on one route and 3 on the other.
    const { "b2.json": _b2, ...rest } = chapters;
    const shortcut = { ...rest, "b1.json": ch("b1", { next: "end" }) };
    expect(problems(files({ chapters: shortcut }))).toContain("content/chapters/end.json: chapter 4 on one route but 3 on another");
    const unknown = { ...chapters, "ch1.json": { ...clone(ch1), next: "a1", branches: ["nowhere"] } };
    expect(problems(files({ chapters: unknown }))).toContain("content/chapters: chapter 'ch1' leads to unknown chapter 'nowhere'");
    const line = { speaker: "Aren", side: "left", text: "Onward.", after: "c9" };
    const badLine = { ...chapters, "end.json": ch("end", { intro: [line] }) };
    expect(problems(files({ chapters: badLine }))).toContain("content/chapters/end.json: intro[0]: unknown chapter 'c9'");
  });

  it("hangs side chapters off the road: after a chapter, leading where it does", () => {
    const { next: _n, ...base } = clone(ch1);
    const ch = (id: string, more: object) => ({ ...clone(base), id, recruits: [], ...more });
    const chapters = {
      "ch1.json": { ...clone(ch1), next: "two" },
      "two.json": ch("two", {}),
      "ch1x.json": ch("ch1x", { next: "two", side: { after: "ch1", unlock: { alive: "wren" } } }),
    };
    const c = loadContent(files({ chapters }));
    expect(c.routes).toEqual([["ch1", "two"]]);
    expect(c.firstChapter).toBe("ch1");
    const astray = { ...chapters, "ch1x.json": ch("ch1x", { side: { after: "ch1", unlock: { alive: "nobody" } } }) };
    expect(problems(files({ chapters: astray }))).toEqual([
      "content/chapters/ch1x.json: side: must lead where 'ch1' does ('two')",
      "content/chapters/ch1x.json: side: unknown unit 'nobody'",
    ]);
  });
});
