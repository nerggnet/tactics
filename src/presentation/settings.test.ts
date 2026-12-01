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

  it("rebinds a key, taking it away from its old button", () => {
    const keys = rebind(DEFAULT_KEYS, "a", "KeyX");
    expect(keys.a).toEqual(["KeyX"]);
    expect(keys.b).toEqual(["Escape"]);
  });

  it("swaps keys so no button is left without one", () => {
    const keys = rebind(DEFAULT_KEYS, "a", "Space");
    expect(keys.a).toEqual(["Space"]);
    expect(keys.start).toEqual(["KeyZ"]); // start had only Space; it gets a's old key
  });

  it("names keys readably", () => {
    expect(keyName("KeyZ")).toBe("Z");
    expect(keyName("ArrowLeft")).toBe("←");
  });
});
