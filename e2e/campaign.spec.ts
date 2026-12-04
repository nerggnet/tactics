// The whole campaign, start to finish, on both roads: every chapter's intro, preparations,
// battle (won through the console), outro, summary and world map, through the ending to The
// End. Slow (a few minutes), but it is the only test that walks every step of the story.
import { expect, test, type Page } from "@playwright/test";
import { info, openGame, press, waitFor } from "./helpers";

async function consoleOn(page: Page): Promise<void> {
  await press(page, "ArrowUp", "x"); // Options
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z");
  await waitFor(page, "title");
  await press(page, "ArrowDown"); // from Options, wrap round to New Game
}

/**
 * Plays from a new Classic game to The End. At the world map it marches to the first of
 * `prefer` on offer (side chapters too), else on along the road. Returns the chapters fought.
 */
async function playThrough(page: Page, prefer: readonly string[]): Promise<{ chapters: string[]; ending: string }> {
  await press(page, "x"); // New Game
  await waitFor(page, "slots");
  await press(page, "x"); // slot 1
  await waitFor(page, "mode");
  await press(page, "x"); // Classic
  const chapters: string[] = [];
  for (let step = 0; step < 600; step++) {
    const i = await info(page);
    switch (i.scene) {
      case "dialogue":
        await press(page, "Enter"); // skip the scene
        break;
      case "prep":
        await press(page, "ArrowUp", "x"); // Fight!
        await waitFor(page, "battle", "browse");
        break;
      case "battle":
        if (i.battle!.mode === "browse") {
          chapters.push(i.chapterId!);
          await page.keyboard.type(":");
          await page.keyboard.type("win");
          await press(page, "Enter", "Escape");
          await waitFor(page, "battle", "ended");
          await press(page, "x");
        } else if (i.battle!.mode === "ended") await press(page, "x");
        else await page.waitForTimeout(100);
        break;
      case "message":
        if (i.title === "The End") return { chapters, ending: i.body ?? "" };
        await press(page, "x");
        break;
      case "world": {
        const choices = i.world!.choices;
        const target = Math.max(0, choices.findIndex((c) => prefer.some((p) => c === `chapter:${p}`)));
        for (let k = i.world!.index; k !== target; k = (k + 1) % choices.length) await press(page, "ArrowRight");
        await press(page, "x");
        break;
      }
      default:
        await page.waitForTimeout(100);
    }
  }
  throw new Error(`The campaign didn't end; fought ${chapters.join(", ")}`);
}

test("the coast road, start to finish, with the side chapter it opens", async ({ page }) => {
  test.setTimeout(600_000);
  const errors = await openGame(page);
  await consoleOn(page);
  // Won at once, chapter 7 burns no village: Low Tide opens.
  const { chapters, ending } = await playThrough(page, ["ch7x"]);
  expect(chapters).toEqual(["ch1", "ch2", "ch3", "ch4", "ch5", "ch6", "ch7", "ch7x", "ch8", "ch9", "ch10", "ch11", "ch12", "ch13"]);
  expect(ending).toBeTruthy();
  expect(errors).toEqual([]);
});

test("the mountain road, start to finish", async ({ page }) => {
  test.setTimeout(600_000);
  const errors = await openGame(page);
  await consoleOn(page);
  const { chapters } = await playThrough(page, ["hl7"]);
  expect(chapters).toEqual(["ch1", "ch2", "ch3", "ch4", "ch5", "ch6", "hl7", "hl8", "hl9", "hl10", "ch11", "ch12", "ch13"]);
  expect(errors).toEqual([]);
});
