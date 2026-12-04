import { describe, expect, it } from "vitest";
import { apply } from "../engine/reducer";
import type { GameState } from "../engine/types";
import { createBattle } from "./battle";
import { campaignAt, chapterNumber, chapterTag, deployedUnits, epilogue, finishChapter, ARMORY, armoryFor, chapterLines, chapterOrder, finishedCampaign, marchOptions, sideUnlocked, takeFromArmory, lastChapter, newCampaign, prepareChapter, withBattleCheats, startSequel, type CampaignState } from "./campaign";
import { content } from "./index";

const first = content.firstChapter;
const second = content.chapters[first]!.next!;

/** Pretend the battle ended: optionally remove units (deaths) and tweak survivors. */
function ending(state: GameState, opts: { dead?: string[]; tweak?: (u: GameState["units"][number]) => GameState["units"][number] } = {}): GameState {
  const units = state.units.filter((u) => !opts.dead?.includes(u.id)).map((u) => (opts.tweak ? opts.tweak(u) : u));
  return { ...state, units };
}

describe("campaign", () => {
  it("starts empty at the first chapter and recruits when a chapter is prepared", () => {
    const c = newCampaign(content);
    expect(c).toMatchObject({ chapterId: first, roster: [], completed: [] });
    const p = prepareChapter(content, c);
    expect(p.roster.map((u) => u.id)).toEqual(content.chapters[first]!.recruits);
    expect(p.convoy.map((s) => s.itemId)).toEqual(content.chapters[first]!.convoy);
    // Preparing twice does not recruit twice.
    expect(prepareChapter(content, { ...p, convoy: [] }).roster).toHaveLength(p.roster.length);
  });

  it("deploys lords first, then roster order, up to the slot count", () => {
    const p = prepareChapter(content, newCampaign(content));
    const reordered: CampaignState = { ...p, roster: [...p.roster.filter((u) => !u.isLord), ...p.roster.filter((u) => u.isLord)] };
    const deployed = deployedUnits(reordered, 3);
    expect(deployed).toHaveLength(3);
    expect(deployed[0]!.isLord).toBe(true);
  });

  it("carries survivors forward and makes the fallen permanently dead", () => {
    const prepared = prepareChapter(content, newCampaign(content));
    const battle = createBattle(content, prepared, 1);
    const victim = battle.units.find((u) => u.faction === "player" && !u.isLord)!;
    const lord = battle.units.find((u) => u.isLord)!;
    const final = ending(battle, {
      dead: [victim.id],
      tweak: (u) => (u.id === lord.id ? { ...u, level: 3, exp: 42, hp: 1, stats: { ...u.stats, str: u.stats.str + 2 } } : u),
    });

    const next = finishChapter(content, prepared, { ...final, convoy: [] });
    expect(next).toMatchObject({ chapterId: second, completed: [first], convoy: [] });
    expect(next.roster.find((u) => u.id === victim.id)).toMatchObject({ status: "dead", diedIn: first, inventory: [] });
    expect(next.roster.find((u) => u.id === lord.id)).toMatchObject({ status: "alive", level: 3, exp: 42 });

    // Next chapter: the dead stay out, the lord returns at full HP with the gains.
    const battle2 = createBattle(content, prepareChapter(content, next), 1);
    expect(battle2.units.some((u) => u.id === victim.id)).toBe(false);
    const lord2 = battle2.units.find((u) => u.id === lord.id)!;
    expect(lord2.hp).toBe(lord2.stats.hp);
    expect(lord2.stats.str).toBe(lord.stats.str + 2);
    // New recruits join.
    for (const id of content.chapters[second]!.recruits) expect(battle2.units.some((u) => u.id === id)).toBe(true);
  });

  it("keeps each deployed unit's records and the chapter's result", () => {
    const prepared = prepareChapter(content, newCampaign(content));
    const battle = createBattle(content, prepared, 1);
    const [lord, victim, idle] = [battle.units.find((u) => u.isLord)!, ...battle.units.filter((u) => u.faction === "player" && !u.isLord)];
    const final = { ...ending(battle, { dead: [victim!.id] }), turn: 7, tally: { [lord.id]: { combats: 3, kills: 2 }, [victim!.id]: { combats: 1, kills: 0 } } };
    const next = finishChapter(content, prepared, final);
    expect(next.history).toEqual([{ chapterId: first, turns: 7, fallen: 1, razed: 0 }]);
    const records = (id: string) => next.roster.find((u) => u.id === id)!.records;
    expect(records(lord.id)).toEqual({ chapters: 1, combats: 3, kills: 2 });
    expect(records(victim!.id)).toEqual({ chapters: 1, combats: 1, kills: 0 }); // remembered after falling
    expect(records(idle!.id)).toEqual({ chapters: 1, combats: 0, kills: 0 });

    // The next chapter adds to them.
    const prepared2 = prepareChapter(content, next);
    const battle2 = createBattle(content, prepared2, 1);
    // Raiders burned a village (for side chapters that open only if none burned).
    const villages = battle2.villages.map((v, i) => (i === 0 ? { ...v, visited: true, razed: true } : v));
    const final2 = { ...battle2, villages, turn: 9, tally: { [lord.id]: { combats: 1, kills: 1 } } };
    const after = finishChapter(content, prepared2, final2);
    expect(after.roster.find((u) => u.id === lord.id)!.records).toEqual({ chapters: 2, combats: 4, kills: 3 });
    expect(after.history).toEqual([...next.history!, { chapterId: second, turns: 9, fallen: 0, razed: 1 }]);
  });

  it("ends after the last chapter", () => {
    let last = first;
    while (content.chapters[last]!.next) last = content.chapters[last]!.next!;
    let c = campaignAt(content, last);
    const prepared = prepareChapter(content, c);
    c = finishChapter(content, prepared, createBattle(content, prepared, 1));
    expect(c.chapterId).toBeNull();
    expect(() => prepareChapter(content, c)).toThrow();
  });

  it("positions a campaign at any chapter for development", () => {
    const c = campaignAt(content, second);
    expect(c.chapterId).toBe(second);
    expect(c.roster.map((u) => u.id)).toEqual(content.chapters[first]!.recruits);
    expect(chapterNumber(content, second)).toBe(2);
  });

  it("is plain data that survives a JSON round trip mid-battle", () => {
    const prepared = prepareChapter(content, newCampaign(content));
    const battle = createBattle(content, prepared, 9);
    const r = apply(content.data, battle, { type: "end-phase" });
    if (!r.ok) throw new Error(r.error);
    const copy = JSON.parse(JSON.stringify({ prepared, battle: r.state }));
    expect(copy).toEqual({ prepared, battle: r.state });
  });
});

