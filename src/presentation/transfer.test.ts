import { describe, expect, it } from "vitest";
import type { ItemStack } from "../engine/types";
import type { Button } from "./input";
import { TransferSession } from "./transfer";

const s = (id: string): ItemStack => ({ itemId: id, uses: 1 });
const press = (t: TransferSession, ...buttons: Button[]) => buttons.map((b) => t.handle(b)).at(-1);
const names = (t: TransferSession, side: 0 | 1) => t.lists[side].map((i) => t.combined[i]!.itemId);

describe("TransferSession (trade)", () => {
  const trade = () => new TransferSession([s("sword"), s("potion")], [s("lance")], { mode: "swap", capacity: [5, 5] });

  it("swaps two items", () => {
    const t = trade();
    press(t, "a", "right", "a");
    expect(names(t, 0)).toEqual(["lance", "potion"]);
    expect(names(t, 1)).toEqual(["sword"]);
    expect(press(t, "b")).toBe("commit");
    expect(t.keep).toEqual([2, 1]);
  });

  it("moves an item into an empty slot", () => {
    const t = trade();
    press(t, "down", "a", "right", "a"); // the cursor keeps its row, which is the empty slot
    expect(names(t, 0)).toEqual(["sword"]);
    expect(names(t, 1)).toEqual(["lance", "potion"]);
  });

  it("cancels when nothing changed, and B drops a held item first", () => {
    const t = trade();
    expect(press(t, "a", "b")).toBe("continue");
    expect(press(t, "b")).toBe("cancel");
  });

  it("respects capacity", () => {
    const t = new TransferSession([s("a")], [s("b"), s("c"), s("d"), s("e"), s("f")], { mode: "swap", capacity: [5, 5] });
    press(t, "a", "right", "up", "up"); // no empty slot to drop into on a full side: wraps within the 5 items
    expect(t.cursor.row).toBe(3);
  });
});

describe("TransferSession (supply)", () => {
  it("moves items with one press and keeps the left side within capacity", () => {
    const t = new TransferSession([s("sword")], [s("potion"), s("lance")], { mode: "move", capacity: [2, 100] });
    press(t, "a"); // sword → convoy
    expect(names(t, 0)).toEqual([]);
    press(t, "right", "a", "a", "a"); // take potion, lance, then sword is refused (cap 2)
    expect(names(t, 0)).toEqual(["potion", "lance"]);
    expect(names(t, 1)).toEqual(["sword"]);
    expect(press(t, "b")).toBe("commit");
  });
});

describe("TransferSession taps", () => {
  it("swaps by tapping one item and then the other", () => {
    const t = new TransferSession([s("sword"), s("potion")], [s("lance")], { mode: "swap", capacity: [5, 5] });
    t.tapRow(0, 0);
    t.tapRow(1, 0);
    expect(names(t, 0)).toEqual(["lance", "potion"]);
    expect(names(t, 1)).toEqual(["sword"]);
  });

  it("moves an item to the convoy with one tap, and ignores taps past the end of a list", () => {
    const t = new TransferSession([s("sword"), s("potion")], [], { mode: "move", capacity: [5, 100] });
    expect(t.tapRow(0, 5)).toBe("continue");
    expect(names(t, 0)).toEqual(["sword", "potion"]);
    t.tapRow(0, 1);
    expect(names(t, 0)).toEqual(["sword"]);
    expect(names(t, 1)).toEqual(["potion"]);
  });
});
