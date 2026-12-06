import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { info, openGame, press, readSave, startFirstBattle, waitFor } from "./helpers";

const consoleOpen = (page: import("@playwright/test").Page) =>
  page.evaluate(() => !document.querySelector(".devconsole")!.classList.contains("hidden"));

test("the console is off by default; once on, a cheated win marks the save", async ({ page }) => {
  await openGame(page);
  await page.keyboard.type(":");
  expect(await consoleOpen(page)).toBe(false);

  // Options → Developer console: On (title: New Game, How to Play, Backup & Restore, Options).
  await press(page, "ArrowUp", "x");
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z");
  await waitFor(page, "title");
  await press(page, "ArrowDown"); // from Options, wrap round to New Game

  await startFirstBattle(page);
  await page.keyboard.type(":");
  expect(await consoleOpen(page)).toBe(true);
  await page.keyboard.type("win");
  await press(page, "Enter", "Escape");
  expect((await info(page)).battle!.outcome).toBe("victory");
  await waitFor(page, "battle", "ended");
  await press(page, "x");
  await waitFor(page, "dialogue");
  await press(page, "Enter");
  const summary = await waitFor(page, "message");
  expect(summary.body).toContain("Cheats were used");
  expect((await readSave(page, "slot1"))?.campaign).toMatchObject({ chapterId: "ch2", cheated: true });
});

test("an error mid-battle saves the battle and shows a message instead of freezing", async ({ page }) => {
  const errors = await openGame(page);
  await press(page, "ArrowUp", "x"); // Options
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z"); // console on
  await waitFor(page, "title");
  await press(page, "ArrowDown");
  await startFirstBattle(page);
  await page.keyboard.type(":");
  await page.keyboard.type("crash");
  await press(page, "Enter", "Escape");
  const shown = await waitFor(page, "message");
  expect(shown.title).toBe("Something went wrong");
  expect(shown.body).toContain("Resume Chapter");
  await press(page, "x");
  await waitFor(page, "title");
  await press(page, "x"); // Resume Chapter is the first option
  await waitFor(page, "battle", "browse");
  expect(errors.filter((e) => !e.includes("test error"))).toEqual([]);
});

test("fire lit from the console spreads through the forest; night fogs the map", async ({ page }) => {
  const errors = await openGame(page);
  await press(page, "ArrowUp", "x"); // Options
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z"); // Developer console: On
  await waitFor(page, "title");
  await press(page, "ArrowDown");
  await startFirstBattle(page);

  // A forest tile with forest beside it, from the chapter's map (tile 2 is forest).
  const map = JSON.parse(readFileSync(new URL("../maps/ch1.json", import.meta.url), "utf8")) as { width: number; layers: { data?: number[] }[] };
  const tiles = map.layers.find((l) => l.data)!.data!;
  const forest = (i: number) => tiles[i] === 2;
  const i = tiles.findIndex((_, k) => forest(k) && (forest(k + 1) || forest(k + map.width)));
  const at = { x: i % map.width, y: Math.floor(i / map.width) };
  await page.keyboard.type(":");
  await page.keyboard.type(`fire ${at.x} ${at.y}`);
  await press(page, "Enter", "Escape");
  expect((await info(page)).battle!.fire).toEqual([at]);

  await press(page, "Enter", "ArrowUp", "x"); // End Turn
  await expect.poll(async () => (await info(page)).battle?.turn, { timeout: 60_000 }).toBe(2);
  const turn2 = (await waitFor(page, "battle", "browse", 60_000)).battle!;
  expect(turn2.fire.length).toBeGreaterThan(1); // it spread to the forest beside it
  expect(turn2.fire).toContainEqual(at);
  expect(turn2.log.some((l) => /The fire spread/.test(l))).toBe(true);

  await page.keyboard.type(":");
  await page.keyboard.type("night on");
  await press(page, "Enter", "Escape");
  expect((await info(page)).battle!.night).toBe(true);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  expect(errors).toEqual([]);
});
