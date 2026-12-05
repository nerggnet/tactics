// Sound effects and music. Everything is synthesized with the Web Audio API by
// default (no files needed); files dropped into assets/sfx/<name>.{ogg,mp3,wav} or
// assets/music/<track>.{ogg,mp3,wav} replace the synthesized version.
//
// Browsers only allow audio after a user gesture, so nothing plays until unlock().

import { noteFrequency, SONGS, SYNTH_FOR, type Song, type Track } from "./songs";

export type Sfx =
  | "cursor"
  | "select"
  | "cancel"
  | "hit"
  | "crit"
  | "miss"
  | "swing"
  | "arrow"
  | "spell"
  | "death"
  | "heal"
  | "levelup"
  | "phase"
  | "item"
  | "victory"
  | "defeat";

const byName = (files: Record<string, string>): Map<string, string> =>
  new Map(Object.entries(files).map(([path, url]) => [path.split("/").pop()!.replace(/\.\w+$/, ""), url]));

const SFX_FILES = byName(
  import.meta.glob("../../assets/sfx/*.{ogg,mp3,wav}", { eager: true, query: "?url", import: "default" }) as Record<string, string>,
);
const MUSIC_FILES = byName(
  import.meta.glob("../../assets/music/*.{ogg,mp3,wav}", { eager: true, query: "?url", import: "default" }) as Record<string, string>,
);
/** Loop lengths (seconds) rendered next to the music files: assets/music/<track>.json. */
const MUSIC_LOOPS = new Map(
  Object.entries(import.meta.glob("../../assets/music/*.json", { eager: true, import: "default" }) as Record<string, { loop?: number }>).map(
    ([path, meta]) => [path.split("/").pop()!.replace(/\.json$/, ""), meta.loop],
  ),
);

/**
 * A quiet loop under the music for the weather (3.3), synthesized: wind in a sandstorm, a hiss
 * of snow, surf where a tide comes and goes, and far-off bells. It follows the sound volume.
 */
export type Ambience = "wind" | "snow" | "surf" | "bells";

type Tone = { wave: OscillatorType | "noise"; from: number; to?: number; at?: number; dur: number; gain?: number };

/** Synthesized effects: each is a few short tones (frequencies in Hz, times in seconds). */
const SYNTH: Record<Sfx, Tone[]> = {
  cursor: [{ wave: "square", from: 880, dur: 0.025, gain: 0.25 }],
  select: [{ wave: "square", from: 660, to: 990, dur: 0.06 }],
  cancel: [{ wave: "square", from: 440, to: 300, dur: 0.07 }],
  hit: [
    { wave: "noise", from: 0, dur: 0.12, gain: 0.8 },
    { wave: "square", from: 140, to: 70, dur: 0.1 },
  ],
  crit: [
    { wave: "noise", from: 0, dur: 0.25, gain: 1 },
    { wave: "square", from: 240, to: 60, dur: 0.3 },
  ],
  miss: [{ wave: "triangle", from: 500, to: 1100, dur: 0.14, gain: 0.5 }],
  swing: [{ wave: "noise", from: 0, dur: 0.1, gain: 0.35 }],
  arrow: [
    { wave: "triangle", from: 220, to: 180, dur: 0.08, gain: 0.6 },
    { wave: "noise", from: 0, at: 0.04, dur: 0.15, gain: 0.25 },
  ],
  spell: [660, 990, 1320].map((f, i) => ({ wave: "sine" as const, from: f, to: f * 1.5, at: i * 0.05, dur: 0.15, gain: 0.4 })),
  death: [{ wave: "square", from: 320, to: 50, dur: 0.6, gain: 0.7 }],
  heal: [523, 659, 784, 1046].map((f, i) => ({ wave: "sine" as const, from: f, at: i * 0.07, dur: 0.12 })),
  levelup: [523, 659, 784, 1046, 1318].map((f, i) => ({ wave: "square" as const, from: f, at: i * 0.08, dur: 0.1, gain: 0.6 })),
  phase: [
    { wave: "square", from: 392, dur: 0.1, gain: 0.6 },
    { wave: "square", from: 523, at: 0.11, dur: 0.18, gain: 0.6 },
  ],
  item: [
    { wave: "square", from: 784, dur: 0.07, gain: 0.5 },
    { wave: "square", from: 1046, at: 0.08, dur: 0.12, gain: 0.5 },
  ],
  victory: [523, 659, 784, 1046, 784, 1046].map((f, i) => ({ wave: "square" as const, from: f, at: i * 0.12, dur: i === 5 ? 0.5 : 0.11, gain: 0.6 })),
  defeat: [392, 349, 311, 262].map((f, i) => ({ wave: "triangle" as const, from: f, at: i * 0.25, dur: 0.3 })),
};

