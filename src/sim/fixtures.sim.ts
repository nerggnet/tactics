// `npm run fixtures`: writes saves made by this version of the game to
// src/platform/fixtures/v<version>/, for saveFixtures.test.ts. Run it when a release changes
// what a save holds (see CLAUDE.md). It never overwrites an existing folder.
//
// The campaigns are played by the campaign simulation, so they hold what real play leaves:
// - slot1: Classic on the coast road, gone on into The Regent's Shadow, after its chapter 15
//   (Frostmere: Halla has joined), with Aren's first weapon forged once
// - slot2: Casual, finished, with a chapter replayed for a better rank, and a Today's Trial
//   (December 2026) on its second floor
// - slot3: The Serpent Seal (Before the Throne up to 4.3) on Hard after its chapter 2, marked New Game+,
//   Ironman and Frugal, with instant level-ups on (cheated)
// - suspend: slot2 replaying chapter 7 (the Ashen Coast: villages whose lines have faces,
//   raiders burning them), one round in, with a unit fallen (its items kept for later), and
//   since 4.2 a forest burning and night fallen (living terrain, as the console leaves them)
// - settings: none of them the default
// - extras: since 4.3 with two puzzles solved

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { content } from "../content";
import { createBattle, skirmishBattle } from "../content/battle";
import { finishReplay, prepareReplay, type CampaignMode, type CampaignState } from "../content/campaign";
import { forgeItem } from "../content/forge";
import { prepareTrials, startTrials, trialsFloor, trialsFloorWon, TRIALS_SQUAD } from "../content/trials";
import { decideAction } from "../engine/ai";
import { apply } from "../engine/reducer";
import { ignite, spreadFire } from "../engine/terrainFx";
import type { GameState } from "../engine/types";
import { MemoryStore, Saves } from "../platform/saves";
import { DEFAULT_SETTINGS, saveSettings } from "../presentation/settings";
import { simulateBattle, simulateCampaign } from "./campaignSim";

const version = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;
const out = `src/platform/fixtures/v${version}`;

/**
 * The campaign after `n` chapters, and the next chapter as prepared: from the first simulated
 * campaign (seed `seed`, then the following ones) that gets that far along `route` (an index
 * into content.routes). Which seeds do changes as the game is tuned, so a fixed seed alone
 * would break this script.
 */
function campaignAfter(seed: number, mode: CampaignMode, n: number, route = 0, sides: boolean | "all" = false, sequel = false, prequel = false, seal = false) {
  const order = seal
    ? [...(content.seal?.routes[0] ?? [])]
    : prequel
      ? [...(content.prequel?.routes[0] ?? [])]
      : [...content.routes[route]!, ...(sequel ? (content.sequel?.routes[0] ?? []) : [])];
  for (let s = seed; s < seed + 50; s++) {
    let after: CampaignState | null = null;
    let prepared: CampaignState | null = null;
    simulateCampaign(content, s, {
      mode,
      route,
      sides,
      sequel,
      prequel,
      seal,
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

/** Living terrain (4.2): a forest set alight (spread once) and night on a day-and-night cycle. */
function withLivingTerrain(state: GameState): GameState {
  const i = state.map.terrain.findIndex((t, k) => t === "forest" && !state.units.some((u) => u.pos.y * state.map.width + u.pos.x === k));
  if (i < 0) throw new Error("no forest to set alight");
  const lit = ignite(content.data, { ...state, fire: { burning: [] } }, [{ x: i % state.map.width, y: Math.floor(i / state.map.width) }]).state;
  return { ...spreadFire(content.data, lit).state, daylight: { every: 3, from: "night", night: true } };
}

it.skipIf(!process.env.WRITE_FIXTURES)(`writes the saves of v${version}`, async () => {
  if (existsSync(out)) throw new Error(`${out} exists already: saves of a released version are never changed`);
  const store = new MemoryStore();
  const saves = new Saves(store, content);
  const classic = campaignAfter(1, "classic", content.routes[0]!.length + 2, 0, false, true);
  const done = finishedCampaign(2, "casual");
  const replayed = finishReplay(content, done, "ch2", { turns: content.chapters.ch2!.par, fallen: 0 }).campaign;
  const coast = prepareReplay(replayed, "ch7");
  // The Serpent Seal (5.0), on Hard (Before the Throne held this slot up to 4.3).
  const hard = campaignAfter(3, "hard", 2, 0, false, false, false, true);
  // A weapon forged once (3.4), so a forged item stack is in a save.
  const forged = forgeItem(content, { ...classic.after, gold: Math.max(classic.after.gold ?? 0, 10_000) }, "aren", 0, "might");
  if (typeof forged === "string") throw new Error(forged);
  await saves.saveCampaign("slot1", forged);
  // Today's Trial (3.5) under way: a floor cleared, the next one waiting.
  const alive = replayed.roster.filter((u) => u.status === "alive");
  const squad = [...alive.filter((u) => u.isLord), ...alive.filter((u) => !u.isLord).sort((a, b) => b.level - a.level)].slice(0, TRIALS_SQUAD).map((u) => u.id);
  let climbed: CampaignState | null = null;
  for (let day = 5; day < 15 && !climbed; day++) {
    const climbing = startTrials(replayed, { ...prepareTrials(content, replayed, 0, `2026-12-${String(day).padStart(2, "0")}`), deployment: squad });
    const floor1 = trialsFloor(climbing);
    const cleared = simulateBattle(content, skirmishBattle(content, floor1));
    if (cleared.outcome === "victory") climbed = trialsFloorWon(content, climbing, floor1, cleared);
  }
  if (!climbed) throw new Error("no Trials run cleared its first floor");
  await saves.saveCampaign("slot2", climbed);
  await saves.saveCampaign("slot3", { ...hard.after, plus: 1, rules: { ironman: true, frugal: true }, instantLevel: true, cheated: true });
  expect(classic.after).toMatchObject({ chapterId: "rs3", sequel: true });
  expect(classic.after.roster.some((u) => u.id === "halla")).toBe(true);
  const battle = withLivingTerrain(withFallen(roundsIn(coast)));
  expect(battle.outcome).toBe("ongoing");
  expect(battle.villages.some((v) => v.lines.some((l) => l.face))).toBe(true);
  await saves.suspend("slot2", replayed, coast, battle);
  // Puzzles solved (4.3), in the extras record.
  await saves.solvedPuzzle("1-3");
  await saves.solvedPuzzle("2-2");
  await saveSettings(store, { ...DEFAULT_SETTINGS, animationSpeed: "fast", musicVolume: 3, largeText: true, battleScenes: "player", touchControls: "on", colorBlind: true });

  mkdirSync(out, { recursive: true });
  for (const key of ["slot1", "slot2", "slot3", "suspend", "settings", "extras"]) {
    writeFileSync(`${out}/${key}.json`, `${JSON.stringify(await store.load(key), null, 1)}\n`);
  }
  writeFileSync(`${out}/backup.json`, `${JSON.stringify(await saves.exportBackup(), null, 1)}\n`);
});