describe("campaign (milestone 6)", () => {
  it("deploys exactly the units chosen in preparations", () => {
    const p = prepareChapter(content, newCampaign(content));
    const lord = p.roster.find((u) => u.isLord)!;
    const other = p.roster.find((u) => !u.isLord)!;
    const battle = createBattle(content, { ...p, deployment: [lord.id, other.id] }, 1);
    expect(battle.units.filter((u) => u.faction === "player").map((u) => u.id)).toEqual([lord.id, other.id]);
  });

  it("keeps a unit recruited by talking", () => {
    const prepared = prepareChapter(content, campaignAt(content, second));
    let battle = createBattle(content, prepared, 1);
    const talk = battle.talks.find((t) => t.recruitAs)!;
    const target = battle.units.find((u) => u.id === talk.toId)!;
    // Put the talker next to the target, then talk.
    battle = { ...battle, units: battle.units.map((u) => (u.id === talk.fromId ? { ...u, pos: { x: target.pos.x - 1, y: target.pos.y } } : u)) };
    const talker = battle.units.find((u) => u.id === talk.fromId)!;
    const r = apply(content.data, battle, { type: "talk", unitId: talker.id, path: [talker.pos], targetId: target.id });
    if (!r.ok) throw new Error(r.error);

    const next = finishChapter(content, prepared, r.state);
    expect(next.roster.find((u) => u.id === talk.recruitAs!.id)).toMatchObject({ status: "alive" });
  });
});

