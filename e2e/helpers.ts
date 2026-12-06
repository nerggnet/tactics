// Shared helpers: the game's ?e2e hook (window.__tactics) and input shortcuts.
import { expect, type Page } from "@playwright/test";

export type Unit = { id: string; name: string; classId: string; faction: string; pos: { x: number; y: number }; hp: number; hasActed: boolean; items: string[] };
export type Info = {
  scene: string;
  title?: string;
  body?: string;
  chapterId: string | null;
  prep?: { view: string; menu: string[]; rows: string[]; hint: string; gold: number; inventories: Record<string, string[]> };
  heading?: string;
  world?: { choices: string[]; index: number; heading: string };
  dialogue?: { index: number; speaker: string | null; face: string | null; backdrop: string | null };
  extras?: { view: string; index: number; heading: string; rows: string[]; hint: string };
  finished?: { view: string; index: number; heading: string; rows: string[] };
  battle?: { mode: string; menu: string[] | null; battleScreen: boolean; phase: string; turn: number; outcome: string; gold: number; hint: string | null; log: string[]; marked: string[]; fire: { x: number; y: number }[]; night: boolean; foresight: { unitId: string; to: { x: number; y: number }; targetId?: string; damage?: number }[]; ambience: string | null; cursor: { x: number; y: number }; camera: { x: number; y: number }; units: Unit[] };
};

/** Opens the game with the test hook, failing the test on any page error. */
export async function openGame(page: Page, query = ""): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("404")) errors.push(m.text());
  });
  await page.goto(`/?e2e&seed=1${query ? `&${query}` : ""}`);
  await expect(page.locator("#loading")).toHaveCount(0, { timeout: 30_000 });
  await page.waitForFunction(() => "__tactics" in window);
  return errors;
}

/** Texts that stick out of their window or the screen right now (presentation/overflow.ts). */
export const overflow = (page: Page): Promise<{ text: string; by: number; inside: string }[]> =>
  page.evaluate(() => (window as unknown as { __tactics: { overflow(): { text: string; by: number; inside: string }[] } }).__tactics.overflow());

/** What the game shows right now ("loading" until the game has started). */
export const info = (page: Page): Promise<Info> =>
  page.evaluate(() => (window as unknown as { __tactics?: { info(): Info } }).__tactics?.info() ?? { scene: "loading", chapterId: null });

/** Waits until the game shows `scene` (and optionally a battle mode). */
export async function waitFor(page: Page, scene: string, mode?: string, timeout = 20_000): Promise<Info> {
  await expect.poll(async () => {
    const i = await info(page);
    return i.scene === scene && (!mode || i.battle?.mode === mode);
  }, { timeout }).toBe(true);
  return info(page);
}

/** Presses keys with a short pause so each lands in its own frame. */
export async function press(page: Page, ...keys: string[]): Promise<void> {
  for (const k of keys) {
    await page.keyboard.press(k);
    await page.waitForTimeout(120);
  }
}

/** Screen pixel (0–240, 0–160) → page coordinates of the canvas. */
export async function toPage(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const r = await page.locator("canvas").boundingBox();
  if (!r) throw new Error("No canvas");
  return { x: r.x + (x * r.width) / 240, y: r.y + (y * r.height) / 160 };
}

/** New game in slot 1 → skip the intro → Fight! Ends in the first battle. */
export async function startFirstBattle(page: Page): Promise<Info> {
  await waitFor(page, "title");
  await press(page, "x"); // New Game (the first option on a fresh profile)
  await waitFor(page, "slots");
  await press(page, "x"); // slot 1
  await waitFor(page, "mode");
  await press(page, "x"); // Classic
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the intro
  await waitFor(page, "prep");
  await press(page, "ArrowUp", "x"); // Fight! is the last option
  return waitFor(page, "battle", "browse");
}

/** The campaign save in a slot, read straight from IndexedDB. */
export const readSave = (page: Page, key: string): Promise<{ campaign?: { chapterId: string | null; cheated?: boolean; mode?: string } } | undefined> =>
  page.evaluate(
    (k) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("tactics");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("saves", "readonly");
          const get = tx.objectStore("saves").get(k);
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        };
      }),
    key,
  );

/** Replaces a save in IndexedDB (to set up a campaign a test needs). */
export const writeSave = (page: Page, key: string, value: unknown): Promise<void> =>
  page.evaluate(
    ([k, v]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("tactics");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("saves", "readwrite");
          tx.objectStore("saves").put(v, k);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    [key, value] as const,
  );
