// Sound effects: short layered sounds built from the same instruments and drums.
import { Biquad, DRUMS, INSTRUMENTS, Mix, SR, freq, noiseGen } from "./synth.mjs";

/** Renders into a small stereo mix with reverb and folds it to mono. */
function render(seconds, draw, reverb = 0.5) {
  const m = new Mix(seconds);
  draw((buf, at, opts) => m.add(buf, at, opts));
  if (reverb > 0) m.reverb({ room: 0.7, damp: 0.4, wet: reverb });
  const out = new Float32Array(m.n);
  const fade = Math.round(0.03 * SR);
  for (let i = 0; i < m.n; i++) out[i] = ((m.L[i] + m.R[i]) / 2) * (i > m.n - fade ? (m.n - i) / fade : 1);
  return out;
}

/** Filtered noise with an envelope and a sweeping band. */
function noise(seconds, { from = 800, to = from, q = 1, type = "bandpass", attack = 0.002, decay = 10, seed = 1 } = {}) {
  const n = Math.ceil(seconds * SR);
  const out = new Float32Array(n);
  const rnd = noiseGen(seed);
  const f = new Biquad(type, from, q);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    if (i % 32 === 0) f.set(from * (to / from) ** (t / seconds), q);
    out[i] = f.run(rnd()) * Math.min(1, t / attack) * Math.exp(-t * decay);
  }
  return out;
}

/** A pitched blip: sine/triangle with a quick pitch glide. */
function blip(f1, f2, seconds, { wave = "sine", decay = 25 } = {}) {
  const n = Math.ceil(seconds * SR);
  const out = new Float32Array(n);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    p += (f1 * (f2 / f1) ** Math.min(1, t / seconds)) / SR;
    const v = wave === "sine" ? Math.sin(2 * Math.PI * p) : 4 * Math.abs((p % 1) - 0.5) - 1;
    out[i] = v * Math.min(1, t / 0.002) * Math.exp(-t * decay);
  }
  return out;
}

const chord = (add, inst, notes, at, hold, opts) => notes.forEach((n, i) => add(INSTRUMENTS[inst](freq(n), hold, 1), at, { gain: 0.35, pan: (i - 1) * 0.3, send: 0.3, ...opts }));

