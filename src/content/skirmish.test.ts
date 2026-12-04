import { describe, expect, it } from "vitest";
import { decideAction } from "../engine/ai";
import { getUnit } from "../engine/grid";
import { apply } from "../engine/reducer";
import type { GameState } from "../engine/types";
import { createBattle, skirmishBattle } from "./battle";
import { campaignAt, chapterOrder, finishChapter, finishSkirmish, prepareChapter, START_GOLD, type CampaignState } from "./campaign";
import { content } from "./index";
import { armyLevel, EXTRA_ENEMIES, HARD_SKIRMISHES, LEVELS_BELOW, newSkirmishes, pickEnemies, prepareSkirmish, SKIRMISHES, skirmishReward, type Skirmish } from "./skirmish";
import { GROUND_H, GROUND_RECIPES, GROUND_SLOTS, GROUND_W } from "./mapgen";
import { simulateBattle } from "../sim/campaignSim";

const order = chapterOrder(content);

/** The campaign right after winning `chapterId` (everyone deployed survives, as the battle began). */
function after(chapterId: string, mode?: "hard"): CampaignState {
  const prepared = prepareChapter(content, { ...campaignAt(content, chapterId), ...(mode ? { mode } : {}) });
  return finishChapter(content, prepared, createBattle(content, prepared, 7));
}

describe("skirmishes", () => {
  it("open after a victory, at places already won, fixed when they open", () => {
    const c = after(order[3]!);
    const plain = c.skirmishes!.filter((s) => !s.ground);
    expect(plain).toHaveLength(SKIRMISHES);
    const places = plain.map((s) => s.at);
    expect(new Set(places).size).toBe(places.length);
    for (const at of places) expect(c.completed).toContain(at);
    expect(c.skirmishes).toEqual(after(order[3]!).skirmishes); // the same battle seed gives the same skirmishes
    expect(after(order[3]!, "hard").skirmishes!.filter((s) => !s.ground)).toHaveLength(HARD_SKIRMISHES);
  });

  it("are two levels below the army (one on Hard), and none once the campaign is over", () => {
    const c = after(order[5]!);
    expect(c.skirmishes![0]!.level).toBe(Math.max(1, armyLevel(content, c) - LEVELS_BELOW));
    expect(newSkirmishes(content, { ...c, mode: "hard" }, 1)[0]!.level).toBe(armyLevel(content, c) - LEVELS_BELOW + 1);
    expect(newSkirmishes(content, { ...c, chapterId: null }, 1)).toEqual([]);
  });

  it("count promoted units as higher in the army's level", () => {
    const c = after(order[2]!);
    const promoted = { ...c, roster: c.roster.map((u) => (u.id === "bryn" ? { ...u, classId: "paladin" } : u)) };
    expect(armyLevel(content, promoted)).toBeGreaterThan(armyLevel(content, c));
  });

  it("pick their enemies in a seeded order", () => {
    expect(pickEnemies(10, 4, 42)).toEqual(pickEnemies(10, 4, 42));
    expect(pickEnemies(10, 4, 42)).toHaveLength(4);
    expect(new Set(pickEnemies(10, 10, 42)).size).toBe(10);
    expect(pickEnemies(3, 8, 1)).toHaveLength(3);
  });

  // Every chapter but the last can host one: both roads, and side chapters too.
  it.each(Object.keys(content.chapters).filter((id) => content.chapters[id]!.next))("can be fought on the map of %s", (chapterId) => {
    const campaign = prepareChapter(content, campaignAt(content, chapterId));
    const s: Skirmish = { at: chapterId, seed: 99, level: 8 };
    const battle = skirmishBattle(content, prepareSkirmish(campaign, s, START_GOLD));
    const players = battle.units.filter((u) => u.faction === "player");
    const enemies = battle.units.filter((u) => u.faction === "enemy");
    expect(players.length).toBeGreaterThan(0);
    expect(enemies.length).toBeGreaterThan(0);
    expect(enemies.length).toBeLessThanOrEqual(players.length + EXTRA_ENEMIES);
    for (const e of enemies) expect(e).toMatchObject({ level: 8, faction: "enemy" });
    expect(enemies.some((e) => e.isBoss || e.ai)).toBe(false);
    expect(battle.objective).toEqual({ type: "rout" });
    // Nobody shares a tile, and the enemy phase plays.
    expect(new Set(battle.units.map((u) => `${u.pos.x},${u.pos.y}`)).size).toBe(battle.units.length);
    let s2: GameState = battle;
    const step = (a: Parameters<typeof apply>[2]) => {
      const r = apply(content.data, s2, a);
      if (!r.ok) throw new Error(r.error);
      s2 = r.state;
    };
    step({ type: "end-phase" });
    for (let i = 0; i < 40 && s2.phase === "enemy" && s2.outcome === "ongoing"; i++) {
      const next = s2.units.find((u) => u.faction === "enemy" && !u.hasActed);
      step(next ? decideAction(content.data, s2, next.id) : { type: "end-phase" });
    }
  });
});

