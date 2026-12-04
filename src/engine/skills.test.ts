import { describe, expect, it } from "vitest";
import { forecast } from "./combat";
import { getUnit } from "./grid";
import { promotionOptions } from "./promotion";
import { apply } from "./reducer";
import { battleStats } from "./combat";
import { combatMods, staffHeal } from "./skills";
import { makeState, makeUnit, testData } from "./testUtils";
import type { ClassDef, GameData, GameState, SkillDef } from "./types";

const skill = (s: Omit<SkillDef, "name" | "text">): SkillDef => ({ name: s.id, text: s.id, ...s });
const SKILLS: Record<string, SkillDef> = Object.fromEntries(
  [
    skill({ id: "keen", hit: 10 }),
    skill({ id: "charge", damage: 3, when: "charge" }),
    skill({ id: "bulwark", def: 3, when: "attacked" }),
    skill({ id: "fury", damage: 3, when: "wounded" }),
    skill({ id: "woods", avoid: 20, terrain: ["forest"] }),
    skill({ id: "steadfast", noDouble: true }),
    skill({ id: "shroud", noCrit: true }),
    skill({ id: "scales", noEffective: true }),
    skill({ id: "inspire", hit: 5, avoid: 5, aura: 2 }),
    skill({ id: "mercy", heal: 5 }),
  ].map((s) => [s.id, s]),
);

/** The test data with class `cls` given `skill` (each test makes its own classes). */
function withSkills(classSkills: Record<string, string>, extra: Record<string, Partial<ClassDef>> = {}): GameData {
  const classes = { ...testData.classes };
  for (const [id, s] of Object.entries(classSkills)) classes[id] = { ...classes[id]!, skill: s };
  for (const [id, c] of Object.entries(extra)) classes[id] = { ...classes[id]!, ...c };
  return { ...testData, classes, skills: SKILLS };
}

const map = ["f......", ".......", "......."];
const duel = (data: GameData, s: GameState, a: string, d: string) => forecast(data, s, getUnit(s, a)!, getUnit(s, d)!);

describe("skills in the forecast", () => {
  const p = makeUnit("p", "walker", "player", 1, 0, { items: ["sword"], stats: { skl: 0, spd: 12 } });
  const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["lance"], stats: { skl: 0 } });

  it("add flat bonuses, and name the skills that took effect", () => {
    const data = withSkills({ walker: "keen" });
    const plain = duel(testData, makeState(map, [p, e]), "p", "e");
    const keen = duel(data, makeState(map, [p, e]), "p", "e");
    expect(keen.attacker.hit).toBe(Math.min(100, plain.attacker.hit + 10));
    expect(keen.attacker.skills).toEqual(["keen"]);
  });

  it("belong to the player's units: an enemy of the same class has none", () => {
    const data = withSkills({ walker: "keen" });
    const f = duel(data, makeState(map, [p, e]), "p", "e");
    expect(f.defender.skills).toEqual([]);
    expect(combatMods(data, makeState(map, [p, e]), getUnit(makeState(map, [p, e]), "e")!, false).hit).toBe(0);
  });

  it("apply only in their situation: attacking after a charge, attacked, wounded, on terrain", () => {
    const s = makeState(map, [p, e]);
    const unit = getUnit(s, "p")!;
    const charge = withSkills({ walker: "charge" });
    expect(combatMods(charge, s, unit, true).damage).toBe(0); // didn't move
    expect(combatMods(charge, s, { ...unit, pos: { x: 5, y: 0 } }, true).damage).toBe(3); // 4 tiles from its start
    expect(combatMods(charge, s, { ...unit, pos: { x: 5, y: 0 } }, false).damage).toBe(0); // only when attacking
    const bulwark = withSkills({ walker: "bulwark" });
    expect(combatMods(bulwark, s, unit, false).def).toBe(3);
    expect(combatMods(bulwark, s, unit, true).def).toBe(0);
    const fury = withSkills({ walker: "fury" });
    expect(combatMods(fury, s, unit, true).damage).toBe(0);
    expect(combatMods(fury, s, { ...unit, hp: 9 }, true).damage).toBe(3); // 9 of 20 HP
    const woods = withSkills({ walker: "woods" });
    expect(combatMods(woods, s, unit, true).avoid).toBe(0);
    expect(combatMods(woods, s, { ...unit, pos: { x: 0, y: 0 } }, true).avoid).toBe(20); // the forest tile
  });

  it("change the rules: never doubled, never critted, nothing effective", () => {
    const fast = makeUnit("e", "walker", "enemy", 2, 0, { items: ["lance"], stats: { spd: 20, skl: 20 } });
    const s = makeState(map, [p, fast]);
    expect(duel(testData, s, "e", "p").attacker.doubles).toBe(true);
    const steadfast = withSkills({ walker: "steadfast" });
    expect(duel(steadfast, s, "e", "p").attacker).toMatchObject({ doubles: false, strikes: 1 });
    const sc = makeState(map, [p, { ...fast, stats: { ...fast.stats, skl: 40 } }]); // crit 20
    expect(duel(testData, sc, "e", "p").attacker.crit).toBeGreaterThan(0);
    expect(duel(withSkills({ walker: "shroud" }), sc, "e", "p").attacker.crit).toBe(0);
    const flier = makeUnit("f", "flyer", "player", 1, 0, { items: ["lance"] });
    const archer = makeUnit("a", "walker", "enemy", 3, 0, { items: ["bow"] });
    const sf = makeState(map, [flier, archer]);
    expect(duel(testData, sf, "a", "f").attacker.effective).toBe(true);
    expect(duel(withSkills({ flyer: "scales" }), sf, "a", "f").attacker.effective).toBe(false);
  });

  it("give an aura to allies nearby, not to the unit itself", () => {
    const lord = makeUnit("lord", "hero", "player", 0, 1, { items: ["sword"] });
    const data = withSkills({ hero: "inspire" });
    const near = makeState(map, [p, e, lord]); // p at (1,0): 2 tiles from the lord
    expect(combatMods(data, near, getUnit(near, "p")!, true)).toMatchObject({ hit: 5, avoid: 5, names: ["inspire"] });
    expect(combatMods(data, near, getUnit(near, "lord")!, true).hit).toBe(0);
    const far = makeState(map, [p, e, { ...lord, pos: { x: 6, y: 2 } }]);
    expect(combatMods(data, far, getUnit(far, "p")!, true).hit).toBe(0);
  });

  it("show on the stat screen when they always apply", () => {
    const unit = getUnit(makeState(map, [p, e]), "p")!;
    expect(battleStats(withSkills({ walker: "keen" }), unit).hit).toBe(battleStats(testData, unit).hit! + 10);
    expect(battleStats(withSkills({ walker: "fury" }), unit).hit).toBe(battleStats(testData, unit).hit);
  });
});

