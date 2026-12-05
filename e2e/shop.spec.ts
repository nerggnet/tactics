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
  expect((await info(page)).prep).toMatchObject({ view: "shop", rows: ["Buy", "Sell", "Forge"] });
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

test("the forge in preparations: Aren's sword gets +1 Mt for gold, A twice", async ({ page }) => {
  const errors = await openGame(page);
  await press(page, "x", "x", "x"); // New Game → slot 1 → Classic
  await waitFor(page, "dialogue");
  await press(page, "Enter");
  await waitFor(page, "prep");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "x"); // Shop
  await press(page, "ArrowUp", "x"); // Forge (the last of Buy, Sell, Forge)
  expect((await info(page)).prep!.view).toBe("forge-from");
  await press(page, "ArrowDown", "x"); // Aren
  const weapons = (await info(page)).prep!;
  expect(weapons.view).toBe("forge-item");
  const cost = Number(/(\d+)$/.exec(weapons.rows[0]!)![1]);
  await press(page, "x"); // his first weapon → Mt, Hit, Crit
  expect((await info(page)).prep!.view).toBe("forge-kind");
  await press(page, "x");
  expect((await info(page)).prep!.hint).toContain(`Forge for ${cost} gold? A: yes`);
  await press(page, "x");
  const done = (await info(page)).prep!;
  expect(done.gold).toBe(1200 - cost);
  expect(done.hint).toMatch(/Forged: .+\+1/);
  expect(errors).toEqual([]);
});

test("a shop on the map in Saltmere: a unit on it buys, then can still act but not move", async ({ page }) => {
  test.setTimeout(90_000);
  await openGame(page);
  await press(page, "ArrowUp", "x"); // Options: turn the developer console on
  await waitFor(page, "options");
  await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight", "z");
  await waitFor(page, "title");
  const errors = await openGame(page, "chapter=ch8");
  await waitFor(page, "dialogue");
  await press(page, "Enter"); // skip the intro
  await waitFor(page, "prep");
  await press(page, "ArrowUp", "x"); // Fight!
  const start = (await waitFor(page, "battle", "browse")).battle!;
  const aren = start.units.find((u) => u.id === "aren")!;

  // Put Aren next to the shop (10, 4), walk the cursor over and move him onto it.
  await page.keyboard.type(":");
  await page.keyboard.type("move aren 9 4");
  await press(page, "Enter", "Escape");
  for (let x = aren.pos.x; x < 9; x++) await press(page, "ArrowRight");
  for (let y = aren.pos.y; y < 4; y++) await press(page, "ArrowDown");
  await press(page, "x");
  await waitFor(page, "battle", "move-select");
  await press(page, "ArrowRight", "x");
  const menu = (await waitFor(page, "battle", "action-menu")).battle!.menu!;
  expect(menu).toContain("Shop");
  for (let i = 0; i < menu.indexOf("Shop"); i++) await press(page, "ArrowDown");
  await press(page, "x");
  const shop = (await waitFor(page, "battle", "shop-menu")).battle!;
  expect(shop.menu![0]).toMatch(/^Salve\s+300$/);
  expect(shop.menu!.at(-1)).toMatch(new RegExp(`^Gold\\s+${start.gold}$`));
  await press(page, "x"); // buy a Salve
  const bought = (await waitFor(page, "battle", "shop-menu")).battle!;
  expect(bought.gold).toBe(start.gold - 300);
  expect(bought.units.find((u) => u.id === "aren")!.items.at(-1)).toBe("vulnerary");
  await press(page, "z"); // back to the action menu: the move is now fixed
  const after = (await waitFor(page, "battle", "action-menu")).battle!;
  expect(after.menu).toContain("Wait");
  await press(page, "z"); // B cannot undo the move any more
  expect((await info(page)).battle!.mode).toBe("action-menu");
  expect(errors).toEqual([]);
});