describe("story", () => {
  const p = prepareChapter(content, newCampaign(content));
  const withDead = (id: string): CampaignState => ({ ...p, roster: p.roster.map((u) => (u.id === id ? { ...u, status: "dead" as const } : u)) });
  const say = (speaker: string, text: string, extra: object = {}) => ({ speaker, side: "left" as const, text, ...extra });
  /** The real content with chapter `ch`'s outro replaced. */
  const withOutro = (ch: string, outro: ReturnType<typeof say>[]) => ({ ...content, chapters: { ...content.chapters, [ch]: { ...content.chapters[ch]!, outro } } });
  const texts = (c: typeof content, ch: string, campaign: CampaignState) => chapterLines(c, ch, "outro", campaign).map((l) => `${l.speaker}: ${l.text}`);

  it("shows conditional lines depending on who is alive", () => {
    const c = withOutro("ch1", [say("A", "always"), say("B", "with Bryn", { if: "bryn" }), say("C", "without Bryn", { unless: "bryn" })]);
    expect(texts(c, "ch1", p)).toEqual(["A: always", "B: with Bryn"]);
    expect(texts(c, "ch1", withDead("bryn"))).toEqual(["A: always", "C: without Bryn"]);
  });

  it("hands a fallen character's lines to a fallback, or skips them", () => {
    const c = withOutro("ch1", [say("Bryn", "my horse"), say("Bryn", "the plan", { fallback: ["tove", "aren"] }), say("Varg", "enemy talk")]);
    expect(texts(c, "ch1", p)).toEqual(["Bryn: my horse", "Bryn: the plan", "Varg: enemy talk"]);
    expect(texts(c, "ch1", withDead("bryn"))).toEqual(["Tove: the plan", "Varg: enemy talk"]);
    const bothGone: CampaignState = { ...withDead("bryn"), roster: withDead("bryn").roster.map((u) => (u.id === "tove" ? { ...u, status: "dead" as const } : u)) };
    expect(texts(c, "ch1", bothGone)).toEqual(["Aren: the plan", "Varg: enemy talk"]);
  });

  it("lets characters speak before they can join, but not after they were passed over", () => {
    // Hilde speaks in chapter 4 before joining in chapter 5; Rashid can only be recruited in chapter 11.
    const ch4 = campaignAt(content, "ch4");
    expect(chapterLines(content, "ch4", "intro", prepareChapter(content, ch4)).some((l) => l.speaker === "Hilde")).toBe(true);
    const ch11 = prepareChapter(content, campaignAt(content, "ch11"));
    expect(chapterLines(content, "ch11", "outro", ch11).some((l) => l.speaker === "Rashid")).toBe(false);
    const rashid = finishedCampaign(content);
    expect(chapterLines(content, "ch11", "outro", rashid).some((l) => l.speaker === "Rashid")).toBe(true);
  });

  it("gives every survivor with an ending a page and remembers the fallen", () => {
    const e = epilogue(content, withDead("bryn"));
    expect(e.fallen).toEqual(["Bryn"]);
    expect(e.endings.map((x) => x.name)).not.toContain("Bryn");
    expect(e.endings.map((x) => x.name)).toContain("Aren");
  });

  it("builds a finished campaign with everyone recruited for testing the ending", () => {
    const c = finishedCampaign(content, ["bryn", "caius", "aren"]);
    expect(c.chapterId).toBeNull();
    expect(c.completed.at(-1)).toBe(lastChapter(content));
    expect(c.roster.map((u) => u.id)).toEqual(expect.arrayContaining(["aren", "rook", "rashid", "caius"]));
    expect(epilogue(content, c).fallen).toEqual(["Bryn", "Caius"]); // the lord cannot fall
    expect(chapterLines(content, lastChapter(content), "outro", c).some((l) => l.unless === "caius")).toBe(true);
  });

  // Each route with the side chapters along it, after the chapters they follow.
  const withSides = (route: readonly string[]) =>
    route.flatMap((id) => [id, ...Object.values(content.chapters).filter((c) => c.side?.after === id).map((c) => c.id)]);

  it.each(content.routes.map((route, i) => [i + 1, withSides(route)] as const))("never lets a fallen character speak, in any chapter (route %i)", (_n, route) => {
    const all = finishedCampaign(content, [], _n - 1);
    const onlyAren = finishedCampaign(content, all.roster.map((u) => u.id), _n - 1);
    const fallen = new Set(onlyAren.roster.filter((u) => u.status === "dead").map((u) => u.name));
    // Characters who join only on another route (side chapters included) are never in this army.
    const elsewhere = new Set(Object.values(content.units).map((u) => u.name).filter((name) => !all.roster.some((u) => u.name === name)));
    route.forEach((ch, i) => {
      for (const part of ["intro", "outro"] as const) {
        const lines = chapterLines(content, ch, part, onlyAren);
        // Characters who haven't joined yet may still speak (as non-player characters).
        const joinedBefore = new Set(route.slice(0, part === "outro" ? i + 1 : i).flatMap((c) => content.chapters[c]!.recruits));
        for (const l of lines) {
          const id = Object.values(content.units).find((u) => u.name === l.speaker)?.id;
          if (id && joinedBefore.has(id)) expect(fallen.has(l.speaker), `${ch} ${part}: ${l.speaker}: ${l.text}`).toBe(false);
          expect(elsewhere.has(l.speaker), `${ch} ${part}: ${l.speaker} is met only on another route: ${l.text}`).toBe(false);
        }
        expect(lines.length, `${ch} ${part} still tells the story`).toBeGreaterThan(0);
      }
    });
  });

  it.each(content.routes.map((_r, i) => [i + 1] as const))("never lets a fallen character speak in The Regent's Shadow (after route %i)", (n) => {
    const all = finishedCampaign(content, [], n - 1);
    const onlyAren = startSequel(content, finishedCampaign(content, all.roster.map((u) => u.id), n - 1));
    const fallen = new Set(onlyAren.roster.filter((u) => u.status === "dead").map((u) => u.name));
    const road = content.sequel!.routes[0]!;
    road.forEach((ch) => {
      for (const part of ["intro", "outro"] as const) {
        const lines = chapterLines(content, ch, part, onlyAren);
        for (const l of lines) expect(fallen.has(l.speaker), `${ch} ${part}: ${l.speaker}: ${l.text}`).toBe(false);
        expect(lines.length, `${ch} ${part} still tells the story`).toBeGreaterThan(0);
      }
    });
  });

  it.each(content.routes.map((route, i) => [i + 1, route] as const))("tells each route's own story where the routes join (route %i)", (_n, route) => {
    const c = finishedCampaign(content, [], _n - 1);
    for (const ch of route) {
      for (const part of ["intro", "outro"] as const) {
        for (const l of chapterLines(content, ch, part, c)) if (l.after) expect(route, `${ch} ${part}: ${l.text}`).toContain(l.after);
      }
    }
  });

  it("has an ending for every playable character", () => {
    const playable = new Set([
      ...Object.values(content.chapters).flatMap((c) => c.recruits),
      ...Object.values(content.chapters).flatMap((c) => c.talks.filter((t) => t.recruit).map((t) => c.enemies.find((e) => e.spawn === t.to)!.unit!)),
    ]);
    for (const id of playable) expect(content.units[id]?.ending, id).toBeTruthy();
  });
});

