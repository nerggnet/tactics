import { afterEach, describe, expect, it } from "vitest";
import { HELP_PAGES } from "./menuScenes";
import { LANGUAGES, setLanguage, t, type StringKey } from "./strings";

const EN = LANGUAGES.en!;
const KEYS = Object.keys(EN).sort() as StringKey[];
const languages = Object.entries(LANGUAGES);

/** The `{name}` placeholders in a text, sorted. */
const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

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

/**
 * Labels that sit in fixed spaces, with the most characters each may have (8 px text is about
 * 4.8 px a character on the 240 px screen): menus beside the map, the Options rows (name on
 * the left, value on the right) and stat columns padded to three characters.
 */
const BUDGETS: ReadonlyArray<readonly [RegExp, number]> = [
  [/^title\.(resume|continue|newGame|help|backup|extras|options)$/, 20],
  [/^action\./, 8],
  [/^mapMenu\./, 12],
  [/^item\.(use|equip|discard)$/, 10],
  [/^prep\.menu\./, 16],
  [/^mode\.(classic|casual|hard)$/, 20],
  [/^options\.row\./, 20],
  [/^options\.value\./, 18],
  [/^button\./, 24],
  [/^stat\.(hp|str|mag|skl|spd|lck|def|res|con)$/, 3],
  [/^rank\./, 3],
];

afterEach(() => {
  setLanguage("en");
});

describe("strings", () => {
  it("fills in placeholders, and leaves unknown ones alone", () => {
    expect(t("slots.slot", { n: 2 })).toBe("Slot 2");
    expect(t("chapter.heading", { tag: "3", title: "Hold the Pass" })).toBe("Chapter 3: Hold the Pass");
    expect(t("slots.slot")).toBe("Slot {n}");
    expect(setLanguage("xx")).toBe(false);
  });

  it.each(languages)("%s has exactly the English keys", (_, lang) => {
    expect(Object.keys(lang).sort()).toEqual(KEYS);
  });

  it.each(languages)("%s keeps every text's placeholders", (_, lang) => {
    const wrong = KEYS.filter((k) => JSON.stringify(placeholders(lang[k])) !== JSON.stringify(placeholders(EN[k])));
    expect(wrong).toEqual([]);
  });

  it.each(languages)("%s menu labels fit their windows", (_, lang) => {
    const over = KEYS.flatMap((k) => {
      const budget = BUDGETS.find(([pattern]) => pattern.test(k))?.[1];
      return budget !== undefined && lang[k].length > budget ? [`${k}: "${lang[k]}" (${lang[k].length} > ${budget})`] : [];
    });
    expect(over).toEqual([]);
  });

  it.each(languages)("%s How to Play pages fit the screen", (id) => {
    setLanguage(id);
    // 8 px text: 45 characters a line, 11 lines above the footer; large text (9 px): 40 and 10.
    for (const [width, max] of [
      [45, 11],
      [40, 10],
    ] as const) {
      const over = HELP_PAGES.filter((p) => lineCount(p.text, width) > max).map((p) => `${p.title}: ${lineCount(p.text, width)} lines at ${width}`);
      expect(over).toEqual([]);
    }
  });
});
