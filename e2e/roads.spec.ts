import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { info, openGame, press, readSave, waitFor, writeSave } from "./helpers";

/** A campaign saved by 1.5.0 right after chapter 6, before the road forked. */
const atTheFork = JSON.parse(readFileSync(new URL("../src/platform/fixtures/v1.5.0/slot1.json", import.meta.url), "utf8")) as {
  campaign: { chapterId: string; completed: string[] };
};

async function consoleOn(page: Page): Promise<void> {
  await press(page, "ArrowUp", "x"); // Options
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z");
  await waitFor(page, "title");
}

async function command(page: Page, text: string): Promise<void> {
  await page.keyboard.type(":");
  await page.keyboard.type(text);
  await press(page, "Enter", "Escape");
}

test("after chapter 6 the world map offers two roads; the mountain road goes on to its own chapters", async ({ page }) => {
  test.setTimeout(90_000);
  expect(atTheFork.campaign).toMatchObject({ chapterId: "ch7" });
  expect(atTheFork.campaign.completed.at(-1)).toBe("ch6");
  const errors = await openGame(page);
  await consoleOn(page);
  await writeSave(page, "slot1", atTheFork);
  await page.reload();
  await page.waitForFunction(() => "__tactics" in window);
  await waitFor(page, "title");
  await press(page, "x", "x"); // Continue → slot 1

  const map = (await waitFor(page, "world")).world!;
  expect(map.choices.slice(0, 2)).toEqual(["chapter:ch7", "chapter:hl7"]);
  expect(map.heading).toBe("Chapter 7: The Ashen Coast");
  await press(page, "ArrowRight");
  expect((await info(page)).world!.heading).toBe("Chapter 7: Wolfspine Abbey");
  await press(page, "x");
  await waitFor(page, "dialogue");
  expect((await info(page)).chapterId).toBe("hl7");
  await press(page, "Enter"); // skip the intro
  await waitFor(page, "prep");
  await press(page, "ArrowUp", "x"); // Fight!
  await waitFor(page, "battle", "browse");

  await command(page, "win");
  await waitFor(page, "battle", "ended");
  await press(page, "x");
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the outro
  await waitFor(page, "message");
  await press(page, "x");
  expect((await waitFor(page, "world")).world!.choices[0]).toBe("chapter:hl8");
  const saved = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: string; completed: string[] } };
  expect(saved.campaign.chapterId).toBe("hl8");
  expect(saved.campaign.completed.at(-1)).toBe("hl7");
  expect(errors).toEqual([]);
});

test("in the Deepway a unit on an exit tile can Escape, leaving the battle to the rest", async ({ page }) => {
  test.setTimeout(90_000);
  await openGame(page);
  await consoleOn(page);
  const errors = await openGame(page, "chapter=hl9");
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the intro
  await waitFor(page, "prep");
  await press(page, "ArrowUp", "x"); // Fight!
  const start = (await waitFor(page, "battle", "browse")).battle!;
  const aren = start.units.find((u) => u.id === "aren")!;
  expect(start.cursor).toEqual(aren.pos);

  // Put Aren next to the exit, walk the cursor over and move him onto it.
  await command(page, "move aren 21 6");
  for (let x = aren.pos.x; x < 21; x++) await press(page, "ArrowRight");
  for (let y = aren.pos.y; y < 6; y++) await press(page, "ArrowDown");
  await press(page, "x");
  await waitFor(page, "battle", "move-select");
  await press(page, "ArrowRight", "x");
  const menu = (await waitFor(page, "battle", "action-menu")).battle!.menu!;
  expect(menu[0]).toBe("Escape");
  await press(page, "x");
  const after = (await waitFor(page, "battle", "browse")).battle!;
  expect(after.units.some((u) => u.id === "aren")).toBe(false);
  expect(after.outcome).toBe("ongoing"); // the rest of the army is still inside
  expect(errors).toEqual([]);
});

test("in the Charcoal Road Hanne walks toward the road by herself in the ally phase, where it is safe", async ({ page }) => {
  test.setTimeout(120_000);
  await openGame(page);
  await consoleOn(page);
  const errors = await openGame(page, "chapter=ch4x");
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the intro
  await waitFor(page, "prep");
  await press(page, "ArrowUp", "x"); // Fight!
  const start = (await waitFor(page, "battle", "browse")).battle!;
  const hanne = start.units.find((u) => u.id === "ally_hanne")!;
  expect(hanne).toMatchObject({ name: "Hanne", faction: "ally" });
  await press(page, "x"); // the escort tip
  // With enemies all round she waits; clear them and she sets off.
  await command(page, "kill enemies");
  await press(page, "Enter");
  expect((await waitFor(page, "battle", "map-menu")).battle!.menu!.at(-1)).toBe("End Turn");
  await press(page, "ArrowUp", "x"); // End Turn
  await expect.poll(async () => (await info(page)).battle?.turn, { timeout: 60_000 }).toBe(2);
  const after = (await waitFor(page, "battle", "browse", 60_000)).battle!;
  const moved = after.units.find((u) => u.id === "ally_hanne");
  expect(after.outcome).toBe("ongoing");
  expect(moved && moved.pos.x > hanne.pos.x).toBe(true); // on her way east
  expect(errors).toEqual([]);
});

test("Snowblind Pass hisses with snow under the music", async ({ page }) => {
  const errors = await openGame(page, "chapter=hl8");
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the intro
  await waitFor(page, "prep");
  await press(page, "ArrowUp", "x"); // Fight!
  expect((await waitFor(page, "battle", "browse")).battle!.ambience).toBe("snow");
  expect(errors).toEqual([]);
});

const SHADOW_SIDES = [["rs2x", "The Ice Road"], ["rs3x", "The Lost Lanterns"], ["rs5x", "Corra's Choice"], ["rs6x", "The Old Path"]] as const;
const PREQUEL = [["bt1", "The Northwatch"], ["bt2", "A Scholar on the Road"], ["bt3", "Snow on the Wolfspine"], ["bt4", "The Queen's Fever"], ["bt5", "The Pale Altar"], ["bt6", "Before the Throne"]] as const;
for (const [id, title] of [...SHADOW_SIDES, ...PREQUEL]) {
  test(`${title} (${id}) starts`, async ({ page }) => {
    const errors = await openGame(page, `chapter=${id}`);
    expect((await waitFor(page, "dialogue")).dialogue).toBeDefined();
    await press(page, "Enter"); // skip the intro
    await waitFor(page, "prep");
    await press(page, "ArrowUp", "x"); // Fight!
    const battle = (await waitFor(page, "battle", "browse")).battle!;
    expect(battle.units.some((u) => u.faction === "enemy")).toBe(true);
    expect(errors).toEqual([]);
  });
}

