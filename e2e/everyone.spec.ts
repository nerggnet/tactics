import { expect, test } from "@playwright/test";
import { info, openGame, press, readSave, startFirstBattle, waitFor } from "./helpers";

test("Options → Colours switches to the colour-blind palette, kept across reloads", async ({ page }) => {
  const errors = await openGame(page);
  await press(page, "ArrowUp", "x"); // Options
  await waitFor(page, "options");
  for (let i = 0; i < 8; i++) await press(page, "ArrowDown"); // Colours
  await press(page, "ArrowRight", "z");
  await waitFor(page, "title");
  const saved = (await readSave(page, "settings")) as { colorBlind?: boolean } | undefined;
  expect(saved?.colorBlind).toBe(true);

  await page.reload();
  await waitFor(page, "title");
  const battle = await startFirstBattle(page);
  expect(battle.battle?.mode).toBe("browse");
  await press(page, "x"); // select Aren: move and attack ranges, with patterns
  await waitFor(page, "battle", "move-select");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/colorblind.png` });
  expect((await info(page)).scene).toBe("battle");
  expect(errors).toEqual([]);
});