describe("armory", () => {
  const p = prepareChapter(content, newCampaign(content));
  const unit = (c: CampaignState, id: string) => c.roster.find((u) => u.id === id)!;

  it("offers only gear the unit can use", () => {
    for (const id of ARMORY) expect(content.data.items[id], id).toBeDefined();
    expect(armoryFor(content, unit(p, "tove"))).toContain("iron_bow");
    expect(ARMORY).not.toContain("vulnerary"); // healing items come from the shop
    expect(armoryFor(content, unit(p, "tove"))).not.toContain("iron_sword");
    expect(armoryFor(content, unit(p, "sela"))).toContain("heal");
  });

  it("hands out items until the inventory is full", () => {
    let c: CampaignState = p;
    const before = unit(c, "aren").inventory.length;
    for (let i = before; i < 5; i++) {
      const r = takeFromArmory(content, c, "aren", "iron_sword");
      if (typeof r === "string") throw new Error(r);
      c = r;
    }
    expect(unit(c, "aren").inventory.at(-1)).toEqual({ itemId: "iron_sword", uses: content.data.items.iron_sword!.uses });
    expect(takeFromArmory(content, c, "aren", "iron_sword")).toBe("Aren can't carry more");
    expect(takeFromArmory(content, p, "tove", "iron_sword")).toBe("Tove can't use that");
  });
});

