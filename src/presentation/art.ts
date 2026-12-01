// Optional artwork. Any PNG placed in assets/ replaces the matching placeholder:
//
//   assets/tiles/<terrainId>.png            16×16 terrain tile
//   assets/units/<classId>.png              16×16 map sprite, or a strip of 16×16 frames (animated)
//   assets/units/<classId>_<faction>.png    same, for one faction only (player, enemy, ally)
//   assets/portraits/<unitId>.png           portrait (any size; scaled to fit), also matched by name
//   assets/battle/<classId>_<faction>.png   battle-screen poses: ready, wind-up, strike (24×20 each)
//
// See docs/ART.md. Missing files simply keep the procedural placeholders.

import { Assets, Rectangle, Texture } from "pixi.js";
import type { Faction } from "../engine/types";

const FILES = import.meta.glob("../../assets/**/*.png", { eager: true, query: "?url", import: "default" }) as Record<
  string,
  string
>;

export type ArtIndex = {
  readonly tiles: ReadonlyMap<string, string>;
  readonly units: ReadonlyMap<string, string>;
  readonly portraits: ReadonlyMap<string, string>;
  readonly battle: ReadonlyMap<string, string>;
};

/** Sorts asset paths into tiles / units / portraits / battle by folder, keyed by lower-case file name. */
export function indexArt(paths: Readonly<Record<string, string>>): ArtIndex {
  const index = { tiles: new Map<string, string>(), units: new Map<string, string>(), portraits: new Map<string, string>(), battle: new Map<string, string>() };
  for (const [path, url] of Object.entries(paths)) {
    const m = /assets\/(tiles|units|portraits|battle)\/([^/]+)\.png$/i.exec(path);
    if (!m) continue;
    index[m[1]!.toLowerCase() as keyof ArtIndex].set(m[2]!.toLowerCase(), url);
  }
  return index;
}

export const FRAME = 16;
/** Battle-screen frames: the 16×16 figure with room around it for weapons. */
export const BATTLE_FRAME = { w: 24, h: 20 } as const;

class Art {
  private readonly index = indexArt(FILES);
  private readonly textures = new Map<string, Texture>();

  /**
   * Loads every image up front (16 at a time), so lookups during play are synchronous.
   * `onProgress` gets the fraction done, from 0 to 1.
   */
  async load(onProgress: (done: number) => void = () => {}): Promise<void> {
    const urls = [...this.index.tiles.values(), ...this.index.units.values(), ...this.index.portraits.values(), ...this.index.battle.values()];
    let next = 0;
    let finished = 0;
    const worker = async () => {
      while (next < urls.length) {
        const url = urls[next++]!;
        try {
          const tex = await Assets.load<Texture>(url);
          tex.source.scaleMode = "nearest";
          this.textures.set(url, tex);
        } catch (e) {
          console.warn(`Could not load ${url}`, e);
        }
        onProgress(++finished / urls.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(16, urls.length) }, worker));
  }

  get count(): number {
    return this.textures.size;
  }

  private texture(url: string | undefined): Texture | null {
    return url ? (this.textures.get(url) ?? null) : null;
  }

  tile(terrainId: string): Texture | null {
    return this.texture(this.index.tiles.get(terrainId.toLowerCase()));
  }

  /** Animation frames for a unit, or null to use the placeholder. */
  unit(classId: string, faction: Faction): Texture[] | null {
    const id = classId.toLowerCase();
    const tex = this.texture(this.index.units.get(`${id}_${faction}`) ?? this.index.units.get(id));
    if (!tex) return null;
    const count = Math.max(1, Math.floor(tex.width / FRAME));
    return Array.from({ length: count }, (_, i) => new Texture({ source: tex.source, frame: new Rectangle(i * FRAME, 0, FRAME, Math.min(FRAME, tex.height)) }));
  }

  /** Battle-screen poses for a unit (ready, wind-up, strike), or null to use the map sprite. */
  battle(classId: string, faction: Faction): Texture[] | null {
    const id = classId.toLowerCase();
    const tex = this.texture(this.index.battle.get(`${id}_${faction}`) ?? this.index.battle.get(id));
    if (!tex) return null;
    const { w, h } = BATTLE_FRAME;
    const count = Math.max(1, Math.floor(tex.width / w));
    return Array.from({ length: count }, (_, i) => new Texture({ source: tex.source, frame: new Rectangle(i * w, 0, w, Math.min(h, tex.height)) }));
  }

  /** A portrait by unit id or display name. */
  portrait(idOrName: string): Texture | null {
    return this.texture(this.index.portraits.get(idOrName.toLowerCase()));
  }
}

/** The game's artwork registry. */
export const art = new Art();