const MUSIC_LEVEL = 0.09; // synthesized chiptune
const FILE_MUSIC_LEVEL = 0.5; // rendered music files (mastered to about -14 LUFS)
const SFX_LEVEL = 0.35; // synthesized effects
const FILE_SFX_LEVEL = 1.6; // effect files (already levelled per effect; the sfx bus is at SFX_LEVEL)
const CROSSFADE_S = 0.6;
/** The ambience bus, relative to the effects bus. */
const AMBIENCE_LEVEL = 0.55;
const LOOKAHEAD_S = 0.15;

class AudioEngine {
  private muted = false;
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private musicVolume = 6;
  private sfxVolume = 7;

  private wanted: Track | null = null;
  private playing: Track | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** The music file currently playing, with its own gain for crossfades. */
  private fileMusic: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private readonly musicBuffers = new Map<string, Promise<AudioBuffer | null>>();

  private ambienceWanted: Ambience | null = null;
  /** The ambience playing, and how to fade it out. */
  private ambiencePlaying: { kind: Ambience; stop: () => void } | null = null;
  /** Four seconds of noise for the ambience loops (the effects' half second would flutter). */
  private longNoise: AudioBuffer | null = null;

  /** Starts audio; call from a user gesture (any key press). Safe to call repeatedly. */
  unlock(): void {
    if (typeof AudioContext === "undefined") return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.musicGain.connect(this.ctx.destination);
      this.sfxGain.connect(this.ctx.destination);
      this.noise = this.makeNoise(this.ctx);
      this.applyVolumes();
      void this.loadSfxFiles(this.ctx);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    if (this.wanted && this.playing !== this.wanted) this.startMusic(this.wanted);
    if (this.ambienceWanted && this.ambiencePlaying?.kind !== this.ambienceWanted) this.startAmbience(this.ambienceWanted);
  }

  /** Switches the weather sound (null = none). Starts once audio is unlocked. */
  ambience(kind: Ambience | null): void {
    this.ambienceWanted = kind;
    if (this.ambiencePlaying?.kind === kind) return;
    this.ambiencePlaying?.stop();
    this.ambiencePlaying = null;
    if (kind && this.ctx) this.startAmbience(kind);
  }

  /** The ambience being played (for tests: null before audio is unlocked). */
  get currentAmbience(): Ambience | null {
    return this.ambienceWanted;
  }

