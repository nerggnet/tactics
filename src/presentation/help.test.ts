import { describe, expect, it } from "vitest";
import { HELP_PAGES } from "./menuScenes";

/** Lines a text takes, wrapped at word boundaries to `width` characters (the font is monospaced). */
function lineCount(text: string, width: number): number {
  let lines = 0;
  for (const paragraph of text.split("\n")) {
    let line = 0;
    lines++;
    for (const word of paragraph.split(" ")) {
      if (line > 0 && line + 1 + word.length > width) {
        lines++;
        line = word.length;
      } else line += (line > 0 ? 1 : 0) + word.length;
    }
  }
  return lines;
}

describe("How to Play", () => {
  // 8 px text: 45 characters a line, 11 lines above the footer; large text (9 px): 40 and 10.
  it.each([
    [45, 11],
    [40, 10],
  ])("every page fits at %i characters a line", (width, max) => {
    const over = HELP_PAGES.filter((p) => lineCount(p.text, width) > max).map((p) => `${p.title}: ${lineCount(p.text, width)} lines`);
    expect(over).toEqual([]);
  });
});
