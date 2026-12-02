// What the Backup & Restore screen does: export every save to a file, or read a backup,
// describe it and restore it (settings included).

import { backupFileName, pickBackupFile, saveBackupFile, storageStatus } from "../platform/backupFile";
import type { Saves } from "../platform/saves";
import type { BackupActions } from "./menuScenes";

/** `restored` runs after a restore (e.g. to apply the restored settings). */
export function backupActions(saves: Saves, restored: () => Promise<void>): BackupActions {
  let picked: unknown = null;
  return {
    status: async () => {
      const s = await storageStatus();
      if (s === "disk") return "Saves are files on this computer. A backup is a single file you can keep or move to another computer.";
      if (s === "persistent") return "This browser keeps the saves (persistent storage). A backup also lets you move them to another device.";
      if (s === "best-effort")
        return "The browser may clear these saves (Safari after a week without playing). Export a backup now and then, or add the game to your Home Screen.";
      return "Export a backup now and then to keep your saves safe, or to move them to another device.";
    },
    exportSaves: async () => saveBackupFile(JSON.stringify(await saves.exportBackup(), null, 2), backupFileName()),
    pickBackup: async () => {
      const text = await pickBackupFile();
      if (text === null) return null;
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new Error("That file is not a Tactics backup");
      }
      const found = saves.checkBackup(raw);
      picked = raw;
      const parts = [
        found.slots.length ? `slot${found.slots.length > 1 ? "s" : ""} ${found.slots.map((x) => x.slice(-1)).join(", ")}` : "",
        found.suspend ? "a suspended chapter" : "",
      ].filter(Boolean);
      return `The backup has ${parts.join(" and ")}.`;
    },
    restore: async () => {
      await saves.importBackup(picked);
      picked = null;
      await restored();
      return "Saves restored.";
    },
  };
}
