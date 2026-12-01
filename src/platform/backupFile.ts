// Getting a backup file out of the game and back in, per platform:
// - phones and tablets: the system share sheet ("Save to Files", AirDrop, mail …);
// - desktop browsers: a normal download;
// - the desktop app: written to the Downloads folder by the native shell.
// Importing uses a file picker everywhere. Also: asking the browser to keep our storage.

import { invoke } from "@tauri-apps/api/core";
import { isDesktop } from "./saves";

/** The backup's file name, dated: tactics-saves-2026-12-01.json. */
export const backupFileName = (now = new Date()): string => `tactics-saves-${now.toISOString().slice(0, 10)}.json`;

/** Saves the backup text as a file; returns a short message saying where it went. */
export async function saveBackupFile(json: string, name = backupFileName()): Promise<string> {
  if (isDesktop()) {
    const path = await invoke<string>("export_backup", { name, json });
    return `Saved to ${path}`;
  }
  const file = new File([json], name, { type: "application/json" });
  const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Tactics saves" });
      return "Shared the backup";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "Export cancelled";
      // Fall back to a download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return `Downloaded ${name}`;
}

/** Lets the player pick a backup file; resolves with its text, or null if cancelled. */
export function pickBackupFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.style.display = "none";
    const done = (text: string | null) => {
      input.remove();
      resolve(text);
    };
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) return done(null);
      file.text().then(done, () => done(null));
    });
    input.addEventListener("cancel", () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

export type StorageStatus = "disk" | "persistent" | "best-effort" | "unknown";

/** How safe the saves are: on disk (desktop app), persistent, or clearable by the browser. */
export async function storageStatus(): Promise<StorageStatus> {
  if (isDesktop()) return "disk";
  if (typeof navigator === "undefined" || !navigator.storage?.persisted) return "unknown";
  try {
    return (await navigator.storage.persisted()) ? "persistent" : "best-effort";
  } catch {
    return "unknown";
  }
}

/**
 * Asks the browser to keep the game's storage even when space runs low or the site isn't
 * visited for a while (Safari otherwise clears it after about a week). Browsers decide on
 * their own; installing the game to the home screen also protects it.
 */
export async function requestPersistentStorage(): Promise<StorageStatus> {
  const now = await storageStatus();
  if (now !== "best-effort") return now;
  try {
    return (await navigator.storage.persist()) ? "persistent" : "best-effort";
  } catch {
    return "best-effort";
  }
}
