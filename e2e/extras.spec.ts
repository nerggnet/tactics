import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { info, openGame, press, waitFor, writeSave } from "./helpers";

/** A campaign saved by 1.8.0, with Aren and Bryn's support raised to B. */
const save = JSON.parse(readFileSync(new URL("../src/platform/fixtures/v1.8.0/slot2.json", import.meta.url), "utf8")) as {
  campaign: { bonds?: Record<string, unknown> };
};

test("Extras replays support conversations seen in a campaign, plays music and shows who you've met", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await writeSave(page, "slot1", { ...save, campaign: { ...save.campaign, bonds: { ...save.campaign.bonds, "aren+bryn": { points: 20, rank: "B" } } } });
  await page.reload();
  await page.waitForFunction(() => "__tactics" in window);
  await waitFor(page, "title");
  await press(page, "ArrowUp", "ArrowUp", "x"); // Extras
  expect((await waitFor(page, "extras")).extras!.rows).toEqual(["Puzzles", "Supports", "Sound Room", "Gallery", "Credits"]);

  // Supports: the pair at B has seen C and B; pairs never met stay hidden.
  await press(page, "ArrowDown", "x");
  const supports = (await info(page)).extras!;
  expect(supports.rows[0]).toMatch(/^Aren & Bryn\s+C B -$/);
  expect(supports.rows.some((r) => r.includes("???"))).toBe(true);
  await press(page, "x"); // Aren & Bryn
  expect((await info(page)).extras!.rows).toEqual(["Support C", "Support B", "Support A  (not seen yet)"]);
  await press(page, "ArrowDown", "x"); // B
  expect((await waitFor(page, "dialogue")).heading).toBe("Aren & Bryn: support B");
  await press(page, "Enter"); // to the end
  const back = (await waitFor(page, "extras")).extras!;
  expect(back).toMatchObject({ view: "ranks", index: 1 });
  await press(page, "z", "z"); // back to the menu

  // The sound room and the gallery.
  await press(page, "ArrowDown", "x");
  expect((await info(page)).extras!.view).toBe("sound");
  await press(page, "ArrowDown", "x");
  expect((await info(page)).extras!.rows[1]).toMatch(/^> /);
  await press(page, "z", "ArrowDown", "x");
  const gallery = (await info(page)).extras!;
  expect(gallery.view).toBe("gallery");
  expect(gallery.rows[0]).toBe("Aren");
  expect(gallery.heading).toMatch(/Gallery \(\d+\/\d+ met\)/);
  expect(errors).toEqual([]);
});

test("Puzzles: today's and a numbered list; a puzzle shows what the enemy will do, Restart starts it again, Quit and B on Game Over go back to the list", async ({ page }) => {
  const errors = await openGame(page);
  await press(page, "ArrowUp", "ArrowUp", "x"); // Extras
  await waitFor(page, "extras");
  await press(page, "x"); // Puzzles
  const list = (await info(page)).extras!;
  expect(list.view).toBe("puzzles");
  expect(list.heading).toMatch(/Puzzles \(0\/\d+ won\)/);
  expect(list.rows[0]).toMatch(/^Today: Win (this turn|in two turns)$/);
  expect(list.rows[1]).toMatch(/^ ?1\. Win this turn$/);

  // A two-turn puzzle, from the end of the list.
  await press(page, "ArrowUp");
  const last = (await info(page)).extras!.index;
  await press(page, "x");
  const battle = (await waitFor(page, "battle", "browse")).battle!;
  expect(battle.units.filter((u) => u.faction === "player")).toHaveLength(3);
  expect(battle.foresight.length).toBeGreaterThan(0);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-puzzle.png` });

  // Planning a move changes what the enemy will do.
  await press(page, "x");
  await waitFor(page, "battle", "move-select");
  await press(page, "ArrowRight", "ArrowRight", "ArrowRight");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-move.png` });
  await press(page, "z");
  await waitFor(page, "battle", "browse");

  // No Advice in a puzzle; Restart instead.
  await press(page, "Enter");
  const menu = (await waitFor(page, "battle", "map-menu")).battle!.menu!;
  expect(menu).not.toContain("Advice");
  await press(page, ...Array<string>(menu.indexOf("Restart")).fill("ArrowDown"), "x");
  expect((await waitFor(page, "battle", "browse")).battle!.units).toEqual(battle.units);

  // Quit goes back to the list, where the puzzle was.
  await press(page, "Enter");
  await waitFor(page, "battle", "map-menu");
  await press(page, ...Array<string>(menu.indexOf("Quit")).fill("ArrowDown"), "x");
  const back = (await waitFor(page, "extras")).extras!;
  expect(back).toMatchObject({ view: "puzzles", index: last });

  // Lost (a one-turn puzzle with the turn ended): A tries again, B goes back to the list.
  await press(page, "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp"); // the last one-turn puzzle
  await press(page, "x");
  await waitFor(page, "battle", "browse");
  await press(page, "Enter", "ArrowUp", "x"); // End Turn
  expect((await waitFor(page, "battle", "ended")).battle!.outcome).toBe("defeat");
  await press(page, "z");
  expect((await waitFor(page, "extras")).extras!.view).toBe("puzzles");
  expect(errors).toEqual([]);
});
