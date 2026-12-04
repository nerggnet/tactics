// What the Backup & Restore screen does: export every save to a file, or read a backup,
// describe it and restore it (settings included).

import { backupFileName, pickBackupFile, saveBackupFile, storageStatus } from "../platform/backupFile";
import type { Saves } from "../platform/saves";
import type { BackupActions } from "./menuScenes";
import { t } from "./strings";

/** `restored` runs after a restore (e.g. to apply the restored settings). */
export function backupActions(saves: Saves, restored: () => Promise<void>): BackupActions {
  let picked: unknown = null;
  return {
    status: async () => {
      const s = await storageStatus();
      if (s === "disk") return t("backup.disk");
      if (s === "persistent") return t("backup.persistent");
      if (s === "best-effort") return t("backup.bestEffort");
      return t("backup.unknown");
    },
    exportSaves: async () => saveBackupFile(JSON.stringify(await saves.exportBackup(), null, 2), backupFileName()),
    pickBackup: async () => {
      const text = await pickBackupFile();
      if (text === null) return null;
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch {
        throw new Error(t("backup.notBackup"));
      }
      const found = saves.checkBackup(raw);
      picked = raw;
      const parts = [
        found.slots.length ? t(found.slots.length > 1 ? "backup.slots" : "backup.slot", { list: found.slots.map((x) => x.slice(-1)).join(", ") }) : "",
        found.suspend ? t("backup.suspended") : "",
      ].filter(Boolean);
      return t("backup.has", { parts: parts.join(t("backup.and")) });
    },
    restore: async () => {
      await saves.importBackup(picked);
      picked = null;
      await restored();
      return t("backup.restored");
    },
  };
}