describe("casual mode", () => {
  it("brings fallen units back after the chapter, with their items; Classic loses them", () => {
    for (const mode of ["classic", "casual"] as const) {
      const prepared = prepareChapter(content, newCampaign(content, mode));
      const battle = createBattle(content, prepared, 1);
      expect(battle.casual).toBe(mode === "casual" ? true : undefined);
      const items = [{ itemId: "vulnerary", uses: 1 }];
      const final = { ...ending(battle, { dead: ["bryn"], tweak: (u) => (u.id === "aren" ? { ...u, level: 9 } : u) }), fallenItems: [{ unitId: "bryn", items }] };
      const next = finishChapter(content, prepared, final);
      const bryn = next.roster.find((u) => u.id === "bryn")!;
      if (mode === "casual") {
        expect(next.mode).toBe("casual");
        // As they were when they fell, with the chapter in their records.
        expect(bryn).toEqual({ ...prepared.roster.find((u) => u.id === "bryn")!, inventory: items, records: { chapters: 1, combats: 0, kills: 0 } });
      } else {
        expect(next.mode).toBeUndefined();
        expect(bryn.status).toBe("dead");
      }
      expect(next.roster.find((u) => u.id === "aren")!.level).toBe(9); // survivors still grow
    }
  });
});

describe("instant level-ups (console cheat)", () => {
  it("carry over from a battle to the campaign and into the next battles; a replay keeps them too", () => {
    const prepared = prepareChapter(content, newCampaign(content));
    const battle = createBattle(content, prepared, 1);
    expect(battle.instantLevel).toBeUndefined();
    const next = finishChapter(content, prepared, { ...battle, instantLevel: true });
    expect(next.instantLevel).toBe(true);
    expect(createBattle(content, prepareChapter(content, next), 1).instantLevel).toBe(true);
    expect(withBattleCheats(prepared, { instantLevel: true }).instantLevel).toBe(true);
    expect(withBattleCheats(next, { instantLevel: false })).not.toHaveProperty("instantLevel");
    expect(finishChapter(content, prepareChapter(content, next), { ...battle, instantLevel: false })).not.toHaveProperty("instantLevel");
  });
});

describe("hard mode", () => {
  const enemies = (chapterId: string, mode: "classic" | "hard") => {
    const prepared = prepareChapter(content, { ...campaignAt(content, chapterId), ...(mode === "hard" ? { mode } : {}) });
    const b = createBattle(content, prepared, 1);
    return [...b.units.filter((u) => u.faction === "enemy"), ...b.reinforcements.map((r) => r.unit)];
  };

  it("makes enemies stronger: +1 level early on and for promoted enemies, +2 otherwise; recruitable ones stay as they are", () => {
    const ch1 = chapterOrder(content)[0]!;
    const ch10 = chapterOrder(content)[9]!;
    for (const [id, extra] of [[ch1, 1], [ch10, 2]] as const) {
      const classic = enemies(id, "classic");
      const hard = enemies(id, "hard");
      expect(hard.length).toBe(classic.length);
      hard.forEach((u, i) => {
        const c = classic[i]!;
        if (u.name === "Ysolde") return expect(u.stats).toEqual(c.stats); // recruited by talking
        const promoted = content.data.classes[u.classId]!.tier === 2;
        expect(u.level - c.level === (promoted ? 1 : extra) || u.stats.hp > c.stats.hp).toBe(true);
        expect(u.stats.hp).toBeGreaterThanOrEqual(c.stats.hp);
      });
    }
  });

  it("lets a chapter ask for fewer extra levels (hardLevels)", () => {
    const eased = Object.values(content.chapters).find((c) => c.hardLevels !== undefined)!;
    const classic = enemies(eased.id, "classic");
    const hard = enemies(eased.id, "hard");
    hard.forEach((u, i) => {
      const generic = !u.isBoss && content.data.classes[u.classId]!.tier === 1 && !content.units[u.name.toLowerCase()];
      if (generic) expect(u.level - classic[i]!.level, u.name).toBe(eased.hardLevels);
    });
  });

  it("is kept in the campaign and loses fallen units like Classic", () => {
    const prepared = prepareChapter(content, newCampaign(content, "hard"));
    const next = finishChapter(content, prepared, ending(createBattle(content, prepared, 1), { dead: ["bryn"] }));
    expect(next.mode).toBe("hard");
    expect(next.roster.find((u) => u.id === "bryn")!.status).toBe("dead");
  });
});

