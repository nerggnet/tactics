import { describe, expect, it } from "vitest";
import { MemoryStore } from "../platform/saves";
import { DEFAULT_KEYS, DEFAULT_SETTINGS, keyName, loadSettings, parseSettings, rebind, saveSettings } from "./settings";

describe("settings", () => {
  it("round-trips through a store", async () => {
    const store = new MemoryStore();
    expect(await loadSettings(store)).toEqual(DEFAULT_SETTINGS);
    const s = { ...DEFAULT_SETTINGS, animationSpeed: "fast" as const, musicVolume: 2 };
    await saveSettings(store, s);
    expect(await loadSettings(store)).toEqual(s);
  });

  it("falls back to defaults for unreadable data", () => {
    expect(parseSettings({ version: 1, animationSpeed: "warp" })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("nonsense")).toEqual(DEFAULT_SETTINGS);
  });

  it("reads settings saved before touch controls existed as 'auto'", () => {
    const { touchControls: _, ...old } = DEFAULT_SETTINGS;
    expect(parseSettings({ version: 1, ...old, musicVolume: 3 })).toEqual({ ...DEFAULT_SETTINGS, musicVolume: 3, touchControls: "auto" });
    expect(parseSettings({ version: 1, ...DEFAULT_SETTINGS, touchControls: "off" }).touchControls).toBe("off");
  });

  it("reads settings saved before the text size option as normal text", () => {
    const { largeText: _, ...old } = DEFAULT_SETTINGS;
    expect(parseSettings({ version: 1, ...old }).largeText).toBe(false);
  });

  it("keeps the developer console off unless it was switched on", () => {
    const { devConsole: _, ...old } = DEFAULT_SETTINGS;
    expect(parseSettings({ version: 1, ...old }).devConsole).toBe(false);
    expect(parseSettings({ version: 1, ...DEFAULT_SETTINGS, devConsole: true }).devConsole).toBe(true);
  });

  it("uses mGBA's default keys", () => {
    expect(DEFAULT_KEYS).toMatchObject({ a: ["KeyX"], b: ["KeyZ", "Escape"], l: ["KeyA"], r: ["KeyS"], start: ["Enter"], select: ["Backspace"] });
  });

  it("moves settings still on the old default keys to the new ones, but keeps custom keys", () => {
    const old = { up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"], a: ["KeyZ", "Enter"], b: ["KeyX", "Escape"], l: ["KeyA"], r: ["KeyS"], start: ["Space"], select: ["Tab"] };
    expect(parseSettings({ version: 1, ...DEFAULT_SETTINGS, keys: old }).keys).toEqual(DEFAULT_KEYS);
    const custom = { ...old, a: ["KeyJ"] };
    expect(parseSettings({ version: 1, ...DEFAULT_SETTINGS, keys: custom }).keys.a).toEqual(["KeyJ"]);
  });

  it("reads 0.37's on/off battle scenes setting", () => {
    expect(parseSettings({ version: 1, ...DEFAULT_SETTINGS, battleScenes: false }).battleScenes).toBe("off");
    expect(parseSettings({ version: 1, ...DEFAULT_SETTINGS, battleScenes: true }).battleScenes).toBe("on");
    expect(parseSettings({ version: 1, ...DEFAULT_SETTINGS, battleScenes: "player" }).battleScenes).toBe("player");
  });

  it("rebinds a key, taking it away from its old button", () => {
    const keys = rebind(DEFAULT_KEYS, "a", "KeyZ");
    expect(keys.a).toEqual(["KeyZ"]);
    expect(keys.b).toEqual(["Escape"]);
  });

  it("swaps keys so no button is left without one", () => {
    const keys = rebind(DEFAULT_KEYS, "a", "Enter");
    expect(keys.a).toEqual(["Enter"]);
    expect(keys.start).toEqual(["KeyX"]); // start had only Enter; it gets a's old key
  });

  it("names keys readably", () => {
    expect(keyName("KeyZ")).toBe("Z");
    expect(keyName("ArrowLeft")).toBe("←");
  });
});