  private startAmbience(kind: Ambience): void {
    const ctx = this.ctx!;
    this.ambiencePlaying?.stop();
    const bus = ctx.createGain();
    const now = ctx.currentTime;
    bus.gain.setValueAtTime(0, now);
    bus.gain.linearRampToValueAtTime(AMBIENCE_LEVEL, now + 1.5);
    bus.connect(this.sfxGain!);
    const sources: AudioScheduledSourceNode[] = [];
    let timer: ReturnType<typeof setInterval> | null = null;

    /** Looping noise through a filter, its level (and the filter) swaying with slow LFOs. */
    const noise = (type: BiquadFilterType, freq: number, q: number, level: number, sway: number, rate: number, sweep = 0) => {
      this.longNoise ??= this.makeNoise(ctx, 4);
      const src = ctx.createBufferSource();
      src.buffer = this.longNoise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const amp = ctx.createGain();
      amp.gain.value = level;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.value = sway;
      lfo.connect(depth).connect(amp.gain);
      if (sweep) {
        const lfo2 = ctx.createOscillator();
        lfo2.frequency.value = rate * 0.61;
        const width = ctx.createGain();
        width.gain.value = sweep;
        lfo2.connect(width).connect(filter.frequency);
        lfo2.start();
        sources.push(lfo2);
      }
      src.connect(filter).connect(amp).connect(bus);
      src.start();
      lfo.start();
      sources.push(src, lfo);
    };

    if (kind === "wind") {
      noise("bandpass", 520, 0.8, 0.55, 0.35, 0.13, 320);
      noise("highpass", 2600, 0.5, 0.08, 0.05, 0.21);
    } else if (kind === "snow") {
      noise("highpass", 3800, 0.5, 0.12, 0.04, 0.05);
      noise("bandpass", 300, 0.6, 0.1, 0.06, 0.07, 80);
    } else if (kind === "surf") {
      noise("lowpass", 650, 0.6, 0.32, 0.3, 0.11, 250);
    } else {
      // A bell every few seconds: a struck tone with inharmonic partials, far away.
      const notes = [392, 523.25, 440, 349.23];
      let i = 0;
      let next = now + 0.8;
      const strike = () => {
        while (next < ctx.currentTime + 1) {
          const f = notes[i % notes.length]!;
          for (const [ratio, gain, decay] of [[1, 0.22, 3.5], [2.76, 0.08, 2], [5.4, 0.04, 1.2]] as const) {
            this.tone(ctx, bus, { wave: "sine", from: f * ratio, dur: decay, gain }, next);
          }
          i++;
          next += i % 4 === 0 ? 7 : 3.2;
        }
      };
      strike();
      timer = setInterval(strike, 250);
    }

    this.ambiencePlaying = {
      kind,
      stop: () => {
        if (timer) clearInterval(timer);
        const t = ctx.currentTime;
        bus.gain.cancelScheduledValues(t);
        bus.gain.setValueAtTime(bus.gain.value, t);
        bus.gain.linearRampToValueAtTime(0, t + 1);
        for (const src of sources) src.stop(t + 1.05);
        setTimeout(() => bus.disconnect(), 1500);
      },
    };
  }

  setVolumes(music: number, sfx: number): void {
    this.musicVolume = music;
    this.sfxVolume = sfx;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (this.musicGain) this.musicGain.gain.value = (this.musicVolume / 10) * MUSIC_LEVEL;
    if (this.sfxGain) this.sfxGain.gain.value = (this.sfxVolume / 10) * SFX_LEVEL;
  }

  /** Runs `fn` with sound effects muted (e.g. skipping to the end of an animation). */
  silently(fn: () => void): void {
    this.muted = true;
    try {
      fn();
    } finally {
      this.muted = false;
    }
  }

