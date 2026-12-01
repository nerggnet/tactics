import { describe, expect, it } from "vitest";
import { Input } from "./input";

/** A minimal event target standing in for `window`. */
function fakeWindow(): Window {
  const t = new EventTarget();
  return t as unknown as Window;
}

describe("input", () => {
  it("treats on-screen (touch) presses like keys: one press, repeats while held, release", () => {
    const input = new Input(fakeWindow());
    input.press("a");
    input.update(16);
    expect(input.drain()).toEqual(["a"]);
    expect(input.isHeld("a")).toBe(true);
    input.update(500); // A does not repeat
    expect(input.drain()).toEqual([]);
    input.release("a");
    input.update(16);
    expect(input.isHeld("a")).toBe(false);
  });

  it("repeats a held D-pad direction", () => {
    const input = new Input(fakeWindow());
    input.press("right");
    input.update(16);
    input.update(220 + 60 * 3);
    expect(input.drain().filter((b) => b === "right").length).toBe(4);
  });

  it("catches a tap released within the same frame", () => {
    const input = new Input(fakeWindow());
    input.press("b");
    input.release("b");
    input.update(16);
    expect(input.drain()).toEqual(["b"]);
  });
});
