// Short original chiptune loops used when no music files are provided.
// Each channel is a list of eighth-note steps: a note ("C5", "G#4"), "-" to hold the
// previous note, or "." for silence. Drums: k = kick, s = snare, h = hi-hat.

export type Song = {
  readonly bpm: number;
  readonly lead: string;
  readonly bass: string;
  readonly drums?: string;
};

const bars = (...b: string[]) => b.join(" ");

export const SONGS = {
  title: {
    bpm: 96,
    lead: bars(
      "E5 - - - D5 - C5 -", "D5 - - - G4 - - -", "C5 - - - D5 - E5 -", "F5 - E5 - D5 - - -",
      "E5 - - - G5 - E5 -", "D5 - - - A4 - - -", "B4 - C5 - D5 - G4 -", "C5 - - - - - - -",
    ),
    bass: bars(
      "C3 - - - G2 - - -", "G2 - - - D3 - - -", "A2 - - - E3 - - -", "F2 - - - C3 - - -",
      "C3 - - - G2 - - -", "D3 - - - A2 - - -", "G2 - - - G2 - - -", "C3 - - - - - - -",
    ),
  },
  player: {
    bpm: 132,
    lead: bars(
      "C5 - E5 - G5 - - .", "A5 - G5 - E5 - D5 -", "F5 - - E5 D5 - C5 -", "D5 - - - - - . .",
      "C5 - E5 - G5 - C6 -", "B5 - A5 - G5 - E5 -", "F5 - E5 - D5 - B4 -", "C5 - - - - - . .",
    ),
    bass: bars(
      "C3 - G3 - C3 - G3 -", "A2 - E3 - A2 - E3 -", "F2 - C3 - F2 - C3 -", "G2 - D3 - G2 - D3 -",
      "C3 - G3 - C3 - G3 -", "E3 - B3 - A2 - E3 -", "F2 - C3 - G2 - D3 -", "C3 - G3 - C3 - . .",
    ),
    drums: Array(8).fill("k . h . s . h .").join(" "),
  },
  enemy: {
    bpm: 140,
    lead: bars(
      "A4 - . A4 C5 - B4 -", "A4 - . E4 G4 - F4 -", "E4 - . E4 F4 - G4 -", "A4 - - - G#4 - - -",
      "A4 - . A4 C5 - D5 -", "E5 - D5 - C5 - B4 -", "C5 - B4 - A4 - G#4 -", "A4 - - - . . . .",
    ),
    bass: bars(
      "A2 . A2 . A2 . A2 .", "F2 . F2 . F2 . F2 .", "C3 . C3 . C3 . C3 .", "E2 . E2 . E2 . E2 .",
      "A2 . A2 . A2 . A2 .", "F2 . F2 . G2 . G2 .", "A2 . A2 . E2 . E2 .", "A2 . A2 . A2 . . .",
    ),
    drums: Array(8).fill("k . h k s . h h").join(" "),
  },
} as const satisfies Record<string, Song>;

/** Every music track the game asks for; files in assets/music/ provide them. */
export const TRACKS = ["title", "story", "prep", "player", "enemy", "boss", "finale", "ending", "highland", "coast", "desert", "north", "temple", "orvel"] as const;
export type Track = (typeof TRACKS)[number];

/** The built-in chiptune that stands in for a track without a music file. */
export const SYNTH_FOR: Readonly<Record<Track, keyof typeof SONGS>> = {
  title: "title",
  story: "title",
  prep: "title",
  player: "player",
  enemy: "enemy",
  boss: "enemy",
  finale: "player",
  ending: "title",
  highland: "player",
  coast: "player",
  desert: "player",
  north: "player",
  temple: "title",
  orvel: "enemy",
};

export const isTrack = (s: string): s is Track => (TRACKS as readonly string[]).includes(s);

/** Frequency in Hz for a note name like "C5" or "G#4"; null if it isn't one. */
export function noteFrequency(note: string): number | null {
  const m = /^([A-G])(#|b)?(\d)$/.exec(note);
  if (!m) return null;
  const semis: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const midi = 12 * (Number(m[3]) + 1) + semis[m[1]!]! + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  return 440 * 2 ** ((midi - 69) / 12);
}
