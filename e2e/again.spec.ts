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
  expect(menu.rows).toEqual(["Replay a chapter", "New Game+", "Back"]);
  await press(page, "x");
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
  await press(page, "ArrowDown", "x"); // New Game+
  await waitFor(page, "mode");
  await press(page, "x"); // Classic
  await waitFor(page, "dialogue");
  const started = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: string; plus: number; completed: string[] } };
  expect(started.campaign).toMatchObject({ chapterId: "ch1", plus: 1, completed: [] });
  expect(errors).toEqual([]);
});
