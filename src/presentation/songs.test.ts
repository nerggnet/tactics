import { describe, expect, it } from "vitest";
import { content } from "../content";
import { isTrack, noteFrequency, SONGS, SYNTH_FOR, TRACKS } from "./songs";

describe("songs", () => {
  it("tunes A4 to 440 Hz", () => {
    expect(noteFrequency("A4")).toBe(440);
    expect(noteFrequency("C5")).toBeCloseTo(523.25, 1);
    expect(noteFrequency("x")).toBeNull();
  });

  it.each(Object.entries(SONGS))("%s has equally long channels of valid steps", (_, song) => {
    const channels = [song.lead, song.bass, ...("drums" in song ? [song.drums] : [])].map((c) => c.split(" "));
    for (const c of channels) expect(c).toHaveLength(64);
    for (const step of [...channels[0]!, ...channels[1]!]) expect(step === "-" || step === "." || noteFrequency(step) !== null).toBe(true);
    if ("drums" in song) for (const step of song.drums.split(" ")) expect(["k", "s", "h", "."]).toContain(step);
  });
});

describe("tracks", () => {
  it("each have a built-in chiptune to fall back on", () => {
    for (const t of TRACKS) expect(SONGS[SYNTH_FOR[t]], t).toBeDefined();
  });

  it("named by chapters exist", () => {
    for (const ch of Object.values(content.chapters))
      for (const t of Object.values(ch.music ?? {})) expect(t !== undefined && isTrack(t), `${ch.id}: ${t}`).toBe(true);
  });
});
