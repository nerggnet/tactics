import { expect, test } from "@playwright/test";
import { info, openGame, press, waitFor } from "./helpers";

type Effects = { weather: string | null; flakes: number; sand: number; smoke: number; movingTiles: number };

async function fight(page: import("@playwright/test").Page, chapter: string): Promise<Effects> {
  await openGame(page, `chapter=${chapter}`);
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the intro
  await waitFor(page, "prep");
  await press(page, "ArrowUp", "x"); // Fight!
  const battle = (await waitFor(page, "battle", "browse")).battle as unknown as { effects: Effects };
  return battle.effects;
}

test("snow falls in Snowblind Pass, and the sea moves at Low Tide", async ({ page }) => {
  test.setTimeout(60_000);
  const errors = await openGame(page);
  const pass = await fight(page, "hl8");
  expect(pass).toMatchObject({ weather: "snow", sand: 0, smoke: 0 });
  expect(pass.flakes).toBeGreaterThan(200);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/snow.png` });

  const coast = await fight(page, "ch7x");
  expect(coast.weather).toBeNull();
  expect(coast.flakes).toBe(0);
  expect(coast.movingTiles).toBeGreaterThan(20);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/coast.png` });
  expect(errors).toEqual([]);
});

test("chapter intros play over a backdrop of the place, and portraits change expression", async ({ page }) => {
  const errors = await openGame(page, "chapter=ch1");
  const first = await waitFor(page, "dialogue");
  expect(first.dialogue).toMatchObject({ index: 0, speaker: "Bryn", face: "worried", backdrop: "bridge" });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/intro.png` });
  // A finishes the line (if it is still being written), then goes on to the next.
  await press(page, "x");
  if ((await info(page)).dialogue?.index === 0) await press(page, "x");
  expect((await waitFor(page, "dialogue")).dialogue).toMatchObject({ index: 1, speaker: "Aren", face: "neutral" });
  expect(errors).toEqual([]);
});
