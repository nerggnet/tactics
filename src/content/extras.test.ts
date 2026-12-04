import { describe, expect, it } from "vitest";
import { campaignAt } from "./campaign";
import { conversationKey, galleryOrder, mergeUnlocked, unlockedIn } from "./extras";
import { content } from "./index";

describe("extras", () => {
  const c = { ...campaignAt(content, "ch5"), bonds: { "aren+bryn": { points: 20, rank: "B" as const }, "ilse+tove": { points: 5 } } };

  it("count a pair's conversations up to its rank, and everyone in the army", () => {
    const u = unlockedIn(c);
    expect([...u.supports].sort()).toEqual([conversationKey("aren+bryn", "B"), conversationKey("aren+bryn", "C")]);
    expect(u.met.has("aren")).toBe(true);
    expect(u.met.has("caius")).toBe(false);
  });

  it("merge several sources, dropping what the content no longer has", () => {
    const old = { supports: new Set(["aren+bryn:A", "gone+away:C"]), met: new Set(["caius", "nobody"]) };
    const u = mergeUnlocked(content, [unlockedIn(c), old]);
    expect(u.supports.has("aren+bryn:A")).toBe(true);
    expect(u.supports.has("gone+away:C")).toBe(false);
    expect(u.met.has("caius")).toBe(true);
    expect(u.met.has("nobody")).toBe(false);
  });

  it("list every playable character once in the gallery, Aren first", () => {
    const order = galleryOrder(content);
    expect(order[0]).toBe("aren");
    expect(new Set(order).size).toBe(order.length);
    for (const id of ["caius", "runa", "signe", "maren", "torvald"]) expect(order).toContain(id);
  });
});
