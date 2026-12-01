import { expect, test, type Page } from "@playwright/test";
import { info, openGame, toPage, waitFor, type Info } from "./helpers";

const tapButton = async (page: Page, sel: string) => {
  await page.locator(sel).first().tap();
  await page.waitForTimeout(150);
};

/** Taps the map tile (x, y), using the battle camera from the test hook. */
async function tapTile(page: Page, x: number, y: number): Promise<void> {
  const b = (await info(page)).battle!;
  const p = await toPage(page, x * 16 - b.camera.x + 8, y * 16 - b.camera.y + 8);
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(250);
}

test("plays with the on-screen controls and tap-to-move", async ({ page }) => {
  const errors = await openGame(page);
  await expect(page.locator(".touch")).not.toHaveClass(/hidden/);

  await tapButton(page, ".btn.a"); // New Game
  await waitFor(page, "slots");
  await tapButton(page, ".btn.a"); // slot 1
  await waitFor(page, "mode");
  await tapButton(page, ".btn.a"); // Classic
  await waitFor(page, "dialogue");
  await tapButton(page, ".btn.start"); // skip the intro
  await waitFor(page, "prep");
  await tapButton(page, ".dpad .arrow.up");
  await tapButton(page, ".btn.a"); // Fight!
  const start: Info = await waitFor(page, "battle", "browse");

  const aren = start.battle!.units.find((u) => u.id === "aren")!;
  await tapTile(page, aren.pos.x, aren.pos.y); // the cursor is already there: selects him
  await waitFor(page, "battle", "move-select");
  const dest = { x: aren.pos.x + 1, y: aren.pos.y };
  await tapTile(page, dest.x, dest.y); // cursor + path
  expect((await info(page)).battle!.cursor).toEqual(dest);
  await tapTile(page, dest.x, dest.y); // confirm
  await waitFor(page, "battle", "action-menu");
  await tapTile(page, 0, 0); // outside the menu: cancel, back to choosing a destination
  await waitFor(page, "battle", "move-select");
  expect(errors).toEqual([]);
});
