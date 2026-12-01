import { expect, test } from "@playwright/test";
import { info, openGame, press, readSave, startFirstBattle, waitFor } from "./helpers";

const consoleOpen = (page: import("@playwright/test").Page) =>
  page.evaluate(() => !document.querySelector(".devconsole")!.classList.contains("hidden"));

test("the console is off by default; once on, a cheated win marks the save", async ({ page }) => {
  await openGame(page);
  await page.keyboard.type(":");
  expect(await consoleOpen(page)).toBe(false);

  // Options → Developer console: On (title: New Game, How to Play, Backup & Restore, Options).
  await press(page, "ArrowUp", "z");
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "x");
  await waitFor(page, "title");
  await press(page, "ArrowDown"); // from Options, wrap round to New Game

  await startFirstBattle(page);
  await page.keyboard.type(":");
  expect(await consoleOpen(page)).toBe(true);
  await page.keyboard.type("win");
  await press(page, "Enter", "Escape");
  expect((await info(page)).battle!.outcome).toBe("victory");
  await waitFor(page, "battle", "ended");
  await press(page, "z");
  await waitFor(page, "dialogue");
  await press(page, "Space");
  const summary = await waitFor(page, "message");
  expect(summary.body).toContain("Cheats were used");
  expect((await readSave(page, "slot1"))?.campaign).toMatchObject({ chapterId: "ch2", cheated: true });
});
