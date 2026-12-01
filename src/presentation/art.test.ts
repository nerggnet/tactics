import { describe, expect, it } from "vitest";
import { indexArt } from "./art";

describe("indexArt", () => {
  it("sorts files by folder and lower-cases names", () => {
    const idx = indexArt({
      "../../assets/tiles/Plains.png": "u1",
      "../../assets/units/lord.png": "u2",
      "../../assets/units/brigand_enemy.png": "u3",
      "../../assets/portraits/aren.png": "u4",
      "../../assets/other/thing.png": "u5",
    });
    expect([...idx.tiles]).toEqual([["plains", "u1"]]);
    expect([...idx.units]).toEqual([
      ["lord", "u2"],
      ["brigand_enemy", "u3"],
    ]);
    expect([...idx.portraits]).toEqual([["aren", "u4"]]);
  });
});
