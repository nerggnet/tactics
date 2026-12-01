// Sound effects and music. Everything is synthesized with the Web Audio API by
// default (no files needed); files dropped into assets/sfx/<name>.{ogg,mp3,wav} or
// assets/music/<track>.{ogg,mp3,wav} replace the synthesized version.
//
// Browsers only allow audio after a user gesture, so nothing plays until unlock().

import { noteFrequency, SONGS, type Song, type Track } from "./songs";

export type Sfx =
  | "cursor"
  | "select"
  | "cancel"
  | "hit"
  | "crit"
  | "miss"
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

const MUSIC_LEVEL = 0.09;
const SFX_LEVEL = 0.35;
const LOOKAHEAD_S = 0.15;

class AudioEngine {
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
  private fileMusic: HTMLAudioElement | null = null;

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
  }

  setVolumes(music: number, sfx: number): void {
    this.musicVolume = music;
    this.sfxVolume = sfx;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (this.musicGain) this.musicGain.gain.value = (this.musicVolume / 10) * MUSIC_LEVEL;
    if (this.sfxGain) this.sfxGain.gain.value = (this.sfxVolume / 10) * SFX_LEVEL;
    if (this.fileMusic) this.fileMusic.volume = this.musicVolume / 10;
  }

  play(sfx: Sfx): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain || this.sfxVolume === 0) return;
    const buffer = this.buffers.get(sfx);
    if (buffer) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.sfxGain);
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
    this.fileMusic?.pause();
    this.fileMusic = null;
    this.playing = null;
  }

  private startMusic(track: Track): void {
    this.stopMusic();
    this.playing = track;
    const file = MUSIC_FILES.get(track);
    if (file) {
      this.fileMusic = new Audio(file);
      this.fileMusic.loop = true;
      this.applyVolumes();
      void this.fileMusic.play().catch(() => {});
      return;
    }
    this.sequence(SONGS[track]);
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

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private async loadSfxFiles(ctx: AudioContext): Promise<void> {
    for (const [name, url] of SFX_FILES) {
      try {
        const data = await (await fetch(url)).arrayBuffer();
        this.buffers.set(name, await ctx.decodeAudioData(data));
      } catch (e) {
        console.warn(`Could not load sound '${name}'`, e);
      }
    }
  }
}

/** The game's single audio engine. */
export const audio = new AudioEngine();
