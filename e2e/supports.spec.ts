import { expect, test } from "@playwright/test";
import { info, openGame, press, readSave, waitFor, writeSave } from "./helpers";

test("a support conversation in preparations raises the pair's rank, and is saved", async ({ page }) => {
  const errors = await openGame(page);
  await press(page, "x", "x"); // New Game → slot 1
  await waitFor(page, "mode");
  await press(page, "x"); // Classic
  await waitFor(page, "dialogue");

  // Aren and Bryn have earned enough for C.
  const save = (await readSave(page, "slot1")) as { campaign: Record<string, unknown> };
  await writeSave(page, "slot1", { ...save, campaign: { ...save.campaign, bonds: { "aren+bryn": { points: 8 } } } });
  await page.reload();
  await page.waitForFunction(() => "__tactics" in window);
  await waitFor(page, "title");
  await press(page, "x", "x"); // Continue → slot 1
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the intro
  const prep = (await waitFor(page, "prep")).prep!;
  expect(prep.menu).toEqual(["Pick Units", "Items", "Armory", "Shop", "Supports (new)", "Fight!"]);

  await press(page, "ArrowUp", "ArrowUp", "x"); // Supports
  // Every pair with both in the army is listed; Ilse and Tove haven't earned anything yet.
  const list = (await info(page)).prep!;
  expect(list.view).toBe("supports");
  expect(list.rows).toEqual([expect.stringMatching(/^Aren & Bryn\s+-\s+Ready for C$/), expect.stringMatching(/^Ilse & Tove\s+-\s+0\/8$/)]);
  await press(page, "x");
  expect((await waitFor(page, "dialogue")).heading).toBe("Aren & Bryn: support C");
  await press(page, "Enter"); // to the end of the conversation

  // Back on the list, with the new rank, saved at once.
  const after = (await waitFor(page, "prep")).prep!;
  expect(after.view).toBe("supports");
  expect(after.rows[0]).toMatch(/^Aren & Bryn\s+C\s+8\/20$/);
  expect(((await readSave(page, "slot1")) as unknown as { campaign: { bonds: unknown } }).campaign.bonds).toEqual({ "aren+bryn": { points: 8, rank: "C" } });
  await press(page, "z");
  expect((await info(page)).prep!.menu).toContain("Supports");
  expect(errors).toEqual([]);
});
