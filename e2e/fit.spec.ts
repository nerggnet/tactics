// No text sticks out of its window or off the screen (presentation/overflow.ts checks every
// visible text). The saves here have the longest slot lines there are: a prequel or the
// Serpent Seal, on Hard, New Game+, Ironman, Frugal and with cheats used.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { info, openGame, overflow, press, waitFor, writeSave } from "./helpers";

const fixture = (version: string, key: string) =>
  JSON.parse(readFileSync(new URL(`../src/platform/fixtures/${version}/${key}.json`, import.meta.url), "utf8")) as { campaign: Record<string, unknown> };

const LARGE = { animationSpeed: "normal", musicVolume: 6, sfxVolume: 7, touchControls: "auto", devConsole: false, largeText: true, wholePixels: false, battleScenes: "on", colorBlind: false };

async function fits(page: Page, where: string): Promise<void> {
  await page.waitForTimeout(150);
  expect(await overflow(page), where).toEqual([]);
}

async function withSaves(page: Page, large: boolean): Promise<void> {
  const prequel = fixture("v4.3.0", "slot3");
  await writeSave(page, "slot1", fixture("v5.0.0", "slot1"));
  await writeSave(page, "slot2", { ...prequel, campaign: { ...prequel.campaign, cheated: true } });
  await writeSave(page, "slot3", fixture("v5.0.0", "slot3"));
  if (large) await writeSave(page, "settings", LARGE);
  await page.reload();
  await page.waitForFunction(() => "__tactics" in window);
  await waitFor(page, "title");
}

for (const large of [false, true]) {
  test(`save slots, help, options and puzzles fit their windows${large ? " (large text)" : ""}`, async ({ page }) => {
    test.setTimeout(240_000);
    const errors = await openGame(page);
    await withSaves(page, large);
    await fits(page, "title");
    await press(page, "x"); // Continue
    await waitFor(page, "slots");
    await fits(page, "slots");

    await press(page, "z");
    await waitFor(page, "title");
    await press(page, "ArrowDown", "ArrowDown", "x"); // Continue, New Game, How to Play
    await waitFor(page, "help");
    for (let i = 0; i < 7; i++) {
      await fits(page, `help page ${i + 1}`);
      await press(page, "ArrowRight");
    }
    await waitFor(page, "title");

    await press(page, "ArrowUp", "x"); // Options, the last
    await waitFor(page, "options");
    for (let i = 0; i < 12; i++) {
      await fits(page, `options row ${i}`);
      await press(page, "ArrowDown");
    }
    await press(page, "z");
    await waitFor(page, "title");

    await press(page, "ArrowUp", "x"); // Extras, just above Options
    await waitFor(page, "extras");
    await fits(page, "extras");
    await press(page, "x"); // Puzzles
    for (let i = 0; i < 17; i++) {
      await fits(page, `puzzles row ${i}`);
      await press(page, "ArrowDown");
    }
    expect(errors).toEqual([]);
  });
}

test("the world map and the preparations fit their windows (large text)", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = await openGame(page);
  await withSaves(page, true);
  await press(page, "x", "x"); // Continue → slot 1
  await waitFor(page, "world");
  await fits(page, "world map");
  await press(page, "x");
  for (let i = 0; i < 30 && (await info(page)).scene !== "prep"; i++) await press(page, "Enter");
  await waitFor(page, "prep");
  const menu = (await info(page)).prep!.menu;
  for (let m = 0; m < menu.length - 1; m++) {
    await press(page, "x");
    for (let i = 0; i < 6; i++) {
      await fits(page, `${menu[m]} row ${i}`);
      await press(page, "ArrowDown");
    }
    await press(page, "z", "z", "z");
    await waitFor(page, "prep");
    await press(page, "ArrowDown");
  }
  expect(errors).toEqual([]);
});
