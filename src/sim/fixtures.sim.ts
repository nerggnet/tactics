// `npm run fixtures`: writes saves made by this version of the game to
// src/platform/fixtures/v<version>/, for saveFixtures.test.ts. Run it when a release changes
// what a save holds (see CLAUDE.md). It never overwrites an existing folder.
//
// The campaigns are played by the campaign simulation, so they hold what real play leaves:
// - slot1: Classic on the mountain road, side chapters played, after chapter 9, with fallen units
// - slot2: Casual, finished, with a chapter replayed for a better rank
// - slot3: Hard New Game+ after chapter 2, Ironman and Frugal, with instant level-ups on (cheated)
// - suspend: slot2 replaying chapter 11 (the Glass Desert: a shop on the map, a regenerating
//   boss), one round in, with a Salve bought at the shop and a unit fallen (its items kept)
// - settings: none of them the default

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { content } from "../content";
import { createBattle } from "../content/battle";
import { finishReplay, prepareReplay, type CampaignMode, type CampaignState } from "../content/campaign";
import { decideAction } from "../engine/ai";
import { apply } from "../engine/reducer";
import type { GameState } from "../engine/types";
import { MemoryStore, Saves } from "../platform/saves";
import { DEFAULT_SETTINGS, saveSettings } from "../presentation/settings";
import { simulateCampaign } from "./campaignSim";

const version = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;
const out = `src/platform/fixtures/v${version}`;

/**
 * The campaign after `n` chapters, and the next chapter as prepared: from the first simulated
 * campaign (seed `seed`, then the following ones) that gets that far along `route` (an index
 * into content.routes). Which seeds do changes as the game is tuned, so a fixed seed alone
 * would break this script.
 */
function campaignAfter(seed: number, mode: CampaignMode, n: number, route = 0, sides: boolean | "all" = false) {
  const order = content.routes[route]!;
  for (let s = seed; s < seed + 50; s++) {
    let after: CampaignState | null = null;
    let prepared: CampaignState | null = null;
    simulateCampaign(content, s, {
      mode,
      route,
      sides,
      onChapter: (chapter, _final, next) => {
        const i = order.indexOf(chapter.chapterId!);
        if (i === n - 1) after = next;
        if (i === n) prepared = chapter;
      },
    });
    if (after && prepared) return { after: after as CampaignState, prepared: prepared as CampaignState };
  }
  throw new Error(`no ${mode} campaign got past chapter ${n + 1}`);
}

/** A campaign played to the end (side chapters included), from the first seed from `seed` on that finishes. */
function finishedCampaign(seed: number, mode: CampaignMode): CampaignState {
  for (let s = seed; s < seed + 50; s++) {
    let last: CampaignState | null = null;
    const report = simulateCampaign(content, s, { mode, sides: "all", onChapter: (_p, _f, next) => (last = next) });
    if (report.finished && last) return last;
  }
  throw new Error(`no ${mode} campaign finished`);
}

/** A battle `rounds` rounds in: the player waits, the other sides act. */
function roundsIn(prepared: CampaignState, rounds = 1): GameState {
  let s = createBattle(content, prepared, 4242);
  const step = (a: Parameters<typeof apply>[2]) => {
    const r = apply(content.data, s, a);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  };
  for (let i = 0; i < rounds; i++) {
    step({ type: "end-phase" });
    while (s.phase !== "player" && s.outcome === "ongoing") {
      const next = s.units.find((u) => u.faction === s.phase && !u.hasActed);
      step(next ? decideAction(content.data, s, next.id) : { type: "end-phase" });
    }
  }
  return s;
}

/** A player unit (not the lord) steps onto the battle's shop and buys its first item. */
function withPurchase(state: GameState): GameState {
  const shop = state.shops?.[0];
  const buyer = state.units.find((u) => u.faction === "player" && !u.isLord);
  if (!shop || !buyer) throw new Error("no shop or buyer");
  const placed = { ...state, units: state.units.map((u) => (u.id === buyer.id ? { ...u, pos: shop.at } : u)) };
  const r = apply(content.data, placed, { type: "buy", unitId: buyer.id, path: [shop.at], itemId: shop.items[0]! });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** The battle with one player unit (not the lord) fallen, as the reducer leaves a Casual battle. */
function withFallen(state: GameState): GameState {
  const fallen = state.units.find((u) => u.faction === "player" && !u.isLord && u.inventory.length > 0);
  if (!fallen) throw new Error("no unit to fall");
  expect(state.casual).toBe(true);
  return {
    ...state,
    units: state.units.filter((u) => u.id !== fallen.id),
    fallenItems: [...(state.fallenItems ?? []), { unitId: fallen.id, items: fallen.inventory }],
  };
}

it.skipIf(!process.env.WRITE_FIXTURES)(`writes the saves of v${version}`, async () => {
  if (existsSync(out)) throw new Error(`${out} exists already: saves of a released version are never changed`);
  const store = new MemoryStore();
  const saves = new Saves(store, content);
  const mountains = content.routes.findIndex((r) => r.includes("hl9"));
  const classic = campaignAfter(1, "classic", 9, mountains, "all");
  const done = finishedCampaign(2, "casual");
  const replayed = finishReplay(content, done, "ch2", { turns: content.chapters.ch2!.par, fallen: 0 }).campaign;
  const desert = prepareReplay(replayed, "ch11");
  const hard = campaignAfter(3, "hard", 2);
  await saves.saveCampaign("slot1", classic.after);
  await saves.saveCampaign("slot2", replayed);
  await saves.saveCampaign("slot3", { ...hard.after, plus: 1, rules: { ironman: true, frugal: true }, instantLevel: true, cheated: true });
  expect(classic.after.completed).toContain("hl8x");
  const battle = withFallen(withPurchase(roundsIn(desert)));
  expect(battle.outcome).toBe("ongoing");
  expect(battle.units.some((u) => u.trait === "regenerate")).toBe(true);
  await saves.suspend("slot2", replayed, desert, battle);
  await saveSettings(store, { ...DEFAULT_SETTINGS, animationSpeed: "fast", musicVolume: 3, largeText: true, battleScenes: "player", touchControls: "on" });

  mkdirSync(out, { recursive: true });
  for (const key of ["slot1", "slot2", "slot3", "suspend", "settings", "extras"]) {
    writeFileSync(`${out}/${key}.json`, `${JSON.stringify(await store.load(key), null, 1)}\n`);
  }
  writeFileSync(`${out}/backup.json`, `${JSON.stringify(await saves.exportBackup(), null, 1)}\n`);
});