describe("the fork in the road", () => {
  const fork = chapterOrder(content).find((id) => content.chapters[id]!.branches.length > 0)!;
  const [coast, highland] = [content.chapters[fork]!.next!, content.chapters[fork]!.branches[0]!];

  it("offers both roads after the fork, until one of them is won", () => {
    const at = campaignAt(content, coast);
    expect(marchOptions(content, at)).toEqual([coast, highland]);
    expect(marchOptions(content, { ...at, chapterId: highland })).toEqual([coast, highland]); // chosen, not yet won
    const after = campaignAt(content, content.chapters[highland]!.next!);
    expect(marchOptions(content, after)).toEqual([content.chapters[highland]!.next!]);
    // A campaign from before the fork existed, already on the coast road, goes on as it was.
    expect(marchOptions(content, campaignAt(content, content.chapters[coast]!.next!))).toEqual([content.chapters[coast]!.next!]);
  });

  it("numbers both roads' chapters alike and joins them again", () => {
    expect(content.routes).toHaveLength(2);
    const [a, b] = content.routes as [readonly string[], readonly string[]];
    expect(a.length).toBe(b.length);
    expect(a.at(-1)).toBe(b.at(-1));
    expect(chapterNumber(content, highland)).toBe(chapterNumber(content, coast));
    expect(campaignAt(content, b.at(-4)!).completed).toEqual(b.slice(0, -4)); // along the road it is on
  });

  it("goes on along the road chosen: winning it leads to the next chapter on it", () => {
    const prepared = prepareChapter(content, { ...campaignAt(content, coast), chapterId: highland });
    const next = finishChapter(content, prepared, ending(createBattle(content, prepared, 1)));
    expect(next.chapterId).toBe(content.chapters[highland]!.next);
    expect(next.completed.at(-1)).toBe(highland);
    expect(next.roster.some((u) => content.chapters[highland]!.recruits.includes(u.id))).toBe(true);
  });
});

describe("side chapters", () => {
  const sides = Object.values(content.chapters).filter((c) => c.side);
  const won = (chapterId: string, opts: Parameters<typeof ending>[1] = {}, more: Partial<GameState> = {}) => {
    const prepared = prepareChapter(content, campaignAt(content, chapterId));
    return finishChapter(content, prepared, { ...ending(createBattle(content, prepared, 1), opts), ...more });
  };

  it("are numbered after the chapter they follow, and lead where it does", () => {
    expect(sides.length).toBeGreaterThanOrEqual(3);
    for (const c of sides) {
      expect(chapterTag(content, c.id)).toBe(`${chapterNumber(content, c.side!.after)}x`);
      expect(c.next).toBe(content.chapters[c.side!.after]!.next);
    }
  });

  it("open on the world map when their condition holds, and close once the army marches on", () => {
    const charcoal = sides.find((c) => c.side!.unlock && "alive" in c.side!.unlock)!;
    const after = won(charcoal.side!.after);
    const who = (charcoal.side!.unlock as { alive: string }).alive;
    const withHim = { ...after, roster: [...after.roster.filter((u) => u.id !== who), { ...after.roster[0]!, id: who, status: "alive" as const }] };
    expect(marchOptions(content, withHim)).toEqual([charcoal.next, charcoal.id]);
    const without = { ...after, roster: after.roster.filter((u) => u.id !== who) };
    expect(marchOptions(content, without)).toEqual([charcoal.next]);
    // Played: on to the next chapter, with the side chapter won.
    const prepared = prepareChapter(content, { ...withHim, chapterId: charcoal.id });
    const next = finishChapter(content, prepared, ending(createBattle(content, prepared, 1)));
    expect(next.chapterId).toBe(charcoal.next);
    expect(next.completed.slice(-2)).toEqual([charcoal.side!.after, charcoal.id]);
    expect(marchOptions(content, next)).toEqual([charcoal.next]);
  });

  it("can ask that no village burned in a chapter", () => {
    const tidal = sides.find((c) => c.side!.unlock && "villagesSaved" in c.side!.unlock)!;
    const chapter = (tidal.side!.unlock as { villagesSaved: string }).villagesSaved;
    const saved = won(chapter);
    expect(sideUnlocked(content, saved, tidal.id)).toBe(true);
    const battle = createBattle(content, prepareChapter(content, campaignAt(content, chapter)), 1);
    const burned = won(chapter, {}, { villages: battle.villages.map((v, i) => (i === 0 ? { ...v, visited: true, razed: true } : v)) });
    expect(sideUnlocked(content, burned, tidal.id)).toBe(false);
    // A campaign from before 1.7 never recorded burned villages: the side chapter stays shut.
    expect(sideUnlocked(content, { ...saved, history: saved.history!.map(({ razed: _r, ...h }) => h) }, tidal.id)).toBe(false);
  });
});
