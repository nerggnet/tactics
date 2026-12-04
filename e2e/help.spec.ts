import { expect, test } from "@playwright/test";
import { info, openGame, press, startFirstBattle, waitFor } from "./helpers";

test("How to Play pages through and returns to the title", async ({ page }) => {
  await openGame(page);
  await press(page, "ArrowDown", "x"); // New Game, How to Play
  await waitFor(page, "help");
  for (let i = 0; i < 6; i++) await press(page, "ArrowRight");
  expect((await info(page)).scene).toBe("help");
  await press(page, "ArrowRight"); // past the last page
  await waitFor(page, "title");
});

test("Credits (in Extras) shows the version and returns to the title", async ({ page }) => {
  await openGame(page);
  await press(page, "ArrowUp", "ArrowUp", "x"); // Extras, just above Options at the bottom
  await waitFor(page, "extras");
  await press(page, "ArrowUp", "x"); // Credits, the last of the extras
  await waitFor(page, "credits");
  if (process.env.SHOT) await page.locator("canvas").first().screenshot({ path: process.env.SHOT });
  await press(page, "z");
  expect((await waitFor(page, "extras")).extras!.index).toBe(3);
  await press(page, "z");
  await waitFor(page, "title");
});

test("chapter 1 shows its tips once, and any input dismisses them", async ({ page }) => {
  await openGame(page);
  const start = await startFirstBattle(page);
  await expect.poll(async () => (await info(page)).battle?.hint ?? null).toContain("Put the cursor on Aren");
  expect(start.battle!.mode).toBe("browse");
  await press(page, "x"); // select Aren: the "move" tip replaces the first
  await waitFor(page, "battle", "move-select");
  expect((await info(page)).battle!.hint).toContain("Blue tiles");
  await press(page, "z"); // cancel: tips stay dismissed and don't repeat
  await waitFor(page, "battle", "browse");
  await press(page, "x");
  await waitFor(page, "battle", "move-select");
  expect((await info(page)).battle!.hint).toBeNull();
});
