// How much text the dialogue box holds. Pure, so the content tests can check every line.

import { SCREEN_W } from "./theme";

/** Lines of text the dialogue box shows at once, at either text size. */
export const DIALOGUE_MAX_LINES = 4;
/** Width the dialogue text wraps at, in game pixels. */
export const DIALOGUE_WRAP_WIDTH = SCREEN_W - 24;
/** The game font (DejaVu Sans Mono) is monospaced: every character is 1233/2048 em wide. */
const CHAR_EM = 1233 / 2048;

/**
 * `text` word-wrapped as the dialogue box wraps it at font `size` (greedy, like Pixi's
 * wordWrap with a monospaced font).
 */
export function wrapDialogue(text: string, size: number): string[] {
  const perLine = Math.floor(DIALOGUE_WRAP_WIDTH / (size * CHAR_EM));
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      if (line === "") line = word;
      else if (line.length + 1 + word.length <= perLine) line += ` ${word}`;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}
