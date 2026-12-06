import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { info, openGame, press, readSave, waitFor, writeSave } from "./helpers";

/** A 2.0.0 campaign, made finished (the slot of someone who has seen the ending). */
const save = JSON.parse(readFileSync(new URL("../src/platform/fixtures/v2.0.0/slot1.json", import.meta.url), "utf8")) as {
  campaign: { chapterId: string | null; completed: string[] };
};
const finished = { ...save, campaign: { ...save.campaign, chapterId: null } };

async function consoleOn(page: Page): Promise<void> {
  await press(page, "ArrowUp", "x"); // Options
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z");
  await waitFor(page, "title");
}

async function continueSlot1(page: Page): Promise<void> {
  await page.reload();
  await page.waitForFunction(() => "__tactics" in window);
  await waitFor(page, "title");
  await press(page, "x", "x"); // Continue → slot 1
}

test("a finished campaign replays a chapter for a better rank, and keeps nothing else", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await consoleOn(page);
  await writeSave(page, "slot1", finished);
  await continueSlot1(page);
  const menu = (await waitFor(page, "finished")).finished!;
  expect(menu.rows).toEqual(["The Regent's Shadow", "The Trials", "Today's Trial", "Replay a chapter", "New Game+", "Back"]);
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "x"); // Replay a chapter
  const list = (await info(page)).finished!;
  expect(list.view).toBe("chapters");
  expect(list.rows[0]).toMatch(/^1\. Border Bridge/);
  await press(page, "x"); // chapter 1
  expect((await waitFor(page, "prep")).prep).toBeDefined();
  await press(page, "ArrowUp", "x"); // Fight!
  await waitFor(page, "battle", "browse");
  await page.keyboard.type(":");
  await page.keyboard.type("win");
  await press(page, "Enter", "Escape");
  await waitFor(page, "battle", "ended");
  await press(page, "x");
  const result = await waitFor(page, "message");
  expect(result.title).toBe("Chapter 1: Border Bridge: replayed");
  expect(result.body).toMatch(/Rank [SABCD]/);
  await press(page, "x");
  expect((await waitFor(page, "finished")).finished!.rows[0]).toMatch(/best [SABCD]$/);
  const kept = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: null; bestRanks: Record<string, string>; completed: string[] } };
  expect(kept.campaign.chapterId).toBeNull();
  expect(Object.keys(kept.campaign.bestRanks)).toEqual(["ch1"]);
  expect(kept.campaign.completed).toEqual(save.campaign.completed);
  expect(errors).toEqual([]);
});

test("New Game+ starts again from chapter 1, with stronger enemies", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await writeSave(page, "slot1", finished);
  await continueSlot1(page);
  await waitFor(page, "finished");
  await press(page, "ArrowUp", "ArrowUp", "x"); // New Game+ (second from the bottom)
  await waitFor(page, "mode");
  await press(page, "x"); // Classic
  await waitFor(page, "dialogue");
  const started = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: string; plus: number; completed: string[] } };
  expect(started.campaign).toMatchObject({ chapterId: "ch1", plus: 1, completed: [] });
  expect(errors).toEqual([]);
});

test("Frugal hides the shop and the Armory; an Ironman campaign lost stays lost", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await consoleOn(page);
  await press(page, "ArrowDown", "x"); // from Options to New Game
  await waitFor(page, "slots");
  await press(page, "x"); // slot 1
  await waitFor(page, "mode");
  await press(page, "ArrowUp", "x", "ArrowUp", "x"); // Frugal on, Ironman on
  expect(((await info(page)) as { mode?: { options: string[] } }).mode!.options.slice(3)).toEqual(["Ironman: on", "Frugal: on"]);
  await press(page, "ArrowUp", "ArrowUp", "ArrowUp", "x"); // Classic
  await waitFor(page, "dialogue");
  await press(page, "Enter");
  expect((await waitFor(page, "prep")).prep!.menu).toEqual(["Pick Units", "Items", "Supports", "Fight!"]);
  await press(page, "ArrowUp", "x"); // Fight!
  await waitFor(page, "battle", "browse");
  await page.keyboard.type(":");
  await page.keyboard.type("kill aren");
  await press(page, "Enter", "Escape");
  await waitFor(page, "battle", "ended");
  await press(page, "x");
  expect((await waitFor(page, "message")).title).toBe("The campaign is lost");
  const saved = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: null; lost: string; rules: unknown } };
  expect(saved.campaign).toMatchObject({ chapterId: null, lost: "ch1", rules: { ironman: true, frugal: true } });
  await continueSlot1(page);
  expect((await waitFor(page, "message")).title).toBe("Campaign lost");
  expect(errors).toEqual([]);
});

