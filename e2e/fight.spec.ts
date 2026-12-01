import { expect, test, type Page } from "@playwright/test";
import { info, openGame, press, startFirstBattle, waitFor } from "./helpers";

/** Turns the console on (Options), starts chapter 1 and puts a brigand next to Aren. */
async function brigandNextToAren(page: Page) {
  await press(page, "ArrowUp", "x"); // Options
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z"); // console on
  await waitFor(page, "title");
  await press(page, "ArrowDown");
  const start = await startFirstBattle(page);
  const aren = start.battle!.units.find((u) => u.id === "aren")!;
  await page.keyboard.type(":");
  await page.keyboard.type(`move enemy_brigand1 ${aren.pos.x + 1} ${aren.pos.y}`);
  await press(page, "Enter", "Escape");
  return start.battle!.units.find((u) => u.id === "enemy_brigand1")!.hp;
}

/** Aren attacks the unit next to him. */
async function attack(page: Page) {
  await press(page, "x", "x"); // select Aren, stay
  const menu = (await waitFor(page, "battle", "action-menu")).battle!.menu!;
  for (let i = 0; i < menu.indexOf("Attack"); i++) await press(page, "ArrowDown");
  await press(page, "x");
  await waitFor(page, "battle", "target-select");
  await press(page, "x");
}

test("a fight plays on the battle screen, then the map shows the result", async ({ page }) => {
  // CI machines draw slowly, and the game advances at most 100 ms per frame, so a fight can
  // take far longer there than its few seconds.
  test.setTimeout(180_000);
  const errors = await openGame(page);
  const hp = await brigandNextToAren(page);
  await attack(page);
  await expect.poll(async () => (await info(page)).battle?.battleScreen, { timeout: 20_000 }).toBe(true);
  const after = await waitFor(page, "battle", "browse", 150_000);
  expect(after.battle!.battleScreen).toBe(false);
  const brigand = after.battle!.units.find((u) => u.id === "enemy_brigand1");
  expect(brigand === undefined || brigand.hp < hp).toBe(true); // hurt or defeated
  expect(errors).toEqual([]);
});

test("A skips to the end of a fight on the battle screen", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = await openGame(page);
  await brigandNextToAren(page);
  await attack(page);
  await expect.poll(async () => (await info(page)).battle?.battleScreen, { timeout: 20_000 }).toBe(true);
  const skipped = Date.now();
  await press(page, "x");
  // The fight jumps to its end; only the EXP bar and the fade-out remain.
  await waitFor(page, "battle", "browse", 150_000);
  expect(Date.now() - skipped).toBeLessThan(60_000);
  expect(errors).toEqual([]);
});
