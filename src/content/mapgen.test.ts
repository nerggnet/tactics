import { describe, expect, it } from "vitest";
import { generateGround, GROUND_H, GROUND_RECIPES, GROUND_SLOTS, GROUND_W, walkCosts } from "./mapgen";
import { content } from "./index";

describe("generated maps", () => {
  it.each(GROUND_RECIPES)("%s: every seed gives a fair map (deploy and enemy tiles walkable, joined on foot)", (recipe) => {
    for (let seed = 1; seed <= 60; seed++) {
      const g = generateGround(recipe, seed * 104729);
      expect(g.map.terrain).toHaveLength(GROUND_W * GROUND_H);
      for (const t of g.map.terrain) expect(content.data.terrain[t], t).toBeDefined();
      expect(g.deploySlots).toHaveLength(GROUND_SLOTS);
      const keys = new Set([...g.deploySlots, ...g.spawns].map((p) => `${p.x},${p.y}`));
      expect(keys.size).toBe(g.deploySlots.length + g.spawns.length);
      for (const d of g.deploySlots) {
        const dist = walkCosts(g.map.terrain, d);
        for (const s of g.spawns) expect(dist[s.y * GROUND_W + s.x]).toBeLessThan(Infinity);
      }
    }
  });

  it("are the same for the same recipe and seed, and differ between seeds", () => {
    expect(generateGround("river", 42)).toEqual(generateGround("river", 42));
    expect(generateGround("river", 42).map.terrain).not.toEqual(generateGround("river", 43).map.terrain);
  });
});