test("The Regent's Shadow goes on from a finished campaign, with the army as it ended", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await writeSave(page, "slot1", finished);
  await continueSlot1(page);
  await waitFor(page, "finished");
  await press(page, "x"); // The Regent's Shadow
  const intro = (await waitFor(page, "dialogue")).dialogue!;
  expect(intro.backdrop).toBe("mountains");
  const started = (await readSave(page, "slot1")) as unknown as { campaign: { chapterId: string; sequel: boolean; completed: string[]; roster: unknown[] } };
  expect(started.campaign).toMatchObject({ chapterId: "rs1", sequel: true });
  expect(started.campaign.completed).toEqual(save.campaign.completed);
  expect(started.campaign.roster.length).toBe((save.campaign as unknown as { roster: unknown[] }).roster.length);
  await press(page, "Enter"); // skip the intro
  const prep = await waitFor(page, "prep");
  expect(prep.prep).toBeDefined();
  expect(errors).toEqual([]);
});

test("The Trials: a squad climbs a floor, the run is saved, and ending it keeps the best floor", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await consoleOn(page);
  await writeSave(page, "slot1", finished);
  await continueSlot1(page);
  await waitFor(page, "finished");
  await press(page, "ArrowDown", "x"); // The Trials
  const prep = (await waitFor(page, "prep")).prep!;
  expect(prep.gold).toBe(500);
  await press(page, "ArrowUp", "x"); // Fight! (the squad as offered)
  const battle = (await waitFor(page, "battle", "browse")).battle!;
  expect(battle.units.filter((u) => u.faction === "player").length).toBeLessThanOrEqual(6);
  await page.keyboard.type(":");
  await page.keyboard.type("win");
  await press(page, "Enter", "Escape");
  await waitFor(page, "battle", "ended");
  await press(page, "x");
  expect((await waitFor(page, "message")).title).toBe("Floor 1 cleared");
  await press(page, "x");
  const menu = (await waitFor(page, "finished")).finished!;
  expect(menu.rows).toContain("The Trials: floor 2");
  type Saved = { campaign: { roster: unknown[]; trials?: { run?: { floor: number; roster: unknown[] }; best?: number } } };
  const saved = (await readSave(page, "slot1")) as unknown as Saved;
  expect(saved.campaign.trials?.run?.floor).toBe(2);
  expect(saved.campaign.roster.length).toBe((save.campaign as unknown as { roster: unknown[] }).roster.length);

  expect(menu.index).toBe(1); // back on The Trials, to go on
  await press(page, "ArrowDown", "x"); // End the Trials run
  const after = (await waitFor(page, "finished")).finished!;
  expect(after.rows).toContain("Today's Trial");
  const ended = (await readSave(page, "slot1")) as unknown as Saved;
  expect(ended.campaign.trials).toEqual({ best: 1 });
  expect(errors).toEqual([]);
});

test("Before the Throne opens in Extras once a campaign is finished, and starts in a slot of its own", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await writeSave(page, "slot1", finished);
  await page.reload();
  await page.waitForFunction(() => "__tactics" in window);
  await waitFor(page, "title");
  await press(page, "ArrowUp", "ArrowUp", "x"); // Extras
  expect((await waitFor(page, "extras")).extras!.rows).toEqual(["Puzzles", "Supports", "Sound Room", "Gallery", "Credits", "Before the Throne", "The Serpent Seal"]);
  await press(page, "ArrowUp", "ArrowUp", "x"); // Before the Throne, just above The Serpent Seal
  await waitFor(page, "slots");
  await press(page, "ArrowDown", "x"); // slot 2 (empty)
  await waitFor(page, "mode");
  await press(page, "x"); // Classic
  const intro = (await waitFor(page, "dialogue")).dialogue!;
  expect(intro.speaker).toBe("Tobin"); // the Northwatch's first chapter
  const started = (await readSave(page, "slot2")) as unknown as { campaign: { chapterId: string; prequel: boolean; roster: Array<{ id: string }> } };
  expect(started.campaign).toMatchObject({ chapterId: "bt1", prequel: true });
  await press(page, "Enter"); // skip the intro
  const prep = (await waitFor(page, "prep")).prep!;
  expect(Object.keys(prep.inventories)).toContain("ansa");
  expect(errors).toEqual([]);
});


test("The Serpent Seal opens in Extras once a campaign is finished: Caius leads, in a slot of his own", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openGame(page);
  await writeSave(page, "slot1", finished);
  await page.reload();
  await page.waitForFunction(() => "__tactics" in window);
  await waitFor(page, "title");
  await press(page, "ArrowUp", "ArrowUp", "x"); // Extras
  await waitFor(page, "extras");
  await press(page, "ArrowUp", "x"); // The Serpent Seal, the last of the extras
  await waitFor(page, "slots");
  await press(page, "ArrowDown", "x"); // slot 2 (empty)
  await waitFor(page, "mode");
  await press(page, "x"); // Classic
  const intro = (await waitFor(page, "dialogue")).dialogue!;
  expect(intro.speaker).toBe("Herald");
  const started = (await readSave(page, "slot2")) as unknown as { campaign: { chapterId: string; seal: boolean } };
  expect(started.campaign).toMatchObject({ chapterId: "ss1", seal: true });
  await press(page, "Enter"); // skip the intro
  const prep = (await waitFor(page, "prep")).prep!;
  expect(Object.keys(prep.inventories)).toEqual(expect.arrayContaining(["caius", "maelis", "doran", "hessa", "ilka"]));
  expect(errors).toEqual([]);
});
