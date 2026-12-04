// Player settings: animation speed, volumes and key bindings. Stored next to the
// saves (key "settings"); anything unreadable falls back to the defaults.

import { z } from "zod";
import type { SaveStore } from "../platform/saves";
import type { Button } from "./input";

export const BUTTONS: readonly Button[] = ["up", "down", "left", "right", "a", "b", "l", "r", "start", "select"];

export const ANIMATION_SPEEDS = ["normal", "fast", "instant"] as const;
export type AnimationSpeed = (typeof ANIMATION_SPEEDS)[number];

/** How much faster than normal animations and enemy turns run. */
export const SPEED_FACTOR: Readonly<Record<AnimationSpeed, number>> = { normal: 1, fast: 2.5, instant: 25 };
/** Extra factor while B is held during animations. */
export const HOLD_B_FACTOR = 4;

export const TOUCH_MODES = ["auto", "on", "off"] as const;
export type TouchMode = (typeof TOUCH_MODES)[number];

export const BATTLE_SCENES = ["on", "player", "off"] as const;
export type BattleScenes = (typeof BATTLE_SCENES)[number];

export type Settings = {
  readonly animationSpeed: AnimationSpeed;
  /** 0–10. */
  readonly musicVolume: number;
  /** 0–10. */
  readonly sfxVolume: number;
  /** KeyboardEvent.code values per button. */
  readonly keys: Readonly<Record<Button, readonly string[]>>;
  /** On-screen controls: "auto" shows them on touch screens. */
  readonly touchControls: TouchMode;
  /** Whether ":" opens the developer console (stats, cheats, shortcuts). */
  readonly devConsole: boolean;
  /** Bigger text in dialogue, messages, tips and the help pages. */
  readonly largeText: boolean;
  /** Colour-blind friendly colours, with patterns on the map overlays (2.8). */
  readonly colorBlind: boolean;
  /** Fill the window, or only whole-number scales (every art pixel exactly the same size). */
  readonly wholePixels: boolean;
  /** Which fights play on the close-up battle screen: all, only those you start, or none (the map). */
  readonly battleScenes: BattleScenes;
};

/** mGBA's default keyboard layout (plus Esc as a second B). */
export const DEFAULT_KEYS: Readonly<Record<Button, readonly string[]>> = {
  up: ["ArrowUp"],
  down: ["ArrowDown"],
  left: ["ArrowLeft"],
  right: ["ArrowRight"],
  a: ["KeyX"],
  b: ["KeyZ", "Escape"],
  l: ["KeyA"],
  r: ["KeyS"],
  start: ["Enter"],
  select: ["Backspace"],
};

/** The defaults before 0.34 (A on Z, Start on Space…): saved settings still on them move to the new ones. */
const OLD_DEFAULT_KEYS: Readonly<Record<Button, readonly string[]>> = {
  up: ["ArrowUp"],
  down: ["ArrowDown"],
  left: ["ArrowLeft"],
  right: ["ArrowRight"],
  a: ["KeyZ", "Enter"],
  b: ["KeyX", "Escape"],
  l: ["KeyA"],
  r: ["KeyS"],
  start: ["Space"],
  select: ["Tab"],
};

export const DEFAULT_SETTINGS: Settings = { animationSpeed: "normal", musicVolume: 6, sfxVolume: 7, keys: DEFAULT_KEYS, touchControls: "auto", devConsole: false, largeText: false, wholePixels: false, battleScenes: "on", colorBlind: false };

const volume = z.int().min(0).max(10);
const keyList = z.array(z.string().min(1)).min(1);
const settingsSchema = z.object({
  version: z.literal(1),
  animationSpeed: z.enum(ANIMATION_SPEEDS),
  musicVolume: volume,
  sfxVolume: volume,
  keys: z.object(Object.fromEntries(BUTTONS.map((b) => [b, keyList])) as Record<Button, typeof keyList>),
  touchControls: z.enum(TOUCH_MODES).default("auto"),
  devConsole: z.boolean().default(false),
  largeText: z.boolean().default(false),
  wholePixels: z.boolean().default(false),
  colorBlind: z.boolean().default(false),
  // (0.37 stored a boolean.)
  battleScenes: z.union([z.enum(BATTLE_SCENES), z.boolean().transform((on): BattleScenes => (on ? "on" : "off"))]).default("on"),
});

const SETTINGS_KEY = "settings";

/** Settings from raw stored data; missing or invalid data gives the defaults. */
export function parseSettings(raw: unknown): Settings {
  const r = settingsSchema.safeParse(raw);
  if (!r.success) return DEFAULT_SETTINGS;
  const { version: _, ...settings } = r.data;
  // Keys never changed from the old defaults follow the new (mGBA) defaults.
  const unchanged = BUTTONS.every((b) => JSON.stringify(settings.keys[b]) === JSON.stringify(OLD_DEFAULT_KEYS[b]));
  return unchanged ? { ...settings, keys: DEFAULT_KEYS } : settings;
}

export async function loadSettings(store: SaveStore): Promise<Settings> {
  try {
    return parseSettings(await store.load(SETTINGS_KEY));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(store: SaveStore, settings: Settings): Promise<void> {
  await store.save(SETTINGS_KEY, { version: 1, ...settings });
}

/**
 * Assigns `code` to `button`. If another button used that key, it gets `button`'s
 * previous key instead (a swap), so no button is ever left without a key.
 */
export function rebind(keys: Settings["keys"], button: Button, code: string): Settings["keys"] {
  const previous = keys[button][0];
  const next = {} as Record<Button, readonly string[]>;
  for (const b of BUTTONS) {
    if (b === button) next[b] = [code];
    else if (keys[b].includes(code)) {
      const rest = keys[b].filter((c) => c !== code);
      next[b] = rest.length > 0 ? rest : previous !== undefined ? [previous] : DEFAULT_KEYS[b];
    } else next[b] = keys[b];
  }
  return next;
}

/** Readable key name, e.g. "KeyZ" → "Z", "ArrowUp" → "↑". */
export function keyName(code: string): string {
  const arrows: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
  if (arrows[code]) return arrows[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  return code;
}
