import { expect, test } from "@playwright/test";
import { openGame, startFirstBattle, waitFor } from "./helpers";

test("once loaded, the game starts and plays offline", async ({ page, context }) => {
  const errors = await openGame(page);
  // The service worker has stored the game and all its files.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#loading")).toHaveCount(0, { timeout: 30_000 });
  await waitFor(page, "title");
  // Art, music and a battle all work without a connection.
  const battle = await startFirstBattle(page);
  expect(battle.battle?.units.some((u) => u.name === "Aren")).toBe(true);
  await context.setOffline(false);
  expect(errors.filter((e) => !e.includes("Failed to fetch"))).toEqual([]);
});
