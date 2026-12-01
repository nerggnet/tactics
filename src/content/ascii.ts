import type { MapState } from "../engine/types";

/**
 * Builds a MapState from rows of characters, using `legend` to map each
 * character to a terrain id. Handy for tests and hand-written sample maps
 * until maps come from Tiled (Milestone 3).
 */
export function parseAsciiMap(rows: readonly string[], legend: Readonly<Record<string, string>>): MapState {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  if (height === 0 || width === 0) throw new Error("Map must not be empty");

  const terrain: string[] = [];
  rows.forEach((row, y) => {
    if (row.length !== width) throw new Error(`Map row ${y} has length ${row.length}, expected ${width}`);
    for (const [x, ch] of [...row].entries()) {
      const id = legend[ch];
      if (id === undefined) throw new Error(`Unknown map character '${ch}' at ${x},${y}`);
      terrain.push(id);
    }
  });
  return { width, height, terrain };
}