export const SFX = {
  cursor: () => render(0.08, (add) => {
    add(blip(1900, 1700, 0.05, { decay: 70 }), 0, { gain: 0.5 });
    add(noise(0.02, { from: 5000, decay: 200 }), 0, { gain: 0.2 });
  }, 0),
  select: () => render(0.3, (add) => {
    add(INSTRUMENTS.bell(freq("A5"), 0.05, 1, { index: 1.2, decay: 14 }), 0, { gain: 0.5 });
    add(INSTRUMENTS.bell(freq("E6"), 0.05, 1, { index: 1.2, decay: 12 }), 0.05, { gain: 0.5 });
  }, 0.2),
  cancel: () => render(0.25, (add) => {
    add(INSTRUMENTS.bell(freq("E5"), 0.05, 1, { index: 1, decay: 14 }), 0, { gain: 0.5 });
    add(INSTRUMENTS.bell(freq("A4"), 0.05, 1, { index: 1, decay: 12 }), 0.05, { gain: 0.5 });
  }, 0.15),
  hit: () => render(0.45, (add) => {
    add(noise(0.12, { from: 2500, to: 900, q: 0.8, decay: 22, seed: 3 }), 0, { gain: 1 }); // slash
    add(blip(140, 45, 0.25, { decay: 14 }), 0.01, { gain: 0.9 }); // body thump
    add(noise(0.2, { from: 300, type: "lowpass", decay: 18, seed: 4 }), 0.01, { gain: 0.8 });
  }, 0.25),
  crit: () => render(0.9, (add) => {
    add(noise(0.25, { from: 600, to: 4000, q: 1.2, attack: 0.15, decay: 2, seed: 8 }), 0, { gain: 0.5 }); // wind-up
    add(noise(0.15, { from: 3200, to: 900, q: 0.8, decay: 16, seed: 5 }), 0.2, { gain: 1.1 });
    add(blip(160, 40, 0.35, { decay: 9 }), 0.2, { gain: 1 });
    add(DRUMS.crash(0.8), 0.2, { gain: 0.35 });
    add(INSTRUMENTS.bell(1250, 0.1, 1, { ratio: 1.41, index: 3, decay: 6 }), 0.2, { gain: 0.35 }); // metallic ring
  }, 0.4),
  // Battle screen: a blade cutting the air as a fighter dashes in.
  swing: () => render(0.3, (add) => {
    add(noise(0.18, { from: 700, to: 2600, q: 1.6, attack: 0.04, decay: 14, seed: 31 }), 0, { gain: 1 });
    add(noise(0.08, { from: 5000, q: 2, decay: 40, seed: 32 }), 0.07, { gain: 0.25 });
  }, 0.15),
  // A bowstring's twang, then the arrow's hiss.
  arrow: () => render(0.45, (add) => {
    add(blip(220, 180, 0.18, { wave: "triangle", decay: 20 }), 0, { gain: 0.9 });
    add(noise(0.05, { from: 2000, q: 3, decay: 60, seed: 33 }), 0, { gain: 0.4 });
    add(noise(0.3, { from: 3000, to: 1500, q: 2, attack: 0.05, decay: 8, seed: 34 }), 0.04, { gain: 0.5 });
  }, 0.2),
  // A spell gathering: a rising shimmer over a soft swell.
  spell: () => render(0.7, (add) => {
    ["E5", "B5", "E6", "G#6"].forEach((n, i) => add(INSTRUMENTS.bell(freq(n), 0.06, 1, { index: 2, decay: 7 }), i * 0.05, { gain: 0.3, pan: (i - 1.5) * 0.3, send: 0.5 }));
    add(noise(0.5, { from: 800, to: 5000, q: 1.5, attack: 0.25, decay: 4, seed: 35 }), 0, { gain: 0.45 });
    add(blip(200, 600, 0.4, { wave: "triangle", decay: 6 }), 0, { gain: 0.3 });
  }, 0.5),
  miss: () => render(0.4, (add) => {
    add(noise(0.3, { from: 500, to: 3500, q: 2, attack: 0.08, decay: 6, seed: 9 }), 0, { gain: 1 });
  }, 0.2),
  death: () => render(1.6, (add) => {
    add(INSTRUMENTS.brass(freq("A3"), 0.5, 0.6), 0, { gain: 0.3 });
    const n = Math.ceil(1.1 * SR);
    const fall = new Float32Array(n);
    let p = 0;
    const lp = new Biquad("lowpass", 900, 0.7);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      p += (330 * 2 ** (-t * 2.4)) / SR;
      fall[i] = lp.run((p % 1) * 2 - 1) * Math.exp(-t * 2.2);
    }
    add(fall, 0.05, { gain: 0.5 });
    add(noise(1.2, { from: 200, type: "lowpass", attack: 0.05, decay: 3, seed: 12 }), 0, { gain: 0.6 });
    add(INSTRUMENTS.bell(freq("D4"), 0.2, 1, { ratio: 2.76, index: 1.5, decay: 1.8 }), 0.25, { gain: 0.3 });
  }, 0.6),
  heal: () => render(1.4, (add) => {
    ["C6", "E6", "G6", "C7", "E7"].forEach((n, i) => add(INSTRUMENTS.bell(freq(n), 0.1, 1, { index: 1.2, decay: 3 }), i * 0.07, { gain: 0.35, pan: (i - 2) * 0.25, send: 0.5 }));
    chord(add, "pad", ["C5", "E5", "G5"], 0, 0.5, { gain: 0.25 });
    add(noise(0.9, { from: 6000, to: 9000, q: 1, attack: 0.3, decay: 3, seed: 21 }), 0, { gain: 0.15 }); // shimmer
  }, 0.8),
  levelup: () => render(1.8, (add) => {
    ["C5", "E5", "G5", "C6"].forEach((n, i) => add(INSTRUMENTS.brass(freq(n), 0.12, 0.9), i * 0.1, { gain: 0.45 }));
    chord(add, "brass", ["C5", "E5", "G5", "C6"], 0.42, 0.6, { gain: 0.3 });
    ["G6", "C7", "E7"].forEach((n, i) => add(INSTRUMENTS.bell(freq(n), 0.1, 1, { index: 1, decay: 3 }), 0.42 + i * 0.06, { gain: 0.25 }));
    add(DRUMS.timpani(0.8, freq("C2")), 0.42, { gain: 0.5 });
  }, 0.5),
  phase: () => render(1.2, (add) => {
    chord(add, "brass", ["G4", "C5", "E5"], 0, 0.12, { gain: 0.35 });
    chord(add, "brass", ["A4", "D5", "F5"], 0.16, 0.45, { gain: 0.4 });
    add(DRUMS.timpani(0.9, freq("D2")), 0.16, { gain: 0.6 });
    add(DRUMS.crash(0.6), 0.16, { gain: 0.25 });
  }, 0.5),
  item: () => render(1.0, (add) => {
    ["G5", "C6", "E6", "G6"].forEach((n, i) => add(INSTRUMENTS.bell(freq(n), 0.1, 1, { index: 1.4, decay: 3.5 }), i * 0.08, { gain: 0.4, pan: (i - 1.5) * 0.3 }));
  }, 0.6),
  victory: () => render(4.2, (add) => {
    const melody = [["G4", 0, 0.15], ["C5", 0.18, 0.15], ["E5", 0.36, 0.15], ["G5", 0.54, 0.5], ["F5", 1.1, 0.15], ["A5", 1.28, 0.15], ["G5", 1.46, 0.3], ["C6", 1.8, 1.4]];
    for (const [n, at, hold] of melody) {
      add(INSTRUMENTS.brass(freq(n), hold, 1), at, { gain: 0.5, send: 0.3 });
      add(INSTRUMENTS.lead(freq(n) * 2, hold, 1, { duty: 0.25, cutoff: 3500 }), at, { gain: 0.12 });
    }
    chord(add, "strings", ["C4", "E4", "G4"], 0, 1.0, { gain: 0.2 });
    chord(add, "strings", ["F4", "A4", "C5"], 1.1, 0.6, { gain: 0.2 });
    chord(add, "strings", ["E4", "G4", "C5"], 1.8, 1.6, { gain: 0.25 });
    for (let i = 0; i < 8; i++) add(DRUMS.timpani(0.4 + i * 0.07, freq("G1")), 1.1 + i * 0.08, { gain: 0.35 });
    add(DRUMS.timpani(1, freq("C2")), 1.8, { gain: 0.6 });
    add(DRUMS.crash(1), 1.8, { gain: 0.35 });
    add(INSTRUMENTS.bass(freq("C2"), 1.4, 1), 1.8, { gain: 0.4 });
  }, 0.7),
  defeat: () => render(4.5, (add) => {
    const melody = [["E5", 0, 0.5], ["D5", 0.6, 0.5], ["C5", 1.2, 0.5], ["B4", 1.8, 0.4], ["A4", 2.3, 1.6]];
    for (const [n, at, hold] of melody) add(INSTRUMENTS.flute(freq(n), hold, 1), at, { gain: 0.45, send: 0.5 });
    chord(add, "strings", ["A3", "C4", "E4"], 0, 1.1, { gain: 0.22 });
    chord(add, "strings", ["F3", "A3", "D4"], 1.2, 1.0, { gain: 0.22 });
    chord(add, "strings", ["E3", "G#3", "B3"], 1.8, 0.4, { gain: 0.22 });
    chord(add, "strings", ["A2", "E3", "A3", "C4"], 2.3, 1.6, { gain: 0.26 });
    add(DRUMS.timpani(0.6, freq("A1")), 2.3, { gain: 0.4 });
  }, 0.9),
};
