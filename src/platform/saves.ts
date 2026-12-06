// Where saves live. The game talks to `Saves`; the storage behind it is swappable:
// IndexedDB in the browser, JSON files on disk in the desktop build, memory in tests.

import { invoke } from "@tauri-apps/api/core";
import { createStore, del, get, set } from "idb-keyval";
import type { CampaignState } from "../content/campaign";
import type { GameContent } from "../content/load";
import type { GameState } from "../engine/types";
import { mergeUnlocked, unlockedIn, type Unlocked } from "../content/extras";
import { EXTRAS_KEY, loadExtras, noteExtras, notePuzzle } from "./extras";
import {
  makeCampaignSave,
  makeSuspendSave,
  parseCampaignSave,
  parseSuspendSave,
  SaveError,
  SLOTS,
  SUSPEND_KEY,
  type CampaignSave,
  type SlotId,
  type SuspendSave,
} from "./saveFormat";

/** Raw key/value storage of plain JSON-compatible values. */
export interface SaveStore {
  load(key: string): Promise<unknown>;
  save(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export class MemoryStore implements SaveStore {
  private readonly data = new Map<string, string>();
  async load(key: string): Promise<unknown> {
    const v = this.data.get(key);
    return v === undefined ? undefined : JSON.parse(v);
  }
  async save(key: string, value: unknown): Promise<void> {
    this.data.set(key, JSON.stringify(value));
  }
  async remove(key: string): Promise<void> {
    this.data.delete(key);
  }
}

export class IndexedDbStore implements SaveStore {
  private readonly store = createStore("tactics", "saves");
  async load(key: string): Promise<unknown> {
    return get(key, this.store);
  }
  async save(key: string, value: unknown): Promise<void> {
    // Store a JSON copy so nothing but plain data is ever persisted.
    await set(key, JSON.parse(JSON.stringify(value)), this.store);
  }
  async remove(key: string): Promise<void> {
    await del(key, this.store);
  }
}

/** One pretty-printed JSON file per key, written by the desktop shell (src-tauri/src/lib.rs). */
export class TauriFileStore implements SaveStore {
  async load(key: string): Promise<unknown> {
    const text = await invoke<string | null>("load_save", { key });
    return text === null ? undefined : JSON.parse(text);
  }
  async save(key: string, value: unknown): Promise<void> {
    await invoke("write_save", { key, json: JSON.stringify(value, null, 2) });
  }
  async remove(key: string): Promise<void> {
    await invoke("delete_save", { key });
  }
}

/** True when running inside the Tauri desktop shell. */
export const isDesktop = (): boolean => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** The best available storage for this environment. */
export function defaultStore(): SaveStore {
  if (isDesktop()) return new TauriFileStore();
  if (typeof indexedDB !== "undefined") return new IndexedDbStore();
  console.warn("IndexedDB unavailable; saves will not persist");
  return new MemoryStore();
}

export type SlotSummary =
  | { readonly slot: SlotId; readonly state: "empty" }
  | { readonly slot: SlotId; readonly state: "ok"; readonly save: CampaignSave }
  | { readonly slot: SlotId; readonly state: "error"; readonly message: string };

/** Campaign slots and the single suspend save, validated against the current content. */
export class Saves {
  constructor(
    private readonly store: SaveStore,
    private readonly content: GameContent,
  ) {}

  async slots(): Promise<SlotSummary[]> {
    return Promise.all(SLOTS.map((slot) => this.summary(slot)));
  }

  private async summary(slot: SlotId): Promise<SlotSummary> {
    try {
      const raw = await this.store.load(slot);
      if (raw === undefined) return { slot, state: "empty" };
      return { slot, state: "ok", save: parseCampaignSave(this.content, raw) };
    } catch (e) {
      return { slot, state: "error", message: e instanceof SaveError ? e.message : String(e) };
    }
  }

  async saveCampaign(slot: SlotId, campaign: CampaignState): Promise<void> {
    await this.store.save(slot, makeCampaignSave(campaign));
    // The Extras keep what every campaign has unlocked; failing to note it never stops a save.
    await noteExtras(this.store, campaign).catch((e: unknown) => console.warn("Could not update the extras", e));
  }

  /** Notes a puzzle solved (4.3) in the Extras record. */
  async solvedPuzzle(id: string): Promise<void> {
    await notePuzzle(this.store, id);
  }

  /** What the Extras show: the record, plus whatever the campaigns in the slots have unlocked. */
  async unlocked(): Promise<Unlocked> {
    const slots = (await this.slots()).flatMap((s) => (s.state === "ok" ? [unlockedIn(s.save.campaign)] : []));
    return mergeUnlocked(this.content, [await loadExtras(this.store), ...slots]);
  }

  async loadCampaign(slot: SlotId): Promise<CampaignSave | null> {
    const raw = await this.store.load(slot);
    return raw === undefined ? null : parseCampaignSave(this.content, raw);
  }

  async deleteCampaign(slot: SlotId): Promise<void> {
    await this.store.remove(slot);
  }

  async suspend(slot: SlotId | null, campaign: CampaignState, prepared: CampaignState, battle: GameState): Promise<void> {
    await this.store.save(SUSPEND_KEY, makeSuspendSave(slot, campaign, prepared, battle));
  }

  /** The suspend save, or null if there is none. Throws SaveError if it is unusable. */
  async loadSuspend(): Promise<SuspendSave | null> {
    const raw = await this.store.load(SUSPEND_KEY);
    return raw === undefined ? null : parseSuspendSave(this.content, raw);
  }

  async clearSuspend(): Promise<void> {
    await this.store.remove(SUSPEND_KEY);
  }

  /** Every save (the slots, the suspend save, the settings and the extras) as one backup object. */
  async exportBackup(now = new Date()): Promise<Backup> {
    const entries: Record<string, unknown> = {};
    for (const key of BACKUP_KEYS) {
      const value = await this.store.load(key);
      if (value !== undefined) entries[key] = value;
    }
    return { app: "tactics", kind: "backup", version: 1, exportedAt: now.toISOString(), entries };
  }

  /**
   * Checks a backup before restoring it: every save in it must load with this version of
   * the game. Returns what it contains, or throws SaveError.
   */
  checkBackup(raw: unknown): { slots: SlotId[]; suspend: boolean; settings: boolean } {
    const b = raw as Partial<Backup> | null;
    if (!b || typeof b !== "object" || b.app !== "tactics" || b.kind !== "backup" || typeof b.entries !== "object" || b.entries === null) {
      throw new SaveError("This file is not a Velden backup");
    }
    if (typeof b.version !== "number" || b.version > 1) throw new SaveError("This backup is from a newer version of the game");
    const entries = b.entries as Record<string, unknown>;
    const slots = SLOTS.filter((slot) => entries[slot] !== undefined);
    for (const slot of slots) {
      try {
        parseCampaignSave(this.content, entries[slot]);
      } catch (e) {
        throw new SaveError(`Slot ${slot.slice(-1)} in the backup can't be loaded: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const suspend = entries[SUSPEND_KEY] !== undefined;
    if (suspend) parseSuspendSave(this.content, entries[SUSPEND_KEY]);
    if (slots.length === 0 && !suspend) throw new SaveError("The backup contains no saves");
    return { slots, suspend, settings: entries.settings !== undefined };
  }

  /** Replaces all saves with the backup's (slots missing from it become empty). */
  async importBackup(raw: unknown): Promise<void> {
    this.checkBackup(raw);
    const entries = (raw as Backup).entries;
    for (const key of BACKUP_KEYS) {
      if (entries[key] !== undefined) await this.store.save(key, entries[key]);
      else if (key !== "settings" && key !== EXTRAS_KEY) await this.store.remove(key);
    }
  }
}

/** The keys a backup carries. */
const BACKUP_KEYS = [...SLOTS, SUSPEND_KEY, "settings", EXTRAS_KEY] as const;

/** A backup file: every save, as stored, plus the settings. */
export type Backup = {
  readonly app: "tactics";
  readonly kind: "backup";
  readonly version: 1;
  readonly exportedAt: string;
  readonly entries: Readonly<Record<string, unknown>>;
};
