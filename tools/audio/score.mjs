// Score notation and arrangement helpers.
//
//   melody: "E5:2 G5:2 C6:3 B5:1 | ..."   note:length in eighth notes, "r" = rest, "|" = bar line
//   chords: "C G/B Am F"                   one chord per bar ("C:2" = two bars)
//
// Accompaniment (bass, arpeggios, pads, ostinatos, drums) is generated from the chords.

import { midi } from "./synth.mjs";

/** Parses a melody into notes with start/length in beats (quarter notes). */
export function parseMelody(text, { octave = 0 } = {}) {
  const notes = [];
  let t = 0;
  for (const bar of text.split("|")) {
    let barLen = 0;
    for (const tok of bar.trim().split(/\s+/).filter(Boolean)) {
      const [name, l] = tok.split(":");
      const beats = Number(l ?? 1) / 2;
      if (name !== "r") notes.push({ note: midi(name) + 12 * octave, start: t, len: beats });
      t += beats;
      barLen += beats;
    }
    if (bar.trim() && Math.abs(barLen - 4) > 1e-9) throw new Error(`Bar of ${barLen} beats: "${bar.trim()}"`);
  }
  return notes;
}

const QUALITY = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  7: [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
};

/** Parses chords: one per bar, "Am:2" lasts two bars; "C/E" has a bass note. */
export function parseChords(text) {
  const chords = [];
  let t = 0;
  for (const tok of text.trim().split(/\s+/)) {
    const [sym, bars] = tok.split(":");
    const m = /^([A-G](?:#|b)?)(maj7|m7|sus4|sus2|dim|aug|m|7)?(?:\/([A-G](?:#|b)?))?$/.exec(sym);
    if (!m) throw new Error(`Bad chord '${sym}'`);
    const root = midi(`${m[1]}3`) % 12;
    const tones = QUALITY[m[2] ?? ""].map((i) => (root + i) % 12);
    const bass = m[3] ? midi(`${m[3]}3`) % 12 : root;
    const len = 4 * Number(bars ?? 1);
    chords.push({ root, tones, bass, start: t, len });
    t += len;
  }
  return chords;
}

/** The pitch class `pc` placed in the octave nearest to MIDI note `near`. */
const place = (pc, near) => {
  let n = near - ((near - pc) % 12 + 12) % 12;
  if (near - n > 6) n += 12;
  return n;
};

/** Close-voiced chord around `center` (MIDI). */
export const voicing = (chord, center = 60) => chord.tones.map((pc) => place(pc, center)).sort((a, b) => a - b);

/** Bass notes: `pattern` lists [beat, length, interval] per bar ("5" = fifth, "8" = octave). */
export function bassLine(chords, pattern = [[0, 2, 1], [2, 2, 1]], low = 40) {
  const out = [];
  for (const c of chords)
    for (let bar = 0; bar < c.len / 4; bar++)
      for (const [beat, len, iv] of pattern) {
        const base = place(c.bass, low + 6);
        const n = iv === 5 ? place((c.root + 7) % 12, base + 5) : iv === 8 ? base + 12 : iv === 3 ? place(c.tones[1], base + 3) : base;
        out.push({ note: n, start: c.start + bar * 4 + beat, len });
      }
  return out;
}

/** Arpeggio through the chord's tones; `steps` per beat, `shape` indexes into the voicing (+ octave). */
export function arpeggio(chords, { center = 64, steps = 2, shape = [0, 1, 2, 3, 2, 1], len = null } = {}) {
  const out = [];
  for (const c of chords) {
    const v = voicing(c, center);
    const tones = [...v, v[0] + 12, v[1] + 12, v[2] + 12];
    const total = c.len * steps;
    for (let i = 0; i < total; i++) out.push({ note: tones[shape[i % shape.length]], start: c.start + i / steps, len: len ?? 1 / steps });
  }
  return out;
}

/** Sustained chords (one note per chord tone). */
export function pads(chords, { center = 60, every = null } = {}) {
  const out = [];
  for (const c of chords) {
    const span = every ?? c.len;
    for (let t = 0; t < c.len; t += span) for (const n of voicing(c, center)) out.push({ note: n, start: c.start + t, len: span });
  }
  return out;
}

/** Repeated short notes on the chord (root/fifth/octave), e.g. a string ostinato. */
export function ostinato(chords, { pattern = [0, 0, 7, 0, 12, 0, 7, 0], steps = 4, low = 50 } = {}) {
  const out = [];
  for (const c of chords) {
    const base = place(c.root, low + 6);
    for (let i = 0; i < c.len * steps; i++) {
      const iv = pattern[i % pattern.length];
      if (iv === null) continue;
      out.push({ note: base + iv, start: c.start + i / steps, len: 1 / steps });
    }
  }
  return out;
}

/**
 * Drum hits from step patterns: { k: "x...x...", s: "....x..." } with 16 steps per bar,
 * repeated for `bars`; `fills` maps a bar index to replacement patterns.
 */
export function drums(bars, pattern, fills = {}) {
  const hits = [];
  for (let b = 0; b < bars; b++) {
    const p = { ...pattern, ...(fills[b] ?? {}) };
    for (const [kind, steps] of Object.entries(p))
      [...steps].forEach((ch, i) => {
        if (ch === "." || ch === " ") return;
        hits.push({ kind, vel: ch === "X" ? 1 : ch === "x" ? 0.8 : 0.45, start: b * 4 + i / 4 });
      });
  }
  return hits;
}
