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
  test.setTimeout(90_000);
  const errors = await openGame(page);
  const hp = await brigandNextToAren(page);
  await attack(page);
  await expect.poll(async () => (await info(page)).battle?.battleScreen, { timeout: 20_000 }).toBe(true);
  const after = await waitFor(page, "battle", "browse", 45_000);
  expect(after.battle!.battleScreen).toBe(false);
  const brigand = after.battle!.units.find((u) => u.id === "enemy_brigand1");
  expect(brigand === undefined || brigand.hp < hp).toBe(true); // hurt or defeated
  expect(errors).toEqual([]);
});

test("A skips to the end of a fight on the battle screen", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await brigandNextToAren(page);
  await attack(page);
  await expect.poll(async () => (await info(page)).battle?.battleScreen, { timeout: 20_000 }).toBe(true);
  const skipped = Date.now();
  await press(page, "x");
  // The fight jumps to its end; only the EXP bar and the fade-out remain.
  await waitFor(page, "battle", "browse", 45_000);
  expect(Date.now() - skipped).toBeLessThan(30_000);
  expect(errors).toEqual([]);
});

test("a tap skips to the end of a fight too (phones)", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await brigandNextToAren(page);
  await attack(page);
  await expect.poll(async () => (await info(page)).battle?.battleScreen, { timeout: 20_000 }).toBe(true);
  const skipped = Date.now();
  await page.locator("canvas").first().click({ position: { x: 480, y: 200 } });
  await waitFor(page, "battle", "browse", 45_000);
  expect(Date.now() - skipped).toBeLessThan(30_000);
  expect(errors).toEqual([]);
});

test("a Mentor Crest on a class with two promotions asks which, describing each", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await brigandNextToAren(page); // (turns the console on)
  const cmd = async (c: string) => {
    await page.keyboard.type(":");
    await page.keyboard.type(c);
    await press(page, "Enter", "Escape");
  };
  await cmd("set bryn level 10");
  await cmd("give bryn master_seal");
  // The cursor to Bryn, then select her and stay put.
  const start = (await info(page)).battle!;
  const bryn = start.units.find((u) => u.id === "bryn")!;
  const dx = bryn.pos.x - start.cursor.x;
  const dy = bryn.pos.y - start.cursor.y;
  for (let i = 0; i < Math.abs(dx); i++) await press(page, dx > 0 ? "ArrowRight" : "ArrowLeft");
  for (let i = 0; i < Math.abs(dy); i++) await press(page, dy > 0 ? "ArrowDown" : "ArrowUp");
  await press(page, "x", "x");
  const menu = (await waitFor(page, "battle", "action-menu")).battle!.menu!;
  for (let i = 0; i < menu.indexOf("Item"); i++) await press(page, "ArrowDown");
  await press(page, "x");
  const items = (await waitFor(page, "battle", "item-menu")).battle!.menu!;
  for (let i = 0; i < items.findIndex((m) => m.includes("Mentor Crest")); i++) await press(page, "ArrowDown");
  await press(page, "x");
  await waitFor(page, "battle", "item-action");
  await press(page, "x"); // Use
  const choice = (await waitFor(page, "battle", "promote-menu")).battle!;
  expect(choice.menu).toEqual(["Paladin", "Great Knight"]);
  expect(choice.hint).toMatch(/^Paladin: Sword, Lance, Mov 8\. Charge: /);
  await press(page, "ArrowDown");
  expect((await info(page)).battle!.hint).toMatch(/^Great Knight: Sword, Lance, Axe, Mov 7\. Bulwark: /);
  await press(page, "x");
  await expect.poll(async () => (await info(page)).battle?.units.find((u) => u.id === "bryn")?.classId, { timeout: 20_000 }).toBe("great_knight");
  await waitFor(page, "battle", "browse", 45_000);
  expect(errors).toEqual([]);
});

test("a promotion plays its ceremony, then the battle goes on", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await brigandNextToAren(page); // (turns the console on)
  const cmd = async (c: string) => {
    await page.keyboard.type(":");
    await page.keyboard.type(c);
    await press(page, "Enter", "Escape");
  };
  await cmd("set aren level 10");
  await cmd("give aren master_seal");
  await press(page, "x", "x");
  const menu = (await waitFor(page, "battle", "action-menu")).battle!.menu!;
  for (let i = 0; i < menu.indexOf("Item"); i++) await press(page, "ArrowDown");
  await press(page, "x");
  const items = (await waitFor(page, "battle", "item-menu")).battle!.menu!;
  for (let i = 0; i < items.findIndex((m) => m.includes("Mentor Crest")); i++) await press(page, "ArrowDown");
  await press(page, "x");
  await waitFor(page, "battle", "item-action");
  await press(page, "x"); // Use
  await expect.poll(async () => (await info(page)).battle?.battleScreen, { timeout: 20_000 }).toBe(true);
  await waitFor(page, "battle", "browse", 45_000);
  expect(errors).toEqual([]);
});
