// Reading maps saved by the Tiled map editor (https://www.mapeditor.org/), JSON format.
//
// Conventions:
// - 16×16 orthogonal, finite maps with an external tileset (terrain-tileset.json).
// - Each tileset tile has a string property `terrain` naming a terrain id.
// - Exactly one tile layer holds the terrain.
// - Object layers hold named markers: `deploy` objects (player start slots, used in
//   name order), `spawn` objects (enemy positions, referenced by chapters), and any
//   other named object a chapter refers to (e.g. a seize point).

import { z } from "zod";
import type { MapState, Pos, Rect } from "../engine/types";

const TILE = 16;
/** Tiled stores flip/rotation flags in the top bits of a gid. */
const GID_MASK = 0x1fffffff;

const propertySchema = z.object({ name: z.string(), type: z.string().optional(), value: z.unknown() });

export const tiledTilesetSchema = z.object({
  type: z.literal("tileset"),
  name: z.string(),
  tilewidth: z.literal(TILE),
  tileheight: z.literal(TILE),
  tilecount: z.int().min(1),
  tiles: z.array(z.object({ id: z.int().min(0), properties: z.array(propertySchema).optional() })),
});

const tileLayerSchema = z.object({
  type: z.literal("tilelayer"),
  name: z.string(),
  width: z.int(),
  height: z.int(),
  encoding: z.literal("csv").optional(),
  data: z.array(z.int().min(0)),
});

const objectSchema = z.object({
  id: z.int(),
  name: z.string(),
  /** Tiled ≥1.9 writes `type` in JSON; accept `class` too. */
  type: z.string().optional(),
  class: z.string().optional(),
  x: z.number(),
  y: z.number(),
  width: z.number().optional(),
  height: z.number().optional(),
  /** Tile objects are anchored bottom-left instead of top-left. */
  gid: z.int().optional(),
});

const objectLayerSchema = z.object({
  type: z.literal("objectgroup"),
  name: z.string(),
  objects: z.array(objectSchema),
});

export const tiledMapSchema = z.object({
  type: z.literal("map"),
  orientation: z.literal("orthogonal"),
  infinite: z.literal(false),
  width: z.int().min(1),
  height: z.int().min(1),
  tilewidth: z.literal(TILE),
  tileheight: z.literal(TILE),
  tilesets: z.array(z.object({ firstgid: z.int().min(1), source: z.string() })).min(1),
  layers: z.array(
    z.union([tileLayerSchema, objectLayerSchema], {
      error: "only tile layers (CSV encoding) and object layers are supported",
    }),
  ),
});

export type TiledMap = z.infer<typeof tiledMapSchema>;
export type TiledTileset = z.infer<typeof tiledTilesetSchema>;

export type MapObject = {
  readonly name: string;
  readonly type: string;
  /** The tile under the object's top-left corner. */
  readonly pos: Pos;
  /** Tiles covered by a rectangle object (1×1 for points). */
  readonly rect: Rect;
};

export type ParsedMap = {
  readonly map: MapState;
  /** Named markers, keyed by name. */
  readonly objects: ReadonlyMap<string, MapObject>;
  /** Player start positions, in name order. */
  readonly deploySlots: readonly Pos[];
};

/**
 * Converts a validated Tiled map into engine terrain and markers.
 * `tilesets` maps a tileset `source` (file name) to its validated contents.
 * Returns problems as messages instead of throwing, so all errors can be reported at once.
 */
export function parseTiledMap(
  tiled: TiledMap,
  tilesets: ReadonlyMap<string, TiledTileset>,
): { parsed: ParsedMap | null; errors: string[] } {
  const errors: string[] = [];

  const sets = [...tiled.tilesets]
    .sort((a, b) => b.firstgid - a.firstgid)
    .map((ref) => ({ ref, tileset: tilesets.get(basename(ref.source)) }));
  for (const { ref, tileset } of sets) if (!tileset) errors.push(`tileset '${ref.source}' not found in /maps`);

  const terrainOf = (gid: number): string | null => {
    const g = gid & GID_MASK;
    const entry = sets.find((s) => s.ref.firstgid <= g);
    if (!entry?.tileset) return null;
    const local = g - entry.ref.firstgid;
    const prop = entry.tileset.tiles.find((t) => t.id === local)?.properties?.find((p) => p.name === "terrain");
    return typeof prop?.value === "string" ? prop.value : null;
  };

  const tileLayers = tiled.layers.filter((l) => l.type === "tilelayer");
  if (tileLayers.length !== 1) errors.push(`expected exactly one tile layer, found ${tileLayers.length}`);
  const layer = tileLayers[0];

  const terrain: string[] = [];
  if (layer) {
    if (layer.width !== tiled.width || layer.height !== tiled.height || layer.data.length !== tiled.width * tiled.height) {
      errors.push(`tile layer '${layer.name}' does not match the map size ${tiled.width}×${tiled.height}`);
    }
    layer.data.forEach((gid, i) => {
      const at = `${i % tiled.width},${Math.floor(i / tiled.width)}`;
      if (gid === 0) errors.push(`empty tile at ${at}`);
      const t = gid === 0 ? null : terrainOf(gid);
      if (gid !== 0 && t === null) errors.push(`tile at ${at} (gid ${gid}) has no 'terrain' property`);
      terrain.push(t ?? "");
    });
  }

  const objects = new Map<string, MapObject>();
  for (const l of tiled.layers) {
    if (l.type !== "objectgroup") continue;
    for (const o of l.objects) {
      if (!o.name) {
        errors.push(`object #${o.id} in layer '${l.name}' has no name`);
        continue;
      }
      if (objects.has(o.name)) errors.push(`duplicate object name '${o.name}'`);
      const pos = { x: Math.floor(o.x / TILE), y: Math.floor((o.gid !== undefined ? o.y - 1 : o.y) / TILE) };
      if (pos.x < 0 || pos.y < 0 || pos.x >= tiled.width || pos.y >= tiled.height) {
        errors.push(`object '${o.name}' is outside the map`);
      }
      const rect = {
        ...pos,
        w: Math.max(1, Math.round((o.width ?? 0) / TILE)),
        h: Math.max(1, Math.round((o.height ?? 0) / TILE)),
      };
      objects.set(o.name, { name: o.name, type: o.type ?? o.class ?? "", pos, rect });
    }
  }

  const deploySlots = [...objects.values()]
    .filter((o) => o.type === "deploy")
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .map((o) => o.pos);

  if (errors.length > 0) return { parsed: null, errors };
  return { parsed: { map: { width: tiled.width, height: tiled.height, terrain }, objects, deploySlots }, errors };
}

export const basename = (path: string): string => path.split("/").pop() ?? path;