describe("staff skills", () => {
  it("heal more with Mercy, in the action too", () => {
    const data = withSkills({ walker: "mercy" });
    const healer = makeUnit("h", "walker", "player", 0, 0, { items: ["heal"], stats: { mag: 5 } });
    const hurt = makeUnit("t", "walker", "player", 1, 0, { hp: 1, stats: { hp: 60 } }); // room for the extra 5
    expect(staffHeal(data, healer, { heal: 10 })).toBe(staffHeal(testData, healer, { heal: 10 }) + 5);
    const s = makeState(map, [healer, hurt]);
    const r = apply(data, s, { type: "staff", unitId: "h", path: [{ x: 0, y: 0 }], slot: 0, targetId: "t" });
    const base = apply(testData, s, { type: "staff", unitId: "h", path: [{ x: 0, y: 0 }], slot: 0, targetId: "t" });
    if (!r.ok || !base.ok) throw new Error("staff failed");
    expect(getUnit(r.state, "t")!.hp).toBe(getUnit(base.state, "t")!.hp + 5);
  });
});

describe("promotion choices", () => {
  const data = withSkills({}, { walker: { promotesTo: ["hero", "rider"] } });
  const u = makeUnit("u", "walker", "player", 0, 0, { level: 10, items: ["seal"], growths: makeUnit("x", "walker", "player", 0, 0).stats });
  const use = (promoteTo?: string) => apply(data, makeState(map, [u]), { type: "use-item", unitId: "u", path: [{ x: 0, y: 0 }], slot: 0, ...(promoteTo ? { promoteTo } : {}) });

  it("needs the player's choice when there are two classes", () => {
    expect(promotionOptions(data, u)).toEqual(["hero", "rider"]);
    expect(use()).toMatchObject({ ok: false, error: "Choose what u becomes" });
    expect(use("flyer")).toMatchObject({ ok: false });
    const r = use("rider");
    if (!r.ok) throw new Error(r.error);
    expect(getUnit(r.state, "u")).toMatchObject({ classId: "rider", level: 1 });
    expect(r.events.find((e) => e.type === "promoted")).toMatchObject({ classFrom: "walker", classTo: "rider" });
  });
});

describe("Hard mode's skilled enemies and boss traits", () => {
  it("a skilled enemy uses its class skill; an ordinary one doesn't", () => {
    const data = withSkills({ walker: "keen" });
    const e = makeUnit("e", "walker", "enemy", 2, 0, { items: ["lance"] });
    const s = makeState(map, [e]);
    expect(combatMods(data, s, e, true).hit).toBe(0);
    expect(combatMods(data, s, { ...e, skilled: true }, true).hit).toBe(10);
  });

  it("Rally lifts the boss's allies within 3 tiles (not the boss), and shows by name", () => {
    const boss = makeUnit("boss", "walker", "enemy", 0, 0, { trait: "rally" });
    const near = makeUnit("near", "walker", "enemy", 2, 1);
    const far = makeUnit("far", "walker", "enemy", 6, 2);
    const s = makeState(map, [boss, near, far]);
    expect(combatMods(testData, s, near, true)).toMatchObject({ hit: 10, avoid: 10, names: ["Rally"] });
    expect(combatMods(testData, s, far, true).hit).toBe(0);
    expect(combatMods(testData, s, boss, true).hit).toBe(0);
  });

  it("Regenerate heals a fifth of the boss's HP as its phase begins", () => {
    const boss = makeUnit("boss", "walker", "enemy", 0, 0, { trait: "regenerate", hp: 5, stats: { hp: 30 } });
    const p = makeUnit("p", "walker", "player", 6, 2);
    const r = apply(testData, makeState(map, [p, boss]), { type: "end-phase" });
    if (!r.ok) throw new Error(r.error);
    expect(getUnit(r.state, "boss")!.hp).toBe(11);
    expect(r.events).toContainEqual({ type: "healed", unitId: "boss", byId: "boss", amount: 6, hpAfter: 11 });
  });
});
