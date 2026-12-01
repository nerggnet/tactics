import { expect, test } from "@playwright/test";
import { info, openGame } from "./helpers";

test("starts to the title screen without errors", async ({ page }) => {
  const errors = await openGame(page);
  expect((await info(page)).scene).toBe("title");
  await expect(page.locator("canvas")).toBeVisible();
  // Installable on phones: the manifest is linked and served.
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect((await page.request.get(manifest!)).ok()).toBe(true);
  // The bundled font is loaded before anything is drawn (the same text everywhere).
  expect(await page.evaluate(() => document.fonts.check('8px "Tactics Mono"') && [...document.fonts].some((f) => f.family.includes("Tactics Mono") && f.status === "loaded"))).toBe(true);
  expect(errors).toEqual([]);
});

test("the game fills the window, keeping its 3:2 shape", async ({ page }) => {
  await openGame(page);
  const box = (await page.locator("canvas").boundingBox())!;
  const view = page.viewportSize()!;
  expect(Math.abs(box.width / box.height - 1.5)).toBeLessThan(0.01);
  expect(Math.max(view.width - box.width, view.height - box.height)).toBeLessThan(3); // one side touches
});
