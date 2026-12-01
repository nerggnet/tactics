import { expect, test } from "@playwright/test";
import { info, openGame, press, readSave, waitFor } from "./helpers";

test("exports the saves and restores them in a fresh browser profile", async ({ page, browser }, testInfo) => {
  await openGame(page);
  await press(page, "z", "z", "z"); // New Game → slot 1 → Classic (saved right away)
  await waitFor(page, "dialogue");
  await page.reload();
  await waitFor(page, "title");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "z"); // Continue, New Game, How to Play, Backup & Restore
  await waitFor(page, "backup");
  const [download] = await Promise.all([page.waitForEvent("download"), press(page, "z")]);
  expect(download.suggestedFilename()).toMatch(/^tactics-saves-\d{4}-\d\d-\d\d\.json$/);
  const file = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(file);

  const fresh = await browser.newContext({ viewport: { width: 960, height: 640 } });
  const other = await fresh.newPage();
  await openGame(other);
  expect(await readSave(other, "slot1")).toBeUndefined();
  await press(other, "ArrowDown", "ArrowDown", "z"); // New Game, How to Play, Backup & Restore
  await waitFor(other, "backup");
  const [chooser] = await Promise.all([other.waitForEvent("filechooser"), press(other, "ArrowDown", "z")]);
  await chooser.setFiles(file);
  await other.waitForTimeout(500);
  await press(other, "ArrowUp", "z"); // "Replace my saves" (Cancel is the default)
  await expect.poll(async () => (await readSave(other, "slot1"))?.campaign?.chapterId).toBe("ch1");
  expect((await info(other)).scene).toBe("backup");
  await fresh.close();
});
