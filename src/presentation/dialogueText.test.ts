import { describe, expect, it } from "vitest";
import { content } from "../content";
import { DIALOGUE_MAX_LINES, wrapDialogue } from "./dialogueText";

/** Every dialogue line in the chapters (intros, outros, village visits, talks…) and support conversations. */
function dialogue(): Array<{ where: string; text: string }> {
  const out: Array<{ where: string; text: string }> = [];
  const walk = (o: unknown, where: string): void => {
    if (Array.isArray(o)) o.forEach((x, i) => walk(x, `${where}[${i}]`));
    else if (o && typeof o === "object") {
      const r = o as Record<string, unknown>;
      if (typeof r.speaker === "string" && typeof r.text === "string") out.push({ where, text: r.text });
      for (const [k, v] of Object.entries(r)) walk(v, `${where}.${k}`);
    }
  };
  for (const [id, chapter] of Object.entries(content.chapters)) walk(chapter, id);
  for (const s of content.supports) walk(s.conversations, `supports ${s.key}`);
  return out;
}

describe("dialogue", () => {
  it("wraps like the game", () => {
    // 44 characters a line at 8 px, 35 at 10 px (large text).
    const text = "Aren! Veyra's soldiers are marching on Brenn under General Kessler. They mean to burn the granary, and with it the whole valley's winter grain.";
    expect(wrapDialogue(text, 8)).toHaveLength(4);
    expect(wrapDialogue(text, 10)).toHaveLength(5);
  });

  it.each([8, 10])("every line fits the text box at %d px", (size) => {
    const lines = dialogue();
    expect(lines.length).toBeGreaterThan(100);
    const tooLong = lines.filter((l) => wrapDialogue(l.text, size).length > DIALOGUE_MAX_LINES).map((l) => `${l.where}: ${l.text}`);
    expect(tooLong, "split these into two lines for the same speaker").toEqual([]);
  });
});
