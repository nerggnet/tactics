/// <reference types="vite-plugin-pwa/client" />
// New versions of the game, offered on the title screen.
// - Desktop: the Tauri updater checks the latest GitHub release (latest.json, signed by the
//   release workflow), then downloads, installs and restarts.
// - Web: a service worker keeps the game and its files for offline play. A new version is
//   downloaded in the background. If the player isn't in a battle (e.g. just opened the
//   game), it switches over at once (a reload); otherwise the title screen offers it later,
//   so a battle is never interrupted.

import { isDesktop } from "./saves";

export type AppUpdate = {
  /** The title-screen option, e.g. "Update to 0.36.0". */
  readonly label: string;
  /** Downloads and installs the update, then restarts the game; reports progress as text. */
  install(progress: (text: string) => void): Promise<void>;
};

let available: AppUpdate | null = null;
let isIdle: () => boolean = () => false;
const listeners = new Set<() => void>();

export const availableUpdate = (): AppUpdate | null => available;

/** Calls `f` when an update becomes available. */
export function onUpdateAvailable(f: () => void): void {
  listeners.add(f);
}

function offer(update: AppUpdate): void {
  available = update;
  for (const f of listeners) f();
}

const HOUR = 60 * 60 * 1000;

/**
 * Starts looking for updates (once, at startup). `idle` tells whether the game can reload
 * right now without interrupting anything (no battle in progress).
 */
export function startUpdates(idle: () => boolean = () => false): void {
  isIdle = idle;
  if (isDesktop()) void checkDesktop();
  else if (import.meta.env.PROD && "serviceWorker" in navigator) void registerWeb();
}

async function checkDesktop(): Promise<void> {
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update) return;
    offer({
      label: `Update to ${update.version}`,
      async install(progress) {
        let total = 0;
        let done = 0;
        progress("Downloading…");
        await update.downloadAndInstall((e) => {
          if (e.event === "Started") total = e.data.contentLength ?? 0;
          else if (e.event === "Progress") {
            done += e.data.chunkLength;
            if (total > 0) progress(`Downloading… ${Math.min(100, Math.round((done * 100) / total))}%`);
          } else progress("Installing…");
        });
        progress("Restarting…");
        const { relaunch } = await import("@tauri-apps/plugin-process");
        await relaunch();
      },
    });
  } catch (e) {
    console.warn("Could not check for updates", e); // offline, or no release yet
  }
}

async function registerWeb(): Promise<void> {
  const { registerSW } = await import("virtual:pwa-register");
  const updateSW = registerSW({
    onNeedRefresh() {
      if (isIdle()) {
        void updateSW(true); // nothing to interrupt: switch to the new version now
        return;
      }
      offer({
        label: "Update the game",
        async install(progress) {
          progress("Updating…");
          await updateSW(true); // activates the new version and reloads
        },
      });
    },
    // Long sessions (a home-screen app left open) still hear about new versions.
    onRegisteredSW(_url, registration) {
      if (registration) setInterval(() => void registration.update(), HOUR);
    },
  });
}