  play(sfx: Sfx): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain || this.sfxVolume === 0 || this.muted) return;
    const buffer = this.buffers.get(sfx);
    if (buffer) {
      const src = ctx.createBufferSource();
      const level = ctx.createGain();
      level.gain.value = FILE_SFX_LEVEL;
      src.buffer = buffer;
      src.connect(level).connect(this.sfxGain);
      src.start();
      return;
    }
    const t0 = ctx.currentTime + 0.005;
    for (const tone of SYNTH[sfx]) this.tone(ctx, this.sfxGain, tone, t0);
  }

  /** Switches the background music (null = silence). Starts once audio is unlocked. */
  music(track: Track | null): void {
    this.wanted = track;
    if (track === this.playing) return;
    this.stopMusic();
    if (track && this.ctx) this.startMusic(track);
  }

  private stopMusic(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const old = this.fileMusic;
    if (old && this.ctx) {
      // Fade out rather than cut.
      const now = this.ctx.currentTime;
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0, now + CROSSFADE_S);
      old.source.stop(now + CROSSFADE_S + 0.05);
    }
    this.fileMusic = null;
    this.playing = null;
  }

  private startMusic(track: Track): void {
    this.stopMusic();
    this.playing = track;
    const file = MUSIC_FILES.get(track);
    if (file) {
      void this.playFile(track, file);
      return;
    }
    this.sequence(SONGS[SYNTH_FOR[track]]);
  }

  /** Decodes a music file once (cached) and loops it gaplessly, fading in. */
  private async playFile(track: Track, url: string): Promise<void> {
    const ctx = this.ctx!;
    if (!this.musicBuffers.has(url)) {
      this.musicBuffers.set(
        url,
        fetch(url)
          .then((r) => r.arrayBuffer())
          .then((data) => ctx.decodeAudioData(data))
          .catch((e: unknown) => {
            console.warn(`Could not load music '${track}'`, e);
            return null;
          }),
      );
    }
    const buffer = await this.musicBuffers.get(url)!;
    if (this.playing !== track || this.fileMusic) return; // switched away while loading
    if (!buffer) {
      this.sequence(SONGS[SYNTH_FOR[track]]);
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const loop = MUSIC_LOOPS.get(track);
    if (loop && loop <= buffer.duration + 0.01) {
      source.loopStart = 0;
      source.loopEnd = Math.min(loop, buffer.duration);
    }
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(FILE_MUSIC_LEVEL / MUSIC_LEVEL, now + CROSSFADE_S);
    source.connect(gain).connect(this.musicGain!);
    source.start();
    this.fileMusic = { source, gain };
  }

  /** A tiny look-ahead step sequencer for the synthesized songs. */
  private sequence(song: Song): void {
    const ctx = this.ctx!;
    const out = this.musicGain!;
    const step = 60 / song.bpm / 2; // eighth notes
    const channels: Array<{ steps: string[]; wave: OscillatorType; gain: number }> = [
      { steps: song.lead.split(" "), wave: "square", gain: 0.5 },
      { steps: song.bass.split(" "), wave: "triangle", gain: 1 },
    ];
    const drums = song.drums?.split(" ") ?? [];
    const length = channels[0]!.steps.length;
    let index = 0;
    let next = ctx.currentTime + 0.05;

    const schedule = () => {
      while (next < ctx.currentTime + LOOKAHEAD_S) {
        const i = index % length;
        for (const ch of channels) {
          const freq = noteFrequency(ch.steps[i]!);
          if (freq === null) continue;
          let held = 1;
          while (ch.steps[(i + held) % length] === "-" && held < length) held++;
          this.tone(ctx, out, { wave: ch.wave, from: freq, dur: held * step * 0.92, gain: ch.gain }, next);
        }
        const d = drums[i];
        if (d === "k") this.tone(ctx, out, { wave: "sine", from: 150, to: 40, dur: 0.12, gain: 1.6 }, next);
        if (d === "s") this.tone(ctx, out, { wave: "noise", from: 0, dur: 0.09, gain: 0.7 }, next);
        if (d === "h") this.tone(ctx, out, { wave: "noise", from: 0, dur: 0.025, gain: 0.25 }, next);
        index++;
        next += step;
      }
    };
    schedule();
    this.timer = setInterval(schedule, 25);
  }

  private tone(ctx: AudioContext, out: AudioNode, t: Tone, start: number): void {
    const at = start + (t.at ?? 0);
    const env = ctx.createGain();
    const peak = t.gain ?? 1;
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(peak, at + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, at + t.dur);
    env.connect(out);

    let src: AudioScheduledSourceNode;
    if (t.wave === "noise") {
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      src = n;
    } else {
      const osc = ctx.createOscillator();
      osc.type = t.wave;
      osc.frequency.setValueAtTime(t.from, at);
      if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, at + t.dur);
      src = osc;
    }
    src.connect(env);
    src.start(at);
    src.stop(at + t.dur + 0.02);
  }

  private makeNoise(ctx: AudioContext, seconds = 0.5): AudioBuffer {
    const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private async loadSfxFiles(ctx: AudioContext): Promise<void> {
    await Promise.all(
      [...SFX_FILES].map(async ([name, url]) => {
        try {
          const data = await (await fetch(url)).arrayBuffer();
          this.buffers.set(name, await ctx.decodeAudioData(data));
        } catch (e) {
          console.warn(`Could not load sound '${name}'`, e);
        }
      }),
    );
  }
}

/** The game's single audio engine. */
export const audio = new AudioEngine();
