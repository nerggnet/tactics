import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { info, openGame, press, readSave, waitFor, writeSave } from "./helpers";

/** A 2.0.0 campaign, made finished (the slot of someone who has seen the ending). */
const save = JSON.parse(readFileSync(new URL("../src/platform/fixtures/v2.0.0/slot1.json", import.meta.url), "utf8")) as {
  campaign: { chapterId: string | null; completed: string[] };
};
const finished = { ...save, campaign: { ...save.campaign, chapterId: null } };

async function consoleOn(page: Page): Promise<void> {
  await press(page, "ArrowUp", "x"); // Options
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z");
  await waitFor(page, "title");
}

async function continueSlot1(page: Page): Promise<void> {
  await page.reload();
  await page.waitForFunction(() => "__tactics" in window);
  await waitFor(page, "title");
  await press(page, "x", "x"); // Continue → slot 1
}

test("a finished campaign replays a chapter for a better rank, and keeps nothing else", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await consoleOn(page);
  await writeSave(page, "slot1", finished);
  await continueSlot1(page);
  const menu = (await waitFor(page, "finished")).finished!;
  expect(menu.rows).toEqual(["The Regent's Shadow", "Replay a chapter", "New Game+", "Back"]);
  await press(page, "ArrowDown", "x"); // Replay a chapter
  const list = (await info(page)).finished!;
  expect(list.view).toBe("chapters");
  expect(list.rows[0]).toMatch(/^1\. Border Bridge/);
  await press(page, "x"); // chapter 1
  expect((await waitFor(page, "prep")).prep).toBeDefined();
  await press(page, "ArrowUp", "x"); // Fight!
  await waitFor(page, "battle", "browse");
  await page.keyboard.type(":");
  await page.keyboard.type("win");
  await press(page, "Enter", "Escape");
  await waitFor(page, "battle", "ended");
  await press(page, "x");
  const result = await waitFor(page, "message");
  expect(result.title).toBe("Chapter 1: Border Bridge: replayed");
  expect(result.body).toMatch(/Rank [SABCD]/);
  await press(page, "x");
  expect((await waitFor(page, "finished")).finished!.rows[0]).toMatch(/best [SABCD]$/);
  const kept = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: null; bestRanks: Record<string, string>; completed: string[] } };
  expect(kept.campaign.chapterId).toBeNull();
  expect(Object.keys(kept.campaign.bestRanks)).toEqual(["ch1"]);
  expect(kept.campaign.completed).toEqual(save.campaign.completed);
  expect(errors).toEqual([]);
});

test("New Game+ starts again from chapter 1, with stronger enemies", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await writeSave(page, "slot1", finished);
  await continueSlot1(page);
  await waitFor(page, "finished");
  await press(page, "ArrowDown", "ArrowDown", "x"); // New Game+
  await waitFor(page, "mode");
  await press(page, "x"); // Classic
  await waitFor(page, "dialogue");
  const started = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: string; plus: number; completed: string[] } };
  expect(started.campaign).toMatchObject({ chapterId: "ch1", plus: 1, completed: [] });
  expect(errors).toEqual([]);
});

test("Frugal hides the shop and the Armory; an Ironman campaign lost stays lost", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await consoleOn(page);
  await press(page, "ArrowDown", "x"); // from Options to New Game
  await waitFor(page, "slots");
  await press(page, "x"); // slot 1
  await waitFor(page, "mode");
  await press(page, "ArrowUp", "x", "ArrowUp", "x"); // Frugal on, Ironman on
  expect(((await info(page)) as { mode?: { options: string[] } }).mode!.options.slice(3)).toEqual(["Ironman: on", "Frugal: on"]);
  await press(page, "ArrowUp", "ArrowUp", "ArrowUp", "x"); // Classic
  await waitFor(page, "dialogue");
  await press(page, "Enter");
  expect((await waitFor(page, "prep")).prep!.menu).toEqual(["Pick Units", "Items", "Supports", "Fight!"]);
  await press(page, "ArrowUp", "x"); // Fight!
  await waitFor(page, "battle", "browse");
  await page.keyboard.type(":");
  await page.keyboard.type("kill aren");
  await press(page, "Enter", "Escape");
  await waitFor(page, "battle", "ended");
  await press(page, "x");
  expect((await waitFor(page, "message")).title).toBe("The campaign is lost");
  const saved = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: null; lost: string; rules: unknown } };
  expect(saved.campaign).toMatchObject({ chapterId: null, lost: "ch1", rules: { ironman: true, frugal: true } });
  await continueSlot1(page);
  expect((await waitFor(page, "message")).title).toBe("Campaign lost");
  expect(errors).toEqual([]);
});

test("The Regent's Shadow goes on from a finished campaign, with the army as it ended", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await writeSave(page, "slot1", finished);
  await continueSlot1(page);
  await waitFor(page, "finished");
  await press(page, "x"); // The Regent's Shadow
  const intro = (await waitFor(page, "dialogue")).dialogue!;
  expect(intro.backdrop).toBe("mountains");
  const started = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: string; sequel: boolean; completed: string[]; roster: unknown[] } };
  expect(started.campaign).toMatchObject({ chapterId: "rs1", sequel: true });
  expect(started.campaign.completed).toEqual(save.campaign.completed);
  expect(started.campaign.roster.length).toBe((save.campaign as unknown as { roster: unknown[] }).roster.length);
  await press(page, "Enter"); // skip the intro
  const prep = await waitFor(page, "prep");
  expect(prep.prep).toBeDefined();
  expect(errors).toEqual([]);
});
