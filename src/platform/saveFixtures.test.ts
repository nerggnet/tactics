// Saves written by released versions of the game must keep loading, and stay playable.
//
// fixtures/<version>/ holds files exactly as that version stored them: three campaign
// slots (Classic with fallen units, Casual, Hard), a suspended battle, the
// settings, and a backup file with all of them. Never edit them. When a release changes
// what a save holds, add its saves as a new folder with `npm run fixtures` (see
// src/sim/fixtures.sim.ts), next to the old ones — a change that breaks any of them fails here.

import { describe, expect, it } from "vitest";
import { content } from "../content";
import { createBattle } from "../content/battle";
import { prepareChapter, prepareReplay, replayable } from "../content/campaign";
import { apply } from "../engine/reducer";
import { DEFAULT_SETTINGS, parseSettings } from "../presentation/settings";
import { parseCampaignSave, parseSuspendSave } from "./saveFormat";
import { MemoryStore, Saves } from "./saves";

const files = import.meta.glob("./fixtures/*/*.json", { eager: true, import: "default" }) as Record<string, unknown>;
const versions = [...new Set(Object.keys(files).map((path) => path.split("/")[2]!))];

it("has saves from released versions", () => {
  expect(versions).toEqual(expect.arrayContaining(["v0.39.0", "v1.0.0", "v1.2.0", "v1.3.0", "v1.5.0", "v1.6.0", "v1.7.0", "v1.8.0", "v1.9.0", "v2.0.0", "v2.3.0", "v2.4.0", "v2.5.0", "v2.7.0", "v2.8.0", "v3.0.0", "v3.2.0", "v3.4.0", "v3.5.0", "v4.0.0", "v4.2.0", "v4.3.0", "v5.0.0"]));
});

describe.each(versions)("saves from %s", (version) => {
  const file = (name: string) => {
    const raw = files[`./fixtures/${version}/${name}.json`];
    if (raw === undefined) throw new Error(`fixtures/${version}/${name}.json is missing`);
    // A copy: loading must not depend on (or change) the shared module object.
    return structuredClone(raw);
  };

  it.each(["slot1", "slot2", "slot3"])("%s loads, and its next chapter (or, finished, a replay) can be prepared and fought", (slot) => {
    const { campaign } = parseCampaignSave(content, file(slot));
    const prepared = campaign.chapterId ? prepareChapter(content, campaign) : prepareReplay(campaign, replayable(content, campaign)[0]!);
    const battle = createBattle(content, prepared, 1);
    expect(battle.units.some((u) => u.faction === "player")).toBe(true);
    expect(apply(content.data, battle, { type: "end-phase" }).ok).toBe(true);
  });

  it.each(["slot1", "slot2", "slot3"])("%s keeps everything it holds", (slot) => {
    const raw = file(slot) as { campaign: unknown };
    expect(parseCampaignSave(content, structuredClone(raw)).campaign).toEqual(raw.campaign);
  });

  it("the suspended battle loads and goes on, keeping everything it holds", () => {
    const raw = file("suspend") as { battle: unknown; campaign: unknown };
    const save = parseSuspendSave(content, structuredClone(raw));
    expect(save.battle).toEqual(raw.battle);
    expect(save.campaign).toEqual(raw.campaign);
    expect(save.battle.outcome).toBe("ongoing");
    expect(apply(content.data, save.battle, { type: "end-phase" }).ok).toBe(true);
  });

  it("the settings keep their values (not the defaults)", () => {
    const raw = file("settings") as Record<string, unknown>;
    const settings = parseSettings(raw);
    expect(settings).not.toEqual(DEFAULT_SETTINGS);
    for (const [key, value] of Object.entries(raw)) if (key !== "version") expect(settings).toHaveProperty(key, value);
  });

  it("the backup can be restored", async () => {
    const store = new MemoryStore();
    const saves = new Saves(store, content);
    expect(saves.checkBackup(file("backup"))).toEqual({ slots: ["slot1", "slot2", "slot3"], suspend: true, settings: true });
    await saves.importBackup(file("backup"));
    expect((await saves.slots()).map((s) => s.state)).toEqual(["ok", "ok", "ok"]);
    expect(await saves.loadSuspend()).not.toBeNull();
  });

  // The Extras record exists from 1.9 on; everything it names must still be there.
  it.skipIf(files[`./fixtures/${version}/extras.json`] === undefined)("the extras record loads", async () => {
    const store = new MemoryStore();
    await store.save("extras", file("extras"));
    const u = await new Saves(store, content).unlocked();
    expect(u.met.size).toBeGreaterThan(0);
    expect([...u.met].every((id) => content.units[id])).toBe(true);
  });
});
