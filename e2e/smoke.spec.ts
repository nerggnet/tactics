import { expect, test } from "@playwright/test";
import { info, openGame } from "./helpers";

test("starts to the title screen without errors", async ({ page }) => {
  const errors = await openGame(page);
  expect((await info(page)).scene).toBe("title");
  await expect(page.locator("canvas")).toBeVisible();
  // Installable on phones: the manifest is linked and served.
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect((await page.request.get(manifest!)).ok()).toBe(true);
  expect(errors).toEqual([]);
});
