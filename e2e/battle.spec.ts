import { expect, test } from "@playwright/test";
import { info, openGame, press, readSave, startFirstBattle, waitFor } from "./helpers";

test("plays a turn with the keyboard: select, move, wait", async ({ page }) => {
  const errors = await openGame(page);
  const start = await startFirstBattle(page);
  const aren = start.battle!.units.find((u) => u.id === "aren")!;
  expect(start.battle!.cursor).toEqual(aren.pos); // the cursor starts on the lord
  expect(start.battle!.phase).toBe("player");

  await press(page, "x");
  await waitFor(page, "battle", "move-select");
  await press(page, "ArrowRight", "x");
  await waitFor(page, "battle", "action-menu");
  await press(page, "ArrowUp", "x"); // Wait is the last option
  const after = await waitFor(page, "battle", "browse");
  const moved = after.battle!.units.find((u) => u.id === "aren")!;
  expect(moved).toMatchObject({ pos: { x: aren.pos.x + 1, y: aren.pos.y }, hasActed: true });
  expect(errors).toEqual([]);
});

test("the chapter's slot is saved when a new game starts", async ({ page }) => {
  await openGame(page);
  await startFirstBattle(page);
  await page.reload();
  await waitFor(page, "title");
  await press(page, "x"); // Continue is now the first option
  expect((await info(page)).scene).toBe("slots");
});

test("a Casual game is marked on its save slot", async ({ page }) => {
  await openGame(page);
  await press(page, "x", "x"); // New Game → slot 1
  await waitFor(page, "mode");
  await press(page, "ArrowDown", "x"); // Casual
  await waitFor(page, "dialogue");
  expect((await readSave(page, "slot1"))?.campaign).toMatchObject({ mode: "casual" });
});

test("a Hard game is marked on its save slot", async ({ page }) => {
  await openGame(page);
  await press(page, "x", "x"); // New Game → slot 1
  await waitFor(page, "mode");
  await press(page, "ArrowDown", "ArrowDown", "x"); // Hard
  await waitFor(page, "dialogue");
  expect((await readSave(page, "slot1"))?.campaign).toMatchObject({ mode: "hard" });
});

test("Options from the map menu returns to the battle when Back is chosen", async ({ page }) => {
  const errors = await openGame(page);
  await startFirstBattle(page);
  await press(page, "Enter", "ArrowDown", "ArrowDown", "x"); // map menu: Objective, Suspend, Options
  await waitFor(page, "options");
  await press(page, "ArrowUp", "x"); // Back is the last row
  await waitFor(page, "battle", "map-menu");
  await press(page, "z"); // close the map menu
  const before = (await waitFor(page, "battle", "browse")).battle!.cursor;
  await press(page, "ArrowRight");
  expect((await info(page)).battle!.cursor).toEqual({ x: before.x + 1, y: before.y });
  expect(errors).toEqual([]);
});
