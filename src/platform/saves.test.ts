import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createBattle } from "../content/battle";
import { campaignAt, newCampaign, prepareChapter } from "../content/campaign";
import { content } from "../content/index";
import { apply } from "../engine/reducer";
import { makeCampaignSave, makeSuspendSave, migrate, parseCampaignSave, parseSuspendSave, SAVE_VERSION, SaveError } from "./saveFormat";
import { IndexedDbStore, MemoryStore, Saves, type SaveStore } from "./saves";

const prepared = prepareChapter(content, newCampaign(content));
const battle = (() => {
  const r = apply(content.data, createBattle(content, prepared, 5), { type: "end-phase" });
  if (!r.ok) throw new Error(r.error);
  return r.state;
})();

describe.each<[string, () => SaveStore]>([
  ["MemoryStore", () => new MemoryStore()],
  ["IndexedDbStore", () => new IndexedDbStore()],
])("Saves on %s", (_, makeStore) => {
  it("round-trips campaign slots", async () => {
    const saves = new Saves(makeStore(), content);
    await saves.deleteCampaign("slot2");
    expect((await saves.slots()).map((s) => s.state)).toContain("empty");
    await saves.saveCampaign("slot2", prepared);
    expect((await saves.loadCampaign("slot2"))?.campaign).toEqual(prepared);
    const slot2 = (await saves.slots()).find((s) => s.slot === "slot2");
    expect(slot2?.state).toBe("ok");
  });

  it("round-trips a suspended battle exactly", async () => {
    const saves = new Saves(makeStore(), content);
    await saves.suspend("slot1", prepared, prepared, battle);
    const s = await saves.loadSuspend();
    expect(s).toMatchObject({ slot: "slot1", campaign: prepared, prepared, battle });
    await saves.clearSuspend();
    expect(await saves.loadSuspend()).toBeNull();
  });

  it("keeps records, chapter results and the battle's tally", async () => {
    const saves = new Saves(makeStore(), content);
    const lord = prepared.roster.find((u) => u.isLord)!;
    const withRecords = {
      ...prepared,
      roster: prepared.roster.map((u) => (u.id === lord.id ? { ...u, records: { chapters: 2, combats: 9, kills: 4 } } : u)),
      history: [{ chapterId: content.firstChapter, turns: 8, fallen: 1 }],
    };
    await saves.saveCampaign("slot1", withRecords);
    expect((await saves.loadCampaign("slot1"))?.campaign).toEqual(withRecords);
    const tallied = { ...battle, tally: { [lord.id]: { combats: 1, kills: 1 } } };
    await saves.suspend("slot1", withRecords, withRecords, tallied);
    expect((await saves.loadSuspend())?.battle).toEqual(tallied);
    await saves.clearSuspend();
  });

  it("keeps open skirmishes and the one being fought", async () => {
    const saves = new Saves(makeStore(), content);
    const skirmishes = [{ at: content.firstChapter, seed: 12, level: 3 }];
    const c = { ...prepared, skirmishes };
    await saves.saveCampaign("slot2", c);
    expect((await saves.loadCampaign("slot2"))?.campaign).toEqual(c);
    const fighting = { ...c, skirmish: skirmishes[0]! };
    await saves.suspend("slot2", c, fighting, battle);
    expect((await saves.loadSuspend())?.prepared).toEqual(fighting);
    await saves.clearSuspend();
    await saves.saveCampaign("slot2", { ...c, skirmishes: [{ at: "nowhere", seed: 1, level: 1 }] });
    expect((await saves.slots()).find((s) => s.slot === "slot2")).toMatchObject({ state: "error" });
  });

  it("keeps the new roads' battles: escort, tide, thieves and escapes", async () => {
    const saves = new Saves(makeStore(), content);
    for (const chapterId of ["ch4x", "ch7x", "hl7", "hl9"]) {
      const at = prepareChapter(content, campaignAt(content, chapterId));
      const b = createBattle(content, at, 3);
      const thief = b.units.find((u) => u.ai === "thief");
      const busy = thief ? { ...b, units: b.units.map((u) => (u === thief ? { ...u, stolen: [{ itemId: "elixir", uses: 3 }] } : u)) } : b;
      const state = b.tide ? { ...busy, tide: { ...b.tide, high: true } } : busy;
      await saves.suspend("slot1", at, at, state);
      expect((await saves.loadSuspend())?.battle, chapterId).toEqual(state);
    }
    await saves.clearSuspend();
  });

  it("keeps what campaigns unlocked for the Extras, even after their slot is gone", async () => {
    const store = makeStore();
    const saves = new Saves(store, content);
    for (const slot of ["slot1", "slot2", "slot3"] as const) await saves.deleteCampaign(slot);
    await store.remove("extras");
    expect((await saves.unlocked()).met.size).toBe(0);
    const bonded = { ...prepared, bonds: { "aren+bryn": { points: 8, rank: "C" as const } } };
    await saves.saveCampaign("slot3", bonded);
    await saves.deleteCampaign("slot3");
    const u = await saves.unlocked();
    expect(u.supports.has("aren+bryn:C")).toBe(true);
    expect(u.met.has("aren")).toBe(true);
    // A backup carries the record; restoring one without it keeps what is there.
    const backup = await saves.exportBackup();
    expect(backup.entries.extras).toMatchObject({ version: 1, met: expect.arrayContaining(["aren"]) });
    await saves.saveCampaign("slot1", prepared);
    const { extras: _e, ...withoutExtras } = (await saves.exportBackup()).entries;
    await saves.importBackup({ ...backup, entries: withoutExtras });
    expect((await saves.unlocked()).supports.has("aren+bryn:C")).toBe(true);
  });

  it("reports unreadable slots instead of failing", async () => {
    const store = makeStore();
    await store.save("slot3", { hello: "world" });
    const slot3 = (await new Saves(store, content).slots()).find((s) => s.slot === "slot3");
    expect(slot3).toMatchObject({ state: "error" });
    await store.remove("slot3");
  });
});

