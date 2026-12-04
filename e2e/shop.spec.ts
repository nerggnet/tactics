import { expect, test } from "@playwright/test";
import { info, openGame, press, waitFor } from "./helpers";

test("the shop in preparations: buy for a unit, then sell it back with a second A", async ({ page }) => {
  const errors = await openGame(page);
  await press(page, "x", "x", "x"); // New Game → slot 1 → Classic
  await waitFor(page, "dialogue");
  await press(page, "Enter");
  const start = (await waitFor(page, "prep")).prep!;
  expect(start.gold).toBe(1200);
  const before = start.inventories.aren!;

  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "x"); // Shop
  expect((await info(page)).prep).toMatchObject({ view: "shop", rows: ["Buy", "Sell"] });
  await press(page, "x"); // Buy
  const stock = (await info(page)).prep!;
  expect(stock.view).toBe("buy-item");
  expect(stock.rows[0]).toMatch(/^Salve\s+3 uses\s+300$/);
  await press(page, "x"); // a Salve → who gets it: Convoy, then Aren
  expect((await info(page)).prep!.view).toBe("buy-to");
  await press(page, "ArrowDown", "x");
  const bought = (await info(page)).prep!;
  expect(bought).toMatchObject({ view: "buy-item", gold: 900 });
  expect(bought.hint).toContain("Aren got Salve");
  expect(bought.inventories.aren).toEqual([...before, "vulnerary"]);

  // Sell it: Shop → Sell → Aren → the Salve (last) → A asks, A again sells.
  await press(page, "z", "ArrowDown", "x", "ArrowDown", "x");
  expect((await info(page)).prep!.view).toBe("sell-item");
  await press(page, "ArrowUp", "x");
  expect((await info(page)).prep!.hint).toContain("Sell for 150 gold? A: yes");
  expect((await info(page)).prep!.gold).toBe(900);
  await press(page, "x");
  const sold = (await info(page)).prep!;
  expect(sold.gold).toBe(1050);
  expect(sold.inventories.aren).toEqual(before);
  expect(errors).toEqual([]);
});
