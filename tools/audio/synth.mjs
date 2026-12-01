// Offline synthesizer: instruments, drums, effects and a mixer. Everything renders into
// Float32Arrays at SR; the songs and sound effects are built on top of this.

export const SR = 44100;

// --- helpers -------------------------------------------------------------------------

export const midi = (name) => {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note '${name}'`);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]];
  return 12 * (Number(m[3]) + 1) + base + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
};
export const freq = (n) => 440 * 2 ** (((typeof n === "string" ? midi(n) : n) - 69) / 12);

/** Deterministic noise. */
export function noiseGen(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** PolyBLEP correction for band-limited saw/pulse waves. */
function blep(t, dt) {
  if (t < dt) {
    t /= dt;
    return t + t - t * t - 1;
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

/** RBJ biquad filter, coefficients updatable per block. */
export class Biquad {
  constructor(type = "lowpass", f = 1000, q = 0.707) {
    this.type = type;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
    this.set(f, q);
  }
  set(f, q = this.q) {
    this.q = q;
    const w = (2 * Math.PI * Math.min(f, SR * 0.45)) / SR;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    let b0, b1, b2;
    if (this.type === "lowpass") [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
    else if (this.type === "highpass") [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
    else [b0, b1, b2] = [alpha, 0, -alpha]; // bandpass
    const a0 = 1 + alpha;
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** ADSR envelope value at time t (s) for a note held `hold` seconds. */
export function adsr(t, hold, { a = 0.01, d = 0.1, s = 0.7, r = 0.2 }) {
  if (t < 0) return 0;
  let v;
  if (t < a) v = t / a;
  else if (t < a + d) v = 1 - ((t - a) / d) * (1 - s);
  else v = s;
  if (t > hold) {
    const held = hold < a ? hold / a : hold < a + d ? 1 - ((hold - a) / d) * (1 - s) : s;
    v = held * Math.max(0, 1 - (t - hold) / r);
  }
  return v;
}

// --- instruments --------------------------------------------------------------------------
// Each returns a mono Float32Array for one note: (f Hz, hold seconds, velocity 0–1).

function osc(kind, f, n, { duty = 0.5, detune = 0, vibrato = 0, vibDelay = 0.25, phase0 = 0 } = {}) {
  const out = new Float32Array(n);
  let p = phase0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const vib = vibrato && t > vibDelay ? 1 + vibrato * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, (t - vibDelay) * 3) : 1;
    const dt = (f * (1 + detune) * vib) / SR;
    let v;
    if (kind === "sine") v = Math.sin(2 * Math.PI * p);
    else if (kind === "tri") v = 4 * Math.abs(p - 0.5) - 1;
    else if (kind === "saw") v = 2 * p - 1 - blep(p, dt);
    else {
      v = (p < duty ? 1 : -1) + blep(p, dt) - blep((p - duty + 1) % 1, dt);
    }
    out[i] = v;
    p += dt;
    if (p >= 1) p -= 1;
  }
  return out;
}

const len = (hold, r) => Math.ceil((hold + r) * SR);

export const INSTRUMENTS = {
  /** Bright square lead (GBA-ish but warmer): pulse with vibrato through a lowpass. */
  lead(f, hold, vel, { duty = 0.25, cutoff = 4200 } = {}) {
    const env = { a: 0.008, d: 0.12, s: 0.75, r: 0.12 };
    const n = len(hold, env.r);
    const a = osc("pulse", f, n, { duty, vibrato: 0.004 });
    const b = osc("pulse", f, n, { duty, detune: 0.003, vibrato: 0.004 });
    const lp = new Biquad("lowpass", cutoff, 0.8);
    for (let i = 0; i < n; i++) a[i] = lp.run((a[i] + b[i]) * 0.5) * adsr(i / SR, hold, env) * vel;
    return a;
  },
  /** Brass: saws with a filter that opens on the attack. */
  brass(f, hold, vel) {
    const env = { a: 0.04, d: 0.25, s: 0.8, r: 0.18 };
    const n = len(hold, env.r);
    const a = osc("saw", f, n, { vibrato: 0.003, vibDelay: 0.3 });
    const b = osc("saw", f, n, { detune: 0.004, vibrato: 0.003, vibDelay: 0.3 });
    const lp = new Biquad("lowpass", 800, 1.1);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      if (i % 32 === 0) lp.set(700 + 2600 * vel * Math.min(1, t / 0.06) * (0.6 + 0.4 * Math.exp(-t * 3)));
      a[i] = lp.run((a[i] + b[i]) * 0.5) * adsr(t, hold, env) * vel;
    }
    return a;
  },
  /** String section: several detuned saws, slow attack, soft lowpass. */
  strings(f, hold, vel, { attack = 0.18 } = {}) {
    const env = { a: attack, d: 0.3, s: 0.85, r: 0.45 };
    const n = len(hold, env.r);
    const out = new Float32Array(n);
    for (const [d, ph] of [[-0.006, 0.1], [0, 0.5], [0.0055, 0.8], [0.011, 0.3]]) {
      const o = osc("saw", f, n, { detune: d, vibrato: 0.0035, vibDelay: 0.1, phase0: ph });
      for (let i = 0; i < n; i++) out[i] += o[i] * 0.25;
    }
    const lp = new Biquad("lowpass", 2600, 0.6);
    const lp2 = new Biquad("lowpass", 3400, 0.6);
    for (let i = 0; i < n; i++) out[i] = lp2.run(lp.run(out[i])) * adsr(i / SR, hold, env) * vel;
    return out;
  },
  /** Warm pad for chords. */
  pad(f, hold, vel) {
    const env = { a: 0.4, d: 0.5, s: 0.8, r: 0.8 };
    const n = len(hold, env.r);
    const out = new Float32Array(n);
    for (const d of [-0.004, 0.004]) {
      const o = osc("saw", f, n, { detune: d });
      const t2 = osc("tri", f * 2, n, { detune: -d });
      for (let i = 0; i < n; i++) out[i] += o[i] * 0.35 + t2[i] * 0.15;
    }
    const lp = new Biquad("lowpass", 1400, 0.5);
    for (let i = 0; i < n; i++) out[i] = lp.run(out[i]) * adsr(i / SR, hold, env) * vel;
    return out;
  },
  /** Flute: sine with a little 2nd harmonic, breath noise and delayed vibrato. */
  flute(f, hold, vel) {
    const env = { a: 0.06, d: 0.1, s: 0.85, r: 0.15 };
    const n = len(hold, env.r);
    const s1 = osc("sine", f, n, { vibrato: 0.006, vibDelay: 0.2 });
    const s2 = osc("sine", f * 2, n, { vibrato: 0.006, vibDelay: 0.2 });
    const noise = noiseGen(Math.round(f));
    const bp = new Biquad("bandpass", f * 2, 2);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const breath = bp.run(noise()) * (0.25 * Math.exp(-t * 8) + 0.05);
      s1[i] = (s1[i] * 0.8 + s2[i] * 0.12 + breath) * adsr(t, hold, env) * vel;
    }
    return s1;
  },
  /** Plucked string (Karplus–Strong): harp / guitar. */
  pluck(f, hold, vel, { decay = 0.996, bright = 0.5 } = {}) {
    const n = Math.ceil((hold + 1.2) * SR);
    const out = new Float32Array(n);
    const period = Math.max(2, Math.round(SR / f));
    const buf = new Float32Array(period);
    const noise = noiseGen(Math.round(f * 7));
    const lp = new Biquad("lowpass", 1500 + bright * 4000, 0.7);
    for (let i = 0; i < period; i++) buf[i] = lp.run(noise());
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const cur = buf[idx];
      const next = buf[(idx + 1) % period];
      buf[idx] = (cur * (0.5 + bright * 0.1) + next * (0.5 - bright * 0.1)) * decay;
      out[i] = cur * vel * (i / SR > hold + 0.6 ? Math.max(0, 1 - (i / SR - hold - 0.6) / 0.6) : 1);
      idx = (idx + 1) % period;
    }
    return out;
  },
  /** FM bell / celesta. */
  bell(f, hold, vel, { ratio = 3.5, index = 2.5, decay = 2.2 } = {}) {
    const n = Math.ceil((hold + 1.5) * SR);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const env = Math.exp(-t * decay) * Math.min(1, t / 0.002);
      const mod = Math.sin(2 * Math.PI * f * ratio * t) * index * Math.exp(-t * 4);
      out[i] = Math.sin(2 * Math.PI * f * t + mod) * env * vel;
    }
    return out;
  },
  /** Bass: triangle plus a filtered saw for body. */
  bass(f, hold, vel) {
    const env = { a: 0.005, d: 0.15, s: 0.8, r: 0.08 };
    const n = len(hold, env.r);
    const tr = osc("tri", f, n);
    const sw = osc("saw", f, n);
    const lp = new Biquad("lowpass", 600, 0.9);
    for (let i = 0; i < n; i++) tr[i] = (tr[i] * 0.8 + lp.run(sw[i]) * 0.35) * adsr(i / SR, hold, env) * vel;
    return tr;
  },
  /** Pizzicato strings: short plucked low strings. */
  pizz(f, hold, vel) {
    return INSTRUMENTS.pluck(f, Math.min(hold, 0.15), vel, { decay: 0.99, bright: 0.2 });
  },
  /** Short, bowed string notes for ostinatos. */
  staccato(f, hold, vel) {
    const env = { a: 0.006, d: 0.08, s: 0.5, r: 0.06 };
    const h = Math.min(hold, 0.11);
    const n = len(h, env.r);
    const a = osc("saw", f, n);
    const b = osc("saw", f, n, { detune: 0.006 });
    const lp = new Biquad("lowpass", 2200, 0.8);
    for (let i = 0; i < n; i++) a[i] = lp.run((a[i] + b[i]) * 0.5) * adsr(i / SR, h, env) * vel;
    return a;
  },
  /** Organ: additive drawbars, for the villain's music. */
  organ(f, hold, vel) {
    const env = { a: 0.02, d: 0.05, s: 1, r: 0.12 };
    const n = len(hold, env.r);
    const out = new Float32Array(n);
    for (const [m, g] of [[0.5, 0.5], [1, 1], [2, 0.6], [3, 0.35], [4, 0.25], [6, 0.1]]) {
      const o = osc("sine", f * m, n, { vibrato: 0.002 });
      for (let i = 0; i < n; i++) out[i] += o[i] * g * 0.3;
    }
    for (let i = 0; i < n; i++) out[i] *= adsr(i / SR, hold, env) * vel;
    return out;
  },
  /** Choir-like "aah": detuned saws through two vowel formants. */
  choir(f, hold, vel) {
    const env = { a: 0.35, d: 0.3, s: 0.9, r: 0.6 };
    const n = len(hold, env.r);
    const src = new Float32Array(n);
    for (const d of [-0.007, -0.002, 0.003, 0.008]) {
      const o = osc("saw", f, n, { detune: d, vibrato: 0.005, vibDelay: 0.15 });
      for (let i = 0; i < n; i++) src[i] += o[i] * 0.25;
    }
    const f1 = new Biquad("bandpass", 800, 4);
    const f2 = new Biquad("bandpass", 1150, 5);
    const f3 = new Biquad("bandpass", 2900, 6);
    for (let i = 0; i < n; i++) src[i] = (f1.run(src[i]) + f2.run(src[i]) * 0.7 + f3.run(src[i]) * 0.3) * 2.2 * adsr(i / SR, hold, env) * vel;
    return src;
  },
};

// --- drums --------------------------------------------------------------------------------

export const DRUMS = {
  kick(vel = 1) {
    const n = Math.ceil(0.4 * SR);
    const out = new Float32Array(n);
    let p = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const f = 45 + 110 * Math.exp(-t * 28);
      p += f / SR;
      out[i] = (Math.sin(2 * Math.PI * p) * Math.exp(-t * 7) + (t < 0.004 ? 0.4 * (1 - t / 0.004) : 0)) * vel;
    }
    return out;
  },
  snare(vel = 1) {
    const n = Math.ceil(0.25 * SR);
    const out = new Float32Array(n);
    const noise = noiseGen(7);
    const hp = new Biquad("highpass", 900, 0.7);
    const lp = new Biquad("lowpass", 7000, 0.7);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const tone = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 30) * 0.5;
      out[i] = (lp.run(hp.run(noise())) * Math.exp(-t * 16) * 0.8 + tone) * vel;
    }
    return out;
  },
  hat(vel = 1, open = false) {
    const n = Math.ceil((open ? 0.35 : 0.06) * SR);
    const out = new Float32Array(n);
    const noise = noiseGen(11);
    const hp = new Biquad("highpass", 7000, 0.8);
    for (let i = 0; i < n; i++) out[i] = hp.run(noise()) * Math.exp((-i / SR) * (open ? 9 : 60)) * vel * 0.6;
    return out;
  },
  tom(vel = 1, pitch = 110) {
    const n = Math.ceil(0.45 * SR);
    const out = new Float32Array(n);
    let p = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      p += (pitch * (1 + 0.6 * Math.exp(-t * 20))) / SR;
      out[i] = Math.sin(2 * Math.PI * p) * Math.exp(-t * 7) * vel;
    }
    return out;
  },
  timpani(vel = 1, pitch = 73.4) {
    const n = Math.ceil(1.6 * SR);
    const out = new Float32Array(n);
    const noise = noiseGen(3);
    const lp = new Biquad("lowpass", 400, 0.7);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const f = pitch * (1 + 0.04 * Math.exp(-t * 10));
      const body = Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 1.5 * t) * Math.exp(-t * 3) + 0.3 * Math.sin(2 * Math.PI * f * 1.98 * t) * Math.exp(-t * 2);
      out[i] = (body * Math.exp(-t * 2.4) * 0.6 + lp.run(noise()) * Math.exp(-t * 25) * 0.5) * vel;
    }
    return out;
  },
  crash(vel = 1) {
    const n = Math.ceil(1.8 * SR);
    const out = new Float32Array(n);
    const noise = noiseGen(19);
    const hp = new Biquad("highpass", 4000, 0.6);
    for (let i = 0; i < n; i++) out[i] = hp.run(noise()) * Math.exp((-i / SR) * 2.2) * vel * 0.5;
    return out;
  },
};

// --- mixing -------------------------------------------------------------------------------

/** A stereo bus with a reverb send. */
export class Mix {
  constructor(seconds) {
    this.n = Math.ceil(seconds * SR);
    this.L = new Float32Array(this.n);
    this.R = new Float32Array(this.n);
    this.sendL = new Float32Array(this.n);
    this.sendR = new Float32Array(this.n);
  }
  /** Adds mono `buf` at time `at` (s), panned -1..1, with gain and reverb send. */
  add(buf, at, { gain = 1, pan = 0, send = 0.2 } = {}) {
    const start = Math.round(at * SR);
    const gl = Math.cos(((pan + 1) * Math.PI) / 4) * gain;
    const gr = Math.sin(((pan + 1) * Math.PI) / 4) * gain;
    for (let i = 0; i < buf.length; i++) {
      const j = start + i;
      if (j < 0 || j >= this.n) continue;
      const v = buf[i];
      this.L[j] += v * gl;
      this.R[j] += v * gr;
      this.sendL[j] += v * gl * send;
      this.sendR[j] += v * gr * send;
    }
  }
  /** Freeverb-style reverb of the send bus, mixed in. */
  reverb({ room = 0.84, damp = 0.25, wet = 1 } = {}) {
    const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
    const allpasses = [556, 441, 341, 225];
    const run = (input, spread) => {
      const out = new Float32Array(this.n);
      for (const c of combs) {
        const size = c + spread;
        const buf = new Float32Array(size);
        let idx = 0;
        let store = 0;
        for (let i = 0; i < this.n; i++) {
          const y = buf[idx];
          store = y * (1 - damp) + store * damp;
          buf[idx] = input[i] * 0.015 + store * room;
          out[i] += y;
          idx = (idx + 1) % size;
        }
      }
      for (const a of allpasses) {
        const size = a + spread;
        const buf = new Float32Array(size);
        let idx = 0;
        for (let i = 0; i < this.n; i++) {
          const b = buf[idx];
          const y = -out[i] + b;
          buf[idx] = out[i] + b * 0.5;
          out[i] = y;
          idx = (idx + 1) % size;
        }
      }
      return out;
    };
    const wl = run(this.sendL, 0);
    const wr = run(this.sendR, 23);
    for (let i = 0; i < this.n; i++) {
      this.L[i] += wl[i] * wet;
      this.R[i] += wr[i] * wet;
    }
  }
  /**
   * Mastering: a 35 Hz high-pass, loudness normalised to `rmsDb` (dBFS RMS) so all tracks
   * sit at the same level, then a gentle soft clip.
   */
  master(rmsDb = -19) {
    for (const ch of [this.L, this.R]) {
      const hp = new Biquad("highpass", 35, 0.7);
      for (let i = 0; i < this.n; i++) ch[i] = hp.run(ch[i]);
    }
    let sum = 0;
    for (let i = 0; i < this.n; i++) sum += this.L[i] ** 2 + this.R[i] ** 2;
    const rms = Math.sqrt(sum / (2 * this.n));
    const g = rms > 0 ? 10 ** (rmsDb / 20) / rms : 1;
    for (let i = 0; i < this.n; i++) {
      this.L[i] = Math.tanh(this.L[i] * g * 1.1) / Math.tanh(1.1);
      this.R[i] = Math.tanh(this.R[i] * g * 1.1) / Math.tanh(1.1);
    }
  }
}

/** 16-bit PCM WAV from one or two channels. */
export function wav(channels) {
  const n = channels[0].length;
  const ch = channels.length;
  const buf = Buffer.alloc(44 + n * ch * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * ch * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(ch, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * ch * 2, 28);
  buf.writeUInt16LE(ch * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * ch * 2, 40);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < ch; c++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(channels[c][i] * 32767))), 44 + (i * ch + c) * 2);
  return buf;
}
