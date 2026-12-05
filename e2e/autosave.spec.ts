import { expect, test, type Page } from "@playwright/test";
import { info, openGame, press, readSave, startFirstBattle, waitFor } from "./helpers";

/** What a phone does when the player switches apps: the page becomes hidden. */
const hidePage = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });

test("a battle is saved when the page is hidden, and can be resumed after a reload", async ({ page }) => {
  await openGame(page);
  const start = await startFirstBattle(page);
  const aren = start.battle!.units.find((u) => u.id === "aren")!;
  await press(page, "x", "ArrowRight", "x", "x"); // move Aren one tile right, Wait (the first option)
  await waitFor(page, "battle", "browse");

  await hidePage(page);
  await expect.poll(async () => (await readSave(page, "suspend")) !== undefined).toBe(true);

  await page.reload(); // the tab was closed
  await waitFor(page, "title");
  await press(page, "x"); // Resume Chapter is the first option
  const resumed = await waitFor(page, "battle");
  expect(resumed.battle!.units.find((u) => u.id === "aren")).toMatchObject({ pos: { x: aren.pos.x + 1, y: aren.pos.y }, hasActed: true });
  expect(await readSave(page, "suspend")).toBeUndefined(); // a suspend save is used once
});

test("finishing a battle leaves no stale suspend save behind", async ({ page }) => {
  await openGame(page);
  // Developer console on (Options), to win quickly.
  await press(page, "ArrowUp", "x", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z", "ArrowDown");
  await startFirstBattle(page);
  await hidePage(page);
  await expect.poll(async () => (await readSave(page, "suspend")) !== undefined).toBe(true);
  await page.keyboard.type(":");
  await page.keyboard.type("win");
  await press(page, "Enter", "Escape");
  await waitFor(page, "battle", "ended");
  await press(page, "x");
  await waitFor(page, "dialogue");
  await expect.poll(async () => await readSave(page, "suspend")).toBeUndefined();
  expect((await info(page)).scene).toBe("dialogue");
});
