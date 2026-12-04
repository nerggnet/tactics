import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings } from "./settings";
import { isColorBlind, PALETTE, setColorBlind } from "./theme";

/** Roughly: is the colour mostly red, or mostly green? A red–green pair is what to avoid. */
const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255] as const;
const red = (c: number) => {
  const [r, g, b] = rgb(c);
  return r > g * 1.6 && r > b * 1.6;
};
const green = (c: number) => {
  const [r, g, b] = rgb(c);
  return g > r * 1.3 && g > b * 1.3;
};
const redGreenPair = (a: number, b: number) => (red(a) && green(b)) || (green(a) && red(b));

describe("colour-blind palette", () => {
  afterEach(() => setColorBlind(false));

  it("swaps the factions and overlays, and switches back", () => {
    const enemy = PALETTE.enemy;
    setColorBlind(true);
    expect(isColorBlind()).toBe(true);
    expect(PALETTE.enemy).not.toBe(enemy);
    setColorBlind(false);
    expect(PALETTE.enemy).toBe(enemy);
  });

  it("never pairs red with green for things told apart by colour", () => {
    setColorBlind(true);
    const pairs: [number, number][] = [
      [PALETTE.enemy, PALETTE.ally],
      [PALETTE.player, PALETTE.enemy],
      [PALETTE.attackRange, PALETTE.staffRange],
      [PALETTE.threat, PALETTE.staffRange],
      [PALETTE.advantage, PALETTE.disadvantage],
    ];
    for (const [a, b] of pairs) expect(redGreenPair(a, b), `${a.toString(16)} / ${b.toString(16)}`).toBe(false);
    setColorBlind(false);
    expect(redGreenPair(PALETTE.enemy, PALETTE.ally)).toBe(true); // the standard palette does
  });

  it("is off by default, also for settings saved before it existed", () => {
    expect(DEFAULT_SETTINGS.colorBlind).toBe(false);
    const { colorBlind: _, ...old } = DEFAULT_SETTINGS;
    expect(parseSettings({ ...old, version: 1 }).colorBlind).toBe(false);
  });
});
