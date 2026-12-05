// The soundtrack. Each song: tempo, chords (one per bar), a hand-written melody and an
// arrangement of instruments, accompaniment and drums. Songs loop seamlessly.

import { arpeggio, bassLine, drums, ostinato, pads, parseChords, parseMelody } from "./score.mjs";

export const SONGS = {
  // Title, menus and options: a heroic theme in D major.
  title: () => {
    const chords = parseChords("D A/C# Bm G D G Em A Bm G D A G A D D");
    const melody = parseMelody(`
      A4:2 D5:3 E5:1 F#5:2 | E5:4 C#5:2 A4:2 | B4:3 C#5:1 D5:2 F#5:2 | G5:6 F#5:1 E5:1 |
      F#5:3 E5:1 D5:2 A4:2 | B4:2 D5:2 G5:3 F#5:1 | E5:3 D5:1 B4:2 E5:2 | C#5:6 r:2 |
      D5:2 F#5:2 B5:3 A5:1 | G5:3 F#5:1 E5:2 D5:2 | F#5:3 E5:1 D5:2 F#5:2 | E5:6 A4:2 |
      B4:2 D5:2 G5:2 B5:2 | A5:3 G5:1 F#5:2 E5:2 | D5:8 | r:8`);
    return {
      bpm: 96,
      bars: 16,
      parts: [
        { inst: "brass", notes: melody, gain: 0.55, pan: 0.1, send: 0.3 },
        { inst: "strings", notes: melody, octave: -1, gain: 0.25, pan: -0.2, send: 0.35, opts: { attack: 0.08 } },
        { inst: "strings", notes: pads(chords, { center: 58 }), gain: 0.16, pan: -0.3, send: 0.4 },
        { inst: "pluck", notes: arpeggio(chords, { center: 62, steps: 2, shape: [0, 1, 2, 3, 2, 1, 2, 1] }), gain: 0.22, pan: 0.4, send: 0.35 },
        { inst: "bass", notes: bassLine(chords, [[0, 2, 1], [2, 2, 5]]), gain: 0.4, pan: 0, send: 0.1 },
      ],
      drums: {
        hits: drums(16, { s: "x...............", T: "X.......x......." }, { 3: { s: "x.......x.x.xxxx" }, 7: { s: "x.......x.x.xxxx" }, 15: { s: "x...x...x.x.xxxx", T: "X...x...X.x.X.x." } }),
        gains: { s: 0.25, T: 0.5 },
      },
    };
  },

  // Dialogue: gentle and warm, flute over harp, F major.
  story: () => {
    const chords = parseChords("F C/E Dm Bb F Gm C C Dm Bb F C Bb C F F");
    const melody = parseMelody(`
      C5:3 D5:1 C5:2 A4:2 | G4:4 C5:4 | D5:3 E5:1 F5:2 A5:2 | G5:6 F5:2 |
      A5:3 G5:1 F5:2 C5:2 | D5:2 Bb4:2 G4:4 | C5:3 D5:1 E5:2 G5:2 | E5:6 r:2 |
      F5:3 E5:1 D5:2 A4:2 | Bb4:2 D5:2 F5:4 | A5:3 G5:1 F5:2 E5:2 | D5:2 E5:2 C5:4 |
      D5:3 C5:1 Bb4:2 D5:2 | G5:4 E5:4 | F5:8 | r:8`);
    return {
      bpm: 76,
      bars: 16,
      parts: [
        { inst: "flute", notes: melody, gain: 0.5, pan: 0.15, send: 0.4 },
        { inst: "pluck", notes: arpeggio(chords, { center: 60, steps: 2, shape: [0, 1, 2, 4, 3, 2, 1, 2] }), gain: 0.26, pan: -0.35, send: 0.4 },
        { inst: "pad", notes: pads(chords, { center: 57 }), gain: 0.13, pan: 0.2, send: 0.5 },
        { inst: "bass", notes: bassLine(chords, [[0, 4, 1]], 38), gain: 0.3, pan: 0, send: 0.15 },
      ],
    };
  },

  // Preparations: a light march in G major.
  prep: () => {
    const chords = parseChords("G D G C G Em A7 D G C G Em C D G G");
    const melody = parseMelody(`
      D5:2 B4:1 G4:1 D5:2 B4:2 | A4:2 F#4:1 A4:1 D5:4 | B4:2 D5:1 G5:1 B5:2 G5:2 | E5:2 G5:1 E5:1 C5:4 |
      D5:3 E5:1 D5:2 B4:2 | G4:2 B4:2 E5:4 | C#5:2 E5:1 G5:1 E5:2 C#5:2 | D5:6 r:2 |
      B4:1 C5:1 D5:2 G5:2 D5:2 | E5:1 F#5:1 G5:2 E5:2 C5:2 | B4:2 D5:2 G5:3 F#5:1 | E5:2 G5:2 B4:4 |
      C5:2 E5:1 G5:1 C6:2 G5:2 | F#5:2 A5:2 D5:4 | G5:4 D5:2 B4:2 | G4:6 r:2`);
    return {
      bpm: 112,
      bars: 16,
      parts: [
        { inst: "flute", notes: melody, gain: 0.42, pan: 0.2, send: 0.25 },
        { inst: "lead", notes: melody, gain: 0.16, pan: -0.15, send: 0.2, opts: { duty: 0.5, cutoff: 2600 } },
        { inst: "pizz", notes: bassLine(chords, [[0, 1, 1], [1, 1, 3], [2, 1, 5], [3, 1, 3]], 43), gain: 0.5, pan: -0.25, send: 0.2 },
        { inst: "strings", notes: pads(chords, { center: 60, every: 2 }), gain: 0.1, pan: 0.3, send: 0.35 },
        { inst: "bass", notes: bassLine(chords, [[0, 1, 1], [2, 1, 5]], 36), gain: 0.32, send: 0.05 },
      ],
      drums: {
        hits: drums(16, { s: "x..x.x..x..x.x..", k: "x.......x......." }, { 7: { s: "x.x.x.x.xxxxxxxx" }, 15: { s: "x.x.x.x.xxxxxxxx" } }),
        gains: { s: 0.22, k: 0.35 },
      },
    };
  },

  // Player phase: bright and driving, C major.
  player: () => {
    const chords = parseChords("C G/B Am F C F G G C G/B Am F Dm G C C Am Em F C Dm Am F G");
    const a = `E5:2 G5:2 C6:3 B5:1 | A5:2 G5:2 D5:4 | E5:2 A5:2 C6:2 B5:1 A5:1 |`;
    const melody = parseMelody(`
      ${a} A5:4 F5:2 G5:2 |
      E5:3 F5:1 G5:2 E5:2 | F5:2 A5:2 C6:2 A5:2 | B5:3 A5:1 G5:2 F5:2 | G5:6 r:2 |
      ${a} A5:2 C6:2 F6:2 E6:1 D6:1 |
      D6:3 C6:1 A5:2 F5:2 | G5:2 B5:2 D6:2 B5:2 | C6:8 | r:4 G5:2 A5:2 |
      A5:3 G5:1 E5:4 | G5:3 F5:1 E5:2 B4:2 | C5:2 F5:2 A5:3 G5:1 | G5:4 E5:4 |
      F5:3 E5:1 D5:2 F5:2 | E5:2 A5:2 C6:4 | C6:2 A5:2 F5:2 A5:2 | B5:2 D6:2 G5:4`, { octave: -1 });
    return {
      bpm: 132,
      bars: 24,
      parts: [
        { inst: "brass", notes: melody, gain: 0.45, pan: 0.1, send: 0.2 },
        { inst: "lead", notes: melody, gain: 0.2, pan: -0.1, send: 0.2, opts: { duty: 0.25, cutoff: 3600 }, octave: 1 },
        { inst: "strings", notes: pads(chords, { center: 60 }), gain: 0.14, pan: -0.35, send: 0.3 },
        { inst: "pluck", notes: arpeggio(chords, { center: 67, steps: 4, shape: [0, 2, 1, 2, 0, 2, 1, 3] }), gain: 0.12, pan: 0.45, send: 0.25 },
        { inst: "bass", notes: bassLine(chords, [[0, 0.5, 1], [0.5, 0.5, 1], [1, 0.5, 8], [1.5, 0.5, 1], [2, 0.5, 1], [2.5, 0.5, 5], [3, 0.5, 8], [3.5, 0.5, 5]], 36), gain: 0.36, send: 0.05 },
      ],
      drums: {
        hits: drums(24, { k: "x.....x.x.......", s: "....x.......x...", h: "x.x.x.x.x.x.x.x." }, {
          0: { c: "x..............." },
          7: { s: "....x.......xxxx" },
          8: { c: "x..............." },
          15: { s: "....x...x.x.xxxx" },
          16: { c: "x..............." },
          23: { s: "....x...xxxxxxxx", t: "........x.x.x.x." },
        }),
        gains: { k: 0.55, s: 0.38, h: 0.12, c: 0.25, t: 0.3 },
      },
    };
  },

  // The mountain road's player phase (chapters 7–10 over the Wolfspine): a marching air in D
  // dorian, flute and strings over a steady snare.
  highland: () => {
    const chords = parseChords("Dm C G Dm Dm C Am Am F C G Dm Bb C Dm Dm");
    const melody = parseMelody(`
      D5:2 A4:1 D5:1 F5:2 E5:2 | C5:2 E5:2 G5:3 E5:1 | D5:2 B4:2 G4:2 B4:2 | A4:6 r:2 |
      D5:2 F5:1 G5:1 A5:2 F5:2 | G5:2 E5:1 C5:1 E5:2 G5:2 | A5:3 G5:1 E5:2 C5:2 | E5:6 r:2 |
      F5:2 A5:2 C6:3 A5:1 | G5:2 E5:2 C5:4 | B4:2 D5:2 G5:2 B5:2 | A5:6 F5:2 |
      D5:2 F5:2 Bb5:3 A5:1 | G5:2 E5:2 C5:2 E5:2 | D5:3 E5:1 F5:2 A4:2 | D5:6 r:2`);
    return {
      bpm: 108,
      bars: 16,
      parts: [
        { inst: "flute", notes: melody, gain: 0.48, pan: 0.15, send: 0.3 },
        { inst: "strings", notes: melody, octave: -1, gain: 0.2, pan: -0.2, send: 0.35, opts: { attack: 0.06 } },
        { inst: "pad", notes: pads(chords, { center: 57 }), gain: 0.12, pan: 0.25, send: 0.45 },
        { inst: "pluck", notes: arpeggio(chords, { center: 62, steps: 2, shape: [0, 2, 1, 2, 0, 2, 1, 2] }), gain: 0.16, pan: -0.4, send: 0.3 },
        { inst: "bass", notes: bassLine(chords, [[0, 1, 1], [1, 1, 5], [2, 1, 1], [3, 1, 5]], 38), gain: 0.34, send: 0.08 },
      ],
      drums: {
        hits: drums(16, { k: "x.......x.......", s: "....x.x.....x.xx", h: "x...x...x...x..." }, {
          3: { s: "....x.x.x.x.xxxx" },
          7: { c: "x...............", s: "....x.x.x.x.xxxx" },
          15: { s: "x.x.x.x.xxxxxxxx", T: "X..............." },
        }),
        gains: { k: 0.5, s: 0.32, h: 0.1, c: 0.22, T: 0.4 },
      },
    };
  },

  // The coast road's player phase (chapters 7–10 by the sea): a shanty in A minor, accordion
  // (organ) and fiddle (strings) over a rolling bass.
  coast: () => {
    const chords = parseChords("Am G Am E Am G C E F G Am E F G Am Am");
    const melody = parseMelody(`
      A4:2 C5:1 E5:1 A5:2 E5:2 | D5:2 B4:1 G4:1 D5:2 B4:2 | C5:2 E5:2 A5:3 G5:1 | E5:6 r:2 |
      A5:2 G5:1 E5:1 C5:2 E5:2 | D5:2 G5:2 B5:3 A5:1 | G5:2 E5:1 C5:1 G5:2 E5:2 | B4:6 r:2 |
      A5:2 C6:2 A5:2 F5:2 | G5:2 B5:2 D6:3 B5:1 | C6:2 A5:2 E5:2 C5:2 | B4:2 E5:2 G#5:4 |
      A5:3 G5:1 F5:2 A5:2 | G5:3 F5:1 D5:2 B4:2 | A4:2 C5:2 E5:2 A5:2 | A5:6 r:2`, { octave: -1 });
    return {
      bpm: 120,
      bars: 16,
      parts: [
        { inst: "strings", notes: melody, gain: 0.32, pan: 0.15, send: 0.25, opts: { attack: 0.03 } },
        { inst: "lead", notes: melody, gain: 0.14, pan: -0.15, send: 0.2, opts: { duty: 0.5, cutoff: 2600 }, octave: 1 },
        { inst: "organ", notes: pads(chords, { center: 60, every: 2 }), gain: 0.12, pan: -0.3, send: 0.3 },
        { inst: "pluck", notes: arpeggio(chords, { center: 64, steps: 2, shape: [0, 1, 2, 1, 0, 1, 2, 1] }), gain: 0.15, pan: 0.4, send: 0.25 },
        { inst: "bass", notes: bassLine(chords, [[0, 1.5, 1], [1.5, 0.5, 5], [2, 1.5, 1], [3.5, 0.5, 5]], 33), gain: 0.36, send: 0.05 },
      ],
      drums: {
        hits: drums(16, { k: "x.....x.x.......", s: "....x.......x...", h: "x.xxx.xxx.xxx.xx" }, {
          7: { s: "....x.....x.xxxx" },
          15: { s: "....x.x.x.x.xxxx", c: "x..............." },
        }),
        gains: { k: 0.5, s: 0.3, h: 0.08, c: 0.2 },
      },
    };
  },

  // The desert (the Glass Desert and the Singing Dunes): E phrygian, flute over a staccato
  // ostinato and hand drums.
  desert: () => {
    const chords = parseChords("E F E Dm E F G F Am G F E Dm F E E");
    const melody = parseMelody(`
      E5:2 F5:1 G#5:1 A5:2 G#5:2 | F5:3 E5:1 F5:2 A5:2 | G#5:2 F5:2 E5:4 | D5:3 E5:1 F5:2 D5:2 |
      E5:2 G#5:2 B5:3 A5:1 | A5:2 G#5:1 F5:1 E5:2 F5:2 | G5:2 B5:2 D6:3 C6:1 | C6:2 A5:2 F5:4 |
      E5:2 A5:2 C6:3 B5:1 | B5:2 G5:2 D5:4 | F5:2 A5:2 C6:2 A5:2 | G#5:6 r:2 |
      F5:2 E5:1 D5:1 F5:2 A5:2 | G#5:2 A5:2 C6:4 | B5:2 A5:1 G#5:1 F5:2 E5:2 | E5:6 r:2`);
    return {
      bpm: 104,
      bars: 16,
      parts: [
        { inst: "flute", notes: melody, gain: 0.46, pan: 0.1, send: 0.35 },
        { inst: "choir", notes: pads(chords, { center: 59 }), gain: 0.1, pan: -0.25, send: 0.5 },
        { inst: "staccato", notes: ostinato(chords, { pattern: [0, 7, 12, 7, 0, 7, 13, 7], low: 40 }), gain: 0.16, pan: 0.3, send: 0.2 },
        { inst: "bass", notes: bassLine(chords, [[0, 1, 1], [1.5, 0.5, 1], [2, 1, 5], [3.5, 0.5, 1]], 33), gain: 0.34, send: 0.06 },
      ],
      drums: {
        hits: drums(16, { t: "x..x..x...x.x...", k: "x.......x.......", h: "..x...x...x...x." }, {
          7: { t: "x..x..x.x.x.xxxx" },
          15: { t: "x..x..x.xxxxxxxx", T: "X..............." },
        }),
        gains: { t: 0.32, k: 0.45, h: 0.08, T: 0.35 },
      },
    };
  },

  // Enemy phase: tense, D minor, a string ostinato under low brass.
  enemy: () => {
    const chords = parseChords("Dm Dm Bb A Dm Gm Bb A Gm Dm Bb A Gm Bb A A7");
    const melody = parseMelody(`
      D4:3 E4:1 F4:2 A4:2 | G4:2 F4:2 E4:2 D4:2 | D4:3 F4:1 Bb4:4 | A4:6 E4:2 |
      F4:3 E4:1 D4:2 A4:2 | Bb4:3 A4:1 G4:2 D4:2 | F4:2 G4:2 Bb4:2 D5:2 | C#5:6 r:2 |
      D5:3 C5:1 Bb4:2 G4:2 | A4:3 G4:1 F4:2 D4:2 | F4:2 Bb4:2 D5:3 C5:1 | A4:6 r:2 |
      G4:2 Bb4:2 D5:2 G5:2 | F5:3 E5:1 D5:2 Bb4:2 | A4:4 C#5:4 | E5:4 C#5:2 A4:2`);
    return {
      bpm: 126,
      bars: 16,
      parts: [
        { inst: "brass", notes: melody, gain: 0.5, pan: -0.1, send: 0.25 },
        { inst: "staccato", notes: ostinato(chords, { pattern: [0, 0, 7, 0, 12, 0, 7, 0, 0, 0, 7, 0, 12, 7, 3, 0], low: 48 }), gain: 0.2, pan: 0.35, send: 0.2 },
        { inst: "strings", notes: pads(chords, { center: 55 }), gain: 0.12, pan: -0.3, send: 0.35 },
        { inst: "bass", notes: bassLine(chords, [[0, 1.5, 1], [1.5, 0.5, 1], [2, 1.5, 1], [3.5, 0.5, 5]], 34), gain: 0.42, send: 0.05 },
      ],
      drums: {
        hits: drums(16, { k: "x.....x...x.....", s: "....x.......x...", h: "..x...x...x...x." }, {
          3: { t: "........x...x.x." },
          7: { t: "........x.x.x.x.", s: "....x..........." },
          11: { t: "........x...x.x." },
          15: { t: "....x.x.x.x.x.x.", s: "............xxxx" },
        }),
        gains: { k: 0.55, s: 0.32, h: 0.1, t: 0.4 },
      },
    };
  },

  // Bosses (the last two chapters' enemy phases): organ, choir and pounding drums, E minor.
  boss: () => {
    const chords = parseChords("Em C Am B Em C D B7 Am Em C B Am C B B");
    const melody = parseMelody(`
      E5:2 B4:2 E5:1 F#5:1 G5:2 | E5:3 C5:1 G4:4 | A4:2 C5:2 E5:2 A5:2 | G5:1 F#5:1 D#5:2 B4:4 |
      E5:2 G5:2 B5:3 A5:1 | G5:2 E5:2 C5:4 | D5:2 F#5:2 A5:2 F#5:2 | D#5:6 B4:2 |
      C5:3 B4:1 A4:2 E5:2 | G5:3 F#5:1 E5:2 B4:2 | C5:2 E5:2 G5:2 C6:2 | B5:6 r:2 |
      A5:2 C6:2 E6:2 C6:2 | G5:2 E5:2 C5:2 E5:2 | D#5:2 F#5:2 A5:2 B5:2 | B5:4 D#5:4`, { octave: -1 });
    return {
      bpm: 144,
      bars: 16,
      parts: [
        { inst: "brass", notes: melody, gain: 0.48, pan: 0.05, send: 0.25 },
        { inst: "lead", notes: melody, gain: 0.14, pan: -0.15, send: 0.2, opts: { duty: 0.125, cutoff: 3000 }, octave: 1 },
        { inst: "organ", notes: pads(chords, { center: 55, every: 2 }), gain: 0.13, pan: -0.3, send: 0.35 },
        { inst: "choir", notes: pads(chords, { center: 64 }), gain: 0.12, pan: 0.3, send: 0.45 },
        { inst: "staccato", notes: ostinato(chords, { pattern: [0, 0, 12, 0, 0, 12, 0, 7], low: 40 }), gain: 0.18, pan: 0.2, send: 0.15 },
        { inst: "bass", notes: bassLine(chords, [[0, 0.5, 1], [0.5, 0.5, 1], [1, 0.5, 1], [1.5, 0.5, 8], [2, 0.5, 1], [2.5, 0.5, 1], [3, 0.5, 5], [3.5, 0.5, 8]], 33), gain: 0.4, send: 0.05 },
      ],
      drums: {
        hits: drums(16, { k: "x..x..x.x..x..x.", s: "....x.......x...", h: "x.x.x.x.x.x.x.x." }, {
          0: { c: "x...............", T: "X..............." },
          7: { t: "........x.x.xxxx" },
          8: { c: "x...............", T: "X..............." },
          15: { t: "x.x.x.x.x.x.xxxx", s: "................" },
        }),
        gains: { k: 0.6, s: 0.4, h: 0.12, c: 0.3, t: 0.4, T: 0.5 },
      },
    };
  },

  // The final chapter's player phase: dramatic and hopeful, C minor.
  finale: () => {
    const chords = parseChords("Cm Ab Eb Bb Cm Ab Bb Bb Ab Bb Eb Cm Ab Bb Cm G");
    const melody = parseMelody(`
      G4:2 C5:2 Eb5:3 D5:1 | C5:2 Ab4:2 Eb5:4 | Bb4:2 Eb5:2 G5:3 F5:1 | D5:6 Bb4:2 |
      C5:2 Eb5:2 G5:2 C6:2 | Ab5:3 G5:1 F5:2 Eb5:2 | F5:3 Eb5:1 D5:2 Bb4:2 | D5:6 r:2 |
      C5:2 Eb5:2 Ab5:3 G5:1 | F5:2 D5:2 Bb5:4 | G5:3 F5:1 Eb5:2 G5:2 | C6:6 G5:2 |
      Ab5:3 G5:1 F5:2 Eb5:2 | D5:2 F5:2 Bb5:4 | C6:4 G5:2 Eb5:2 | D5:4 B4:4`, { octave: -1 });
    return {
      bpm: 120,
      bars: 16,
      parts: [
        { inst: "brass", notes: melody, gain: 0.5, pan: 0, send: 0.3 },
        { inst: "strings", notes: melody, gain: 0.22, pan: -0.25, send: 0.35, octave: 1, opts: { attack: 0.06 } },
        { inst: "choir", notes: pads(chords, { center: 62 }), gain: 0.14, pan: 0.3, send: 0.5 },
        { inst: "staccato", notes: ostinato(chords, { pattern: [0, 7, 12, 7], low: 48 }), gain: 0.16, pan: 0.4, send: 0.2 },
        { inst: "bass", notes: bassLine(chords, [[0, 1, 1], [1, 0.5, 1], [1.5, 0.5, 1], [2, 1, 5], [3, 1, 8]], 34), gain: 0.4, send: 0.05 },
      ],
      drums: {
        hits: drums(16, { k: "x.......x.x.....", s: "....x.......x...", T: "x.......x......." }, {
          0: { c: "x..............." },
          3: { T: "x.......x.x.x.x." },
          7: { T: "x...x...x.x.xxxx", s: "....x.......xxxx" },
          8: { c: "x..............." },
          15: { T: "x.x.x.x.xxxxxxxx", s: "................" },
        }),
        gains: { k: 0.5, s: 0.35, T: 0.45, c: 0.3 },
      },
    };
  },

  // Epilogue: home again, G major, slow and warm.
  ending: () => {
    const chords = parseChords("G D/F# Em C G Am D D C D Bm Em C D G G");
    const melody = parseMelody(`
      B4:3 C5:1 D5:2 G5:2 | F#5:4 D5:4 | E5:3 F#5:1 G5:2 B5:2 | A5:4 G5:2 E5:2 |
      D5:3 B4:1 G4:2 B4:2 | C5:2 E5:2 A5:4 | F#5:3 E5:1 D5:2 A4:2 | D5:6 r:2 |
      E5:3 D5:1 C5:2 E5:2 | F#5:2 A5:2 D6:4 | B5:3 A5:1 F#5:2 D5:2 | G5:4 E5:4 |
      C5:2 E5:2 G5:2 C6:2 | B5:3 A5:1 F#5:2 A5:2 | G5:8 | r:8`);
    return {
      bpm: 70,
      bars: 16,
      parts: [
        { inst: "flute", notes: melody, gain: 0.45, pan: 0.1, send: 0.45 },
        { inst: "strings", notes: melody, gain: 0.14, pan: -0.2, send: 0.5, octave: -1, opts: { attack: 0.25 } },
        { inst: "pluck", notes: arpeggio(chords, { center: 59, steps: 2, shape: [0, 1, 2, 3, 4, 3, 2, 1] }), gain: 0.24, pan: -0.4, send: 0.45 },
        { inst: "strings", notes: pads(chords, { center: 55 }), gain: 0.12, pan: 0.35, send: 0.5 },
        { inst: "bell", notes: arpeggio(chords, { center: 76, steps: 0.5, shape: [2, 0] }), gain: 0.06, pan: 0.5, send: 0.6 },
        { inst: "bass", notes: bassLine(chords, [[0, 4, 1]], 38), gain: 0.28, send: 0.15 },
      ],
    };
  },
  // The Regent's Shadow (3.3): the north of Varnhold in winter. B minor, flute and bells over
  // harp and soft strings, a slow tread of drums in the snow.
  north: () => {
    const chords = parseChords("Bm G D A Bm G Em F# G D A Bm G Em F# F#");
    const melody = parseMelody(`
      F#5:3 E5:1 D5:2 B4:2 | D5:2 E5:2 G5:4 | F#5:3 A5:1 F#5:2 D5:2 | E5:6 r:2 |
      B5:3 A5:1 F#5:2 D5:2 | G5:2 F#5:2 E5:2 D5:2 | E5:3 F#5:1 G5:2 B5:2 | A#5:6 r:2 |
      B5:3 A5:1 G5:2 D5:2 | F#5:2 A5:2 D6:4 | C#6:3 B5:1 A5:2 E5:2 | F#5:6 D5:2 |
      G5:3 F#5:1 E5:2 D5:2 | E5:2 G5:2 B5:4 | C#6:3 B5:1 A#5:2 F#5:2 | F#5:6 r:2`);
    return {
      bpm: 100,
      bars: 16,
      parts: [
        { inst: "flute", notes: melody, gain: 0.46, pan: 0.15, send: 0.4 },
        { inst: "bell", notes: melody, octave: 1, gain: 0.06, pan: -0.3, send: 0.6 },
        { inst: "strings", notes: pads(chords, { center: 57 }), gain: 0.13, pan: -0.25, send: 0.45, opts: { attack: 0.3 } },
        { inst: "pluck", notes: arpeggio(chords, { center: 62, steps: 2, shape: [0, 1, 2, 1, 3, 2, 1, 2] }), gain: 0.18, pan: 0.4, send: 0.35 },
        { inst: "bass", notes: bassLine(chords, [[0, 2, 1], [2, 2, 5]], 35), gain: 0.32, send: 0.1 },
      ],
      drums: {
        hits: drums(16, { k: "x.......x.......", h: "....x.......x..." }, {
          7: { T: "x.......x...x.x." },
          15: { T: "x...x...x.x.x.x.", c: "x..............." },
        }),
        gains: { k: 0.4, h: 0.07, T: 0.35, c: 0.16 },
      },
    };
  },

  // The Bell Tower and the Sunken Cloister: a slow chant in D phrygian, choir and organ,
  // bells, timpani like a far-off door.
  temple: () => {
    const chords = parseChords("Dm Eb Dm C Dm Eb Gm A Bb Gm Dm Eb Dm C A A");
    const melody = parseMelody(`
      D5:4 F5:2 A5:2 | G5:4 Eb5:4 | F5:3 E5:1 D5:4 | E5:2 G5:2 C5:4 |
      A5:4 F5:2 D5:2 | Bb5:4 G5:2 Eb5:2 | D5:2 G5:2 Bb5:4 | A5:6 r:2 |
      D6:3 C6:1 Bb5:2 F5:2 | G5:4 D5:4 | F5:2 A5:2 D6:4 | Eb6:3 D6:1 Bb5:2 G5:2 |
      A5:4 F5:4 | G5:2 E5:2 C5:4 | C#5:3 E5:1 A5:4 | A4:6 r:2`, { octave: -1 });
    return {
      bpm: 80,
      bars: 16,
      parts: [
        { inst: "choir", notes: melody, gain: 0.3, pan: 0.05, send: 0.55 },
        { inst: "bell", notes: melody, octave: 1, gain: 0.08, pan: 0.35, send: 0.6 },
        { inst: "organ", notes: pads(chords, { center: 55, every: 2 }), gain: 0.12, pan: -0.3, send: 0.45 },
        { inst: "pad", notes: pads(chords, { center: 62 }), gain: 0.09, pan: 0.3, send: 0.55 },
        { inst: "bass", notes: bassLine(chords, [[0, 4, 1]], 33), gain: 0.34, send: 0.15 },
      ],
      drums: {
        hits: drums(16, { T: "X..............." }, {
          7: { T: "X.......x.x....." },
          15: { T: "X...x...X...x.x." },
        }),
        gains: { T: 0.4 },
      },
    };
  },

  // Orvel the Pale, in the Temple Below: F# minor, brass and choir over a racing ostinato.
  orvel: () => {
    const chords = parseChords("F#m D E C#m F#m D B C# D E F#m C#m D B C# C#7");
    const melody = parseMelody(`
      F#5:2 C#5:2 F#5:1 G#5:1 A5:2 | F#5:3 D5:1 A4:4 | B4:2 E5:2 G#5:2 B5:2 | G#5:2 E5:2 C#5:4 |
      F#5:2 A5:2 C#6:3 B5:1 | A5:2 F#5:2 D5:4 | D#5:2 F#5:2 B5:2 A5:2 | G#5:6 F5:2 |
      A5:3 F#5:1 D5:2 A5:2 | B5:3 G#5:1 E5:2 B4:2 | C#6:2 A5:2 F#5:2 C#5:2 | E5:3 D#5:1 C#5:2 G#5:2 |
      F#5:2 A5:2 D6:3 C#6:1 | B5:2 F#5:2 D#5:4 | F5:2 G#5:2 C#6:4 | B5:2 G#5:2 F5:2 C#5:2`, { octave: -1 });
    return {
      bpm: 152,
      bars: 16,
      parts: [
        { inst: "brass", notes: melody, gain: 0.5, pan: 0, send: 0.25 },
        { inst: "lead", notes: melody, gain: 0.12, pan: -0.15, send: 0.2, opts: { duty: 0.125, cutoff: 3200 }, octave: 1 },
        { inst: "choir", notes: pads(chords, { center: 64 }), gain: 0.13, pan: 0.3, send: 0.45 },
        { inst: "organ", notes: pads(chords, { center: 54, every: 2 }), gain: 0.11, pan: -0.3, send: 0.35 },
        { inst: "staccato", notes: ostinato(chords, { pattern: [0, 12, 7, 12, 0, 12, 8, 12], low: 42 }), gain: 0.17, pan: 0.25, send: 0.15 },
        { inst: "bass", notes: bassLine(chords, [[0, 0.5, 1], [0.5, 0.5, 1], [1, 0.5, 8], [1.5, 0.5, 1], [2, 0.5, 1], [2.5, 0.5, 5], [3, 0.5, 1], [3.5, 0.5, 8]], 34), gain: 0.4, send: 0.05 },
      ],
      drums: {
        hits: drums(16, { k: "x.x...x.x.x...x.", s: "....x.......x...", h: "xxxxxxxxxxxxxxxx" }, {
          0: { c: "x...............", T: "X..............." },
          3: { t: "........x.x.x.x." },
          7: { t: "x.x.x.x.x.x.xxxx", s: "................" },
          8: { c: "x...............", T: "X..............." },
          11: { t: "........x.x.x.x." },
          15: { T: "x.x.x.x.X.X.X.X.", s: "............xxxx" },
        }),
        gains: { k: 0.6, s: 0.4, h: 0.08, c: 0.28, t: 0.38, T: 0.5 },
      },
    };
  },
};
