import { expect, test, type Page } from "@playwright/test";
import { info, openGame, press, readSave, startFirstBattle, waitFor } from "./helpers";

async function consoleOn(page: Page): Promise<void> {
  await press(page, "ArrowUp", "x"); // Options
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z");
  await waitFor(page, "title");
  await press(page, "ArrowDown"); // from Options, wrap round to New Game
}

async function win(page: Page): Promise<void> {
  await page.keyboard.type(":");
  await page.keyboard.type("win");
  await press(page, "Enter", "Escape");
  await waitFor(page, "battle", "ended");
  await press(page, "x");
}

test("after a chapter the world map offers the next chapter and a skirmish, which returns to the map", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await consoleOn(page);
  await startFirstBattle(page);
  await win(page);
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the outro
  await waitFor(page, "message");
  await press(page, "x"); // the summary
  const map = (await waitFor(page, "world")).world!;
  expect(map.choices).toEqual(["chapter:ch2", "skirmish:ch1"]);
  expect(map.heading).toBe("Chapter 2: The Old Fort");
  const saved = (await readSave(page, "slot1")) as unknown as { campaign: { skirmishes: Array<{ at: string }> } };
  expect(saved.campaign.skirmishes.map((s) => s.at)).toEqual(["ch1"]);

  // The skirmish: its own preparations, then a battle on the Border Bridge.
  await press(page, "ArrowRight");
  expect((await info(page)).world!.heading).toBe("Skirmish at Border Bridge");
  await press(page, "x");
  await waitFor(page, "prep");
  await press(page, "ArrowUp", "x"); // Fight!
  const battle = (await waitFor(page, "battle", "browse")).battle!;
  expect(battle.hint).toBeNull(); // no chapter tips in a skirmish
  expect((await info(page)).chapterId).toBe("ch2"); // the campaign still heads for chapter 2
  await win(page);
  expect((await waitFor(page, "message")).title).toBe("Skirmish at Border Bridge: won");
  await press(page, "x");
  expect((await waitFor(page, "world")).world!.choices).toEqual(["chapter:ch2"]);

  // On to chapter 2.
  await press(page, "x");
  await waitFor(page, "dialogue");
  expect((await info(page)).chapterId).toBe("ch2");
  expect(errors).toEqual([]);
});

test("Continue opens the world map once a chapter has been won", async ({ page }) => {
  test.setTimeout(90_000);
  await openGame(page);
  await consoleOn(page);
  await startFirstBattle(page);
  await win(page);
  await waitFor(page, "dialogue");
  await press(page, "Enter");
  await waitFor(page, "message");
  await page.reload();
  await page.waitForFunction(() => "__tactics" in window);
  await waitFor(page, "title");
  await press(page, "x", "x"); // Continue → slot 1
  expect((await waitFor(page, "world")).world!.heading).toBe("Chapter 2: The Old Fort");
});