describe("save format", () => {
  it("accepts what it writes", () => {
    expect(parseCampaignSave(content, makeCampaignSave(prepared)).campaign).toEqual(prepared);
    expect(parseSuspendSave(content, makeSuspendSave(null, prepared, prepared, battle)).battle).toEqual(battle);
  });

  it("rejects garbage, future versions and damaged data", () => {
    expect(() => migrate("nope")).toThrow(SaveError);
    expect(() => migrate({ kind: "campaign" })).toThrow(/version/);
    expect(() => migrate({ version: SAVE_VERSION + 1 })).toThrow(/newer/);
    const damaged = { ...makeCampaignSave(prepared), campaign: { ...prepared, roster: "lots" } };
    expect(() => parseCampaignSave(content, damaged)).toThrow(/damaged save \(campaign\.roster/);
  });

  it("upgrades a version 1 suspend save", () => {
    const { reinforcements: _r, villages: _v, chests: _c, talks: _t, ...v1Battle } = battle;
    const { prepared: _p, ...v2 } = makeSuspendSave("slot1", prepared, prepared, battle);
    const v1 = { ...v2, version: 1, battle: v1Battle };
    const upgraded = parseSuspendSave(content, v1);
    expect(upgraded.version).toBe(2);
    expect(upgraded.prepared).toBeNull();
    expect(upgraded.battle).toEqual({ ...battle, reinforcements: [], villages: [], chests: [], talks: [] });
    expect(parseCampaignSave(content, { ...makeCampaignSave(prepared), version: 1 }).campaign).toEqual(prepared);
  });

  it("rejects saves that refer to content which no longer exists", () => {
    const odd = { ...prepared, convoy: [{ itemId: "banana", uses: 1 }] };
    expect(() => parseCampaignSave(content, makeCampaignSave(odd))).toThrow(/item 'banana'/);
  });
});

describe("backups", () => {
  const campaign = prepareChapter(content, newCampaign(content));

  it("exports every save and restores it into another store", async () => {
    const a = new Saves(new MemoryStore(), content);
    await a.saveCampaign("slot1", campaign);
    await a.saveCampaign("slot3", campaign);
    const backup = await a.exportBackup(new Date("2026-12-01T12:00:00Z"));
    expect(backup).toMatchObject({ app: "tactics", kind: "backup", version: 1, exportedAt: "2026-12-01T12:00:00.000Z" });

    const store = new MemoryStore();
    const b = new Saves(store, content);
    await b.saveCampaign("slot2", campaign); // replaced: the backup has no slot 2
    // The backup survives a trip through a JSON file.
    const fromFile = JSON.parse(JSON.stringify(backup));
    expect(b.checkBackup(fromFile)).toEqual({ slots: ["slot1", "slot3"], suspend: false, settings: false });
    await b.importBackup(fromFile);
    const slots = await b.slots();
    expect(slots.map((s) => s.state)).toEqual(["ok", "empty", "ok"]);
  });

  it("rejects files that aren't backups, and backups with saves this game can't load", async () => {
    const saves = new Saves(new MemoryStore(), content);
    expect(() => saves.checkBackup({ hello: "world" })).toThrow(SaveError);
    expect(() => saves.checkBackup({ app: "tactics", kind: "backup", version: 9, entries: {} })).toThrow(/newer version/);
    expect(() => saves.checkBackup({ app: "tactics", kind: "backup", version: 1, entries: {} })).toThrow(/no saves/);
    const broken = { app: "tactics", kind: "backup", version: 1, entries: { slot1: { version: 2, kind: "campaign", nonsense: true } } };
    expect(() => saves.checkBackup(broken)).toThrow(/Slot 1/);
    await expect(saves.importBackup(broken)).rejects.toThrow(SaveError);
  });
});

describe("cheat mark", () => {
  it("carries a cheated battle into the campaign and its save", async () => {
    const { finishChapter } = await import("../content/campaign");
    const prepared = prepareChapter(content, newCampaign(content));
    const battle = createBattle(content, prepared, 1);
    const clean = finishChapter(content, prepared, battle);
    expect(clean.cheated).toBeUndefined();
    const cheated = finishChapter(content, prepared, { ...battle, cheated: true });
    expect(cheated.cheated).toBe(true);
    // Stays marked for the rest of the campaign.
    expect(finishChapter(content, prepareChapter(content, cheated), createBattle(content, prepareChapter(content, cheated), 1)).cheated).toBe(true);
    const saves = new Saves(new MemoryStore(), content);
    await saves.saveCampaign("slot1", cheated);
    expect((await saves.loadCampaign("slot1"))!.campaign.cheated).toBe(true);
    await saves.suspend("slot1", cheated, prepared, { ...battle, cheated: true });
    expect((await saves.loadSuspend())!.battle.cheated).toBe(true);
  });
});
