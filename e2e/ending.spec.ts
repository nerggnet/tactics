import { expect, test } from "@playwright/test";
import { info, openGame, press } from "./helpers";

test("the epilogue cheat plays the ending through to The End", async ({ page }) => {
  const errors = await openGame(page, "epilogue=bryn");
  expect((await info(page)).scene).toBe("dialogue");
  let last = await info(page);
  for (let i = 0; i < 120 && !(last.scene === "message" && last.title === "The End"); i++) {
    await press(page, "x");
    last = await info(page);
  }
  expect(last).toMatchObject({ scene: "message", title: "The End" });
  expect(last.body).toContain("In memory of Bryn");
  expect(errors).toEqual([]);
});