describe("winning a skirmish", () => {
  const c = after(order[3]!);
  const s = c.skirmishes![0]!;
  const prepared = prepareSkirmish(c, s, START_GOLD);
  const battle = skirmishBattle(content, prepared);

  it("pays its reward, closes it, and leaves the next chapter as it was", () => {
    const lord = battle.units.find((u) => u.isLord)!;
    const final = { ...battle, units: battle.units.filter((u) => u.faction === "player"), tally: { [lord.id]: { combats: 2, kills: 1 } } };
    const next = finishSkirmish(content, prepared, final);
    expect(next.chapterId).toBe(c.chapterId);
    expect(next.completed).toEqual(c.completed);
    expect(next.history).toEqual(c.history);
    expect(next.gold).toBe((c.gold ?? 0) + skirmishReward(c, s));
    expect(next.skirmishes).toEqual(c.skirmishes!.slice(1));
    expect(next.skirmish).toBeUndefined();
    expect(next.deployment).toBeUndefined();
    // Fights and kills count in the records, but it isn't a chapter.
    const before = c.roster.find((u) => u.id === lord.id)!.records!;
    expect(next.roster.find((u) => u.id === lord.id)!.records).toEqual({ chapters: before.chapters, combats: before.combats + 2, kills: before.kills + 1 });
  });

  it("is deadly in Classic: a unit lost there is gone", () => {
    const victim = battle.units.find((u) => u.faction === "player" && !u.isLord)!;
    const final = { ...battle, units: battle.units.filter((u) => u.faction === "player" && u.id !== victim.id) };
    const next = finishSkirmish(content, prepared, final);
    expect(next.roster.find((u) => u.id === victim.id)).toMatchObject({ status: "dead", diedIn: s.at });
    expect(getUnit(final, victim.id)).toBeUndefined();
  });
});

describe("Proving Grounds", () => {
  it("open with every victory from the third chapter on, by the chapter just won (Hard too)", () => {
    expect(after(order[1]!).skirmishes!.some((s) => s.ground)).toBe(false);
    for (const mode of [undefined, "hard"] as const) {
      const c = after(order[3]!, mode);
      const ground = c.skirmishes!.filter((s) => s.ground);
      expect(ground).toHaveLength(1);
      expect(ground[0]!.at).toBe(order[3]);
    }
  });

  it("are fought on a generated map, against the ordinary enemies of the chapters won", () => {
    const c = after(order[5]!);
    const s: Skirmish = { at: order[5]!, seed: 1234, level: 9, ground: "ruins" };
    const prepared = prepareSkirmish(c, s, START_GOLD);
    const battle = skirmishBattle(content, prepared);
    expect([battle.map.width, battle.map.height]).toEqual([GROUND_W, GROUND_H]);
    const players = battle.units.filter((u) => u.faction === "player");
    const enemies = battle.units.filter((u) => u.faction === "enemy");
    expect(players).toHaveLength(Math.min(GROUND_SLOTS, c.roster.filter((u) => u.status === "alive").length));
    expect(enemies).toHaveLength(players.length + EXTRA_ENEMIES);
    for (const e of enemies) expect(e).toMatchObject({ level: 9 });
    expect(enemies.some((e) => e.isBoss || e.ai)).toBe(false);
    expect(new Set(battle.units.map((u) => `${u.pos.x},${u.pos.y}`)).size).toBe(battle.units.length);
    expect(battle).toEqual(skirmishBattle(content, prepared)); // the same every time
  });

  it.each(GROUND_RECIPES)("on %s can be won by an army that has kept up", (recipe) => {
    let won = 0;
    for (const seed of [11, 22, 33, 44]) {
      const c = after(order[5]!);
      const s: Skirmish = { at: order[5]!, seed, level: Math.max(1, armyLevel(content, c) - LEVELS_BELOW), ground: recipe };
      const end = simulateBattle(content, skirmishBattle(content, prepareSkirmish(c, s, START_GOLD)));
      if (end.outcome === "victory") won++;
    }
    expect(won).toBeGreaterThanOrEqual(3);
  });
});
