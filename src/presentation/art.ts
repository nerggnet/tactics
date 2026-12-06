// Optional artwork. Any PNG placed in assets/ replaces the matching placeholder:
//
//   assets/tiles/<terrainId>.png            16×16 terrain tile
//   assets/tiles/<terrainId>_anim.png       a strip of 16×16 frames, for terrain that moves (water)
//   assets/units/<classId>.png              16×16 map sprite, or a strip of 16×16 frames (animated)
//   assets/units/<classId>_<faction>.png    same, for one faction only (player, enemy, ally)
//   assets/portraits/<unitId>.png           portrait (any size; scaled to fit), also matched by name
//   assets/portraits/<unitId>.faces.png     its expressions: a strip of equal frames in FACES order
//   assets/battle/<classId>.png             battle-screen frames (see battle/fighterArt.ts and fighters.json)
//   assets/backdrops/<id>.png               a dialogue backdrop, 240×100 (a chapter's `backdrop`)
//   assets/title/<name>.png                 the title screen: background (240×160), logo, subtitle
//
// See docs/ART.md. Missing files simply keep the procedural placeholders.

import { Assets, Rectangle, Texture } from "pixi.js";
import { FACES, type Face, type Faction } from "../engine/types";

const FILES = import.meta.glob("../../assets/**/*.png", { eager: true, query: "?url", import: "default" }) as Record<
  string,
  string
>;

export type ArtIndex = {
  readonly tiles: ReadonlyMap<string, string>;
  readonly units: ReadonlyMap<string, string>;
  readonly portraits: ReadonlyMap<string, string>;
  readonly battle: ReadonlyMap<string, string>;
  readonly backdrops: ReadonlyMap<string, string>;
  readonly title: ReadonlyMap<string, string>;
};

/** Sorts asset paths into tiles / units / portraits / battle / backdrops by folder, keyed by lower-case file name. */
export function indexArt(paths: Readonly<Record<string, string>>): ArtIndex {
  const index = {
    tiles: new Map<string, string>(),
    units: new Map<string, string>(),
    portraits: new Map<string, string>(),
    battle: new Map<string, string>(),
    backdrops: new Map<string, string>(),
    title: new Map<string, string>(),
  };
  for (const [path, url] of Object.entries(paths)) {
    const m = /assets\/(tiles|units|portraits|battle|backdrops|title)\/([^/]+)\.png$/i.exec(path);
    if (!m) continue;
    index[m[1]!.toLowerCase() as keyof ArtIndex].set(m[2]!.toLowerCase(), url);
  }
  return index;
}

export const FRAME = 16;

/** A strip of 16×16 frames, left to right. */
function stripFrames(tex: Texture): Texture[] {
  const count = Math.max(1, Math.floor(tex.width / FRAME));
  return Array.from({ length: count }, (_, i) => new Texture({ source: tex.source, frame: new Rectangle(i * FRAME, 0, FRAME, Math.min(FRAME, tex.height)) }));
}

class Art {
  private readonly index = indexArt(FILES);
  private readonly textures = new Map<string, Texture>();

  /**
   * Loads every image up front (16 at a time), so lookups during play are synchronous.
   * `onProgress` gets the fraction done, from 0 to 1.
   */
  async load(onProgress: (done: number) => void = () => {}): Promise<void> {
    const urls = [
      ...this.index.tiles.values(),
      ...this.index.units.values(),
      ...this.index.portraits.values(),
      ...this.index.battle.values(),
      ...this.index.backdrops.values(),
      ...this.index.title.values(),
    ];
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

  /** A tile's animation frames (assets/tiles/<id>_anim.png, a strip of 16×16 frames), or null if it is still. */
  tileFrames(terrainId: string): Texture[] | null {
    const tex = this.texture(this.index.tiles.get(`${terrainId.toLowerCase()}_anim`));
    return tex ? stripFrames(tex) : null;
  }

  /** Animation frames for a unit, or null to use the placeholder. */
  unit(classId: string, faction: Faction): Texture[] | null {
    const id = classId.toLowerCase();
    const tex = this.texture(this.index.units.get(`${id}_${faction}`) ?? this.index.units.get(id));
    return tex ? stripFrames(tex) : null;
  }

  /** A dialogue backdrop (assets/backdrops/<id>.png), or null. */
  backdrop(id: string): Texture | null {
    return this.texture(this.index.backdrops.get(id.toLowerCase()));
  }

  /** A piece of the title screen (assets/title/<name>.png: background, logo, subtitle), or null. */
  title(name: string): Texture | null {
    return this.texture(this.index.title.get(name.toLowerCase()));
  }

  /** A class's battle-screen sheet (player colours, facing right), or null. */
  battleSheet(classId: string): Texture | null {
    return this.texture(this.index.battle.get(classId.toLowerCase()));
  }

  /**
   * A portrait by unit id or display name, with expression `face` when it has one
   * (portraits/<name>.faces.png, a strip in FACES order); otherwise the plain portrait.
   */
  portrait(idOrName: string, face: Face = "neutral"): Texture | null {
    const name = idOrName.toLowerCase();
    const strip = face === "neutral" ? null : this.texture(this.index.portraits.get(`${name}.faces`));
    if (strip) {
      const w = strip.width / FACES.length;
      return new Texture({ source: strip.source, frame: new Rectangle(FACES.indexOf(face) * w, 0, w, strip.height) });
    }
    return this.texture(this.index.portraits.get(name));
  }
}

/** The game's artwork registry. */
export const art = new Art();
