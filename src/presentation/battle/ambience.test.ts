import { describe, expect, it } from "vitest";
import { makeState } from "../../engine/testUtils";
import { ambienceFor } from "./ambience";

describe("battle ambience", () => {
  const calm = makeState(["..."], []);

  it("follows the weather: wind in a storm, surf with a tide, snow in snowy chapters", () => {
    expect(ambienceFor({ ...calm, storm: { every: 3, blowing: true } }, null, null)).toBe("wind");
    expect(ambienceFor({ ...calm, storm: { every: 3, blowing: false } }, null, null)).toBeNull();
    expect(ambienceFor({ ...calm, tide: { tiles: [], low: [], every: 4, high: false } }, null, null)).toBe("surf");
    expect(ambienceFor(calm, "flurries", null)).toBe("snow");
  });

  it("otherwise plays the chapter's own, if it has one", () => {
    expect(ambienceFor(calm, null, "bells")).toBe("bells");
    expect(ambienceFor(calm, null, null)).toBeNull();
  });
});
