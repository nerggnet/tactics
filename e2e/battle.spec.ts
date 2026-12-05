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
  await press(page, "x"); // Wait is the first option (no target in reach)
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

test("Casual mode can rewind to the start of an earlier turn", async ({ page }) => {
  const errors = await openGame(page);
  await press(page, "x", "x"); // New Game → slot 1
  await waitFor(page, "mode");
  await press(page, "ArrowDown", "x"); // Casual
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the intro
  await waitFor(page, "prep");
  await press(page, "ArrowUp", "x"); // Fight!
  const start = (await waitFor(page, "battle", "browse")).battle!;

  // Nothing to go back to yet.
  await press(page, "Enter");
  expect((await waitFor(page, "battle", "map-menu")).battle!.menu).toEqual(["Objective", "Suspend", "Options", "End Turn"]);
  await press(page, "ArrowUp", "x"); // End Turn
  await expect.poll(async () => (await info(page)).battle?.turn, { timeout: 60_000 }).toBe(2);
  await waitFor(page, "battle", "browse", 60_000);

  await press(page, "Enter");
  expect((await waitFor(page, "battle", "map-menu")).battle!.menu).toEqual(["Objective", "Rewind", "Suspend", "Options", "End Turn"]);
  await press(page, "ArrowDown", "x");
  expect((await waitFor(page, "battle", "rewind-menu")).battle!.menu).toEqual(["Turn 1"]);
  await press(page, "x");
  const back = (await waitFor(page, "battle", "browse")).battle!;
  expect(back.turn).toBe(1);
  expect(back.units).toEqual(start.units);
  expect(errors).toEqual([]);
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

test("the Item menu: discarding an item removes it, and B backs out step by step", async ({ page }) => {
  const errors = await openGame(page);
  const start = await startFirstBattle(page);
  const before = start.battle!.units.find((u) => u.id === "aren")!.items;
  await press(page, "x", "x"); // select Aren, stay where he is
  const menu = (await waitFor(page, "battle", "action-menu")).battle!.menu!;
  // Walk down to "Item".
  for (let i = 0; i < menu.indexOf("Item"); i++) await press(page, "ArrowDown");
  await press(page, "x");
  const items = await waitFor(page, "battle", "item-menu");
  expect(items.battle!.menu!.length).toBe(before.length);
  await press(page, "ArrowUp", "x"); // the last item
  const actions = (await waitFor(page, "battle", "item-action")).battle!.menu!;
  expect(actions).toContain("Discard");
  await press(page, "z"); // B: back to the item list
  await waitFor(page, "battle", "item-menu");
  await press(page, "ArrowUp", "x");
  await waitFor(page, "battle", "item-action");
  for (let i = 0; i < actions.indexOf("Discard"); i++) await press(page, "ArrowDown");
  await press(page, "x");
  await waitFor(page, "battle", "item-menu"); // back to the (shorter) list
  const after = (await info(page)).battle!.units.find((u) => u.id === "aren")!.items;
  expect(after).toEqual(before.slice(0, -1));
  await press(page, "z"); // B: back to the action menu
  await waitFor(page, "battle", "action-menu");
  expect(errors).toEqual([]);
});
