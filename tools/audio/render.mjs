// Renders the soundtrack and sound effects into assets/ (run with `npm run audio`).
//   assets/music/<track>.mp3 + <track>.json (loop length)   via lame
//   assets/sfx/<name>.wav
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { DRUMS, INSTRUMENTS, Mix, SR, freq, noiseGen, wav } from "./synth.mjs";
import { SONGS } from "./songs.mjs";
import { SFX } from "./sfx.mjs";

const root = new URL("../../assets/", import.meta.url).pathname;
const only = process.argv.slice(2);
const DRUM_FN = { k: DRUMS.kick, s: DRUMS.snare, h: (v) => DRUMS.hat(v), o: (v) => DRUMS.hat(v, true), t: (v) => DRUMS.tom(v), T: (v) => DRUMS.timpani(v), c: DRUMS.crash };

/** Renders a song as a seamless loop: two passes, keeping the second (with the first's tails). */
export function renderSong(song) {
  const beat = 60 / song.bpm;
  const loop = song.bars * 4 * beat;
  const mix = new Mix(loop * 2 + 0.5);
  const jitter = noiseGen(42);
  for (const pass of [0, 1]) {
    for (const part of song.parts) {
      const cache = new Map();
      for (const n of part.notes) {
        const note = n.note + 12 * (part.octave ?? 0);
        const hold = n.len * beat * (part.legato ?? 0.92);
        const vel = 0.85 + 0.15 * jitter();
        const key = `${note}:${hold.toFixed(4)}`;
        if (!cache.has(key)) cache.set(key, INSTRUMENTS[part.inst](freq(note), hold, 1, part.opts));
        const buf = cache.get(key);
        const scaled = vel === 1 ? buf : buf.map((v) => v * vel);
        const gain = part.gain * (part.inst === "bass" ? 0.65 : 1);
        mix.add(scaled, pass * loop + n.start * beat + jitter() * 0.004, { gain, pan: part.pan ?? 0, send: part.send ?? 0.2 });
      }
    }
    for (const h of song.drums?.hits ?? []) {
      const buf = DRUM_FN[h.kind](h.vel);
      mix.add(buf, pass * loop + h.start * beat, { gain: (song.drums.gains[h.kind] ?? 0.4) * (h.kind === "k" ? 0.7 : 1), pan: h.kind === "h" ? 0.25 : 0, send: h.kind === "c" || h.kind === "T" ? 0.3 : 0.12 });
    }
  }
  mix.reverb({ room: 0.86, damp: 0.3, wet: 0.9 });
  // Keep the second pass.
  const start = Math.round(loop * SR);
  const n = Math.round(loop * SR);
  const L = mix.L.slice(start, start + n);
  const R = mix.R.slice(start, start + n);
  const out = Object.assign(new Mix(0), { n, L, R, sendL: new Float32Array(n), sendR: new Float32Array(n) });
  out.master(-19);
  return { L: out.L, R: out.R, loop: n / SR };
}

mkdirSync(`${root}music`, { recursive: true });
mkdirSync(`${root}sfx`, { recursive: true });
const tmp = `${root}music/.tmp.wav`;
for (const [id, make] of Object.entries(SONGS)) {
  if (only.length && !only.includes(id)) continue;
  const t0 = Date.now();
  const { L, R, loop } = renderSong(make());
  writeFileSync(tmp, wav([L, R]));
  execFileSync("lame", ["--quiet", "-V", "5", "--resample", "44.1", tmp, `${root}music/${id}.mp3`]);
  writeFileSync(`${root}music/${id}.json`, JSON.stringify({ loop: Number(loop.toFixed(6)) }) + "\n");
  console.log(`music/${id}.mp3  ${loop.toFixed(1)} s  (${((Date.now() - t0) / 1000).toFixed(1)} s to render)`);
}
rmSync(tmp, { force: true });
// Peak level per effect: interface sounds stay soft, fanfares and impacts are fuller.
const SFX_LEVEL = { cursor: 0.3, select: 0.45, cancel: 0.4, miss: 0.6, item: 0.6, heal: 0.65, phase: 0.7, swing: 0.45, arrow: 0.55, spell: 0.6 };
for (const [id, make] of Object.entries(SFX)) {
  if (only.length && !only.includes(id)) continue;
  const buf = make();
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  const g = max > 0 ? (SFX_LEVEL[id] ?? 0.85) / max : 1;
  writeFileSync(`${root}sfx/${id}.wav`, wav([buf.map((v) => v * g)]));
}
console.log(`sfx: ${Object.keys(SFX).filter((id) => !only.length || only.includes(id)).length} sounds`);
