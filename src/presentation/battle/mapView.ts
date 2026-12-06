// The battle map: terrain (art or procedural tiles), objective markers, fog of war,
// highlighted ranges, the move path and the unit sprites, in that drawing order. The
// scene decides what to highlight; this only draws.

import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { getClass, posKey, terrainAt, unitAt } from "../../engine/grid";
import { canSee, visibleTiles } from "../../engine/vision";
import type { Threat } from "../../engine/threat";
import type { GameData, GameState, Pos, UnitState } from "../../engine/types";
import { art } from "../art";
import { drawTerrainTile, UnitSprite } from "../sprites";
import { MapEffects, type Weather } from "./mapEffects";
import type { Foresight } from "../../engine/foresight";
import { label } from "../ui";
import { isColorBlind, PALETTE, TILE } from "../theme";

/** What to highlight on the map. */
export type Highlights = {
  /** Every enemy's reach, faintly (the "danger zone"). */
  readonly danger?: ReadonlySet<string>;
  /** Movement (blue) and attack (red) ranges. */
  readonly threat?: Threat | null;
  /** Extra tiles in one colour (attack range of a weapon, staff range, tiles to pick). */
  readonly tiles?: { readonly at: readonly Pos[]; readonly color: number };
  /** The planned move. */
  readonly path?: readonly Pos[];
};

/** Overlay patterns for colour-blind mode: attack range striped, danger dotted, staff range crossed. */
type Pattern = "none" | "stripes" | "dots" | "cross";

/** The diagonal stripe bands of one tile, as polygons clipped to the tile (computed once). */
const STRIPES: readonly (readonly [number, number])[][] = (() => {
  const size = TILE - 1;
  const square: [number, number][] = [[0, 0], [size, 0], [size, size], [0, size]];
  // Keeps the part of a polygon where f(x, y) >= 0 (Sutherland–Hodgman, one edge).
  const clip = (pts: [number, number][], f: (x: number, y: number) => number) => {
    const out: [number, number][] = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length]!;
      const [fp, fq] = [f(...p), f(...q)];
      if (fp >= 0) out.push(p);
      if (fp >= 0 !== fq >= 0) {
        const t = fp / (fp - fq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    });
    return out;
  };
  const bands: [number, number][][] = [];
  for (let d = 2; d < 2 * size; d += 5) {
    const band = clip(clip(square, (x, y) => x + y - d), (x, y) => d + 2 - (x + y));
    if (band.length >= 3) bands.push(band);
  }
  return bands;
})();

function drawPattern(g: Graphics, px: number, py: number, pattern: Pattern, color: number): void {
  const ink = { color: 0x000000, alpha: 0.5 };
  // Diagonal stripes, two pixels wide, every five pixels: bands between x + y = d and d + 2.
  if (pattern === "stripes") for (const band of STRIPES) g.poly(band.flatMap(([x, y]) => [px + x, py + y])).fill(ink);
  else if (pattern === "dots") for (const [dx, dy] of [[3, 3], [11, 3], [7, 7], [3, 11], [11, 11]] as const) g.rect(px + dx, py + dy, 2, 2).fill({ color, alpha: 0.9 });
  else if (pattern === "cross") g.rect(px + 7, py + 4, 1, 7).fill(ink).rect(px + 4, py + 7, 7, 1).fill(ink);
}

/** How long each frame of moving terrain (water) shows. */
const TILE_FRAME_MS = 320;

export class MapView extends Container {
  private readonly terrainLayer = new Graphics();
  /** Terrain tiles that have artwork (drawn over the procedural tiles). */
  private readonly terrainArt = new Container();
  private readonly markerLayer = new Graphics();
  /** Darkens tiles the player can't see (fog of war). */
  private readonly fogLayer = new Graphics();
  private readonly overlay = new Graphics();
  private readonly pathLayer = new Graphics();
  private readonly unitLayer = new Container();
  /** Foresight (4.3, puzzles): where the enemies will go and whom they will strike. */
  private readonly foresightLayer = new Container();
  /** Snow, blowing sand and smoke (2.6), over the units. */
  readonly mapFx = new MapEffects();
  /** Each tile's artwork sprite (by index), if it has art. */
  private tileSprites: (Sprite | null)[] = [];
  /** Tiles whose art moves (water), with their frames. */
  private readonly animated = new Map<number, Texture[]>();
  private tileTime = 0;

  /** How many tiles are animated (for ?e2e). */
  get movingTiles(): number {
    return this.animated.size;
  }
  /** Floating effects (damage numbers, popups), above the units. */
  readonly fxLayer = new Container();
  readonly sprites = new Map<string, UnitSprite>();
  /** Tiles the player can see; null = no fog. Updated whenever units are synced. */
  seen: ReadonlySet<string> | null = null;

  constructor(
    private readonly data: GameData,
    /** Drawn between the units and the effects (the map cursor). */
    cursor: Container,
  ) {
    super();
    this.addChild(this.terrainLayer, this.terrainArt, this.markerLayer, this.fogLayer, this.overlay, this.pathLayer, this.unitLayer, this.foresightLayer, this.mapFx, cursor, this.fxLayer);
  }

  /** Redraws everything for a new battle (`weather`: the chapter's, if any). */
  reset(state: GameState, weather: Weather | null = null): void {
    for (const sprite of this.sprites.values()) sprite.destroy({ children: true });
    this.sprites.clear();
    this.drawTerrain(state);
    this.mapFx.reset(state, weather);
    this.drawMarkers(state);
    this.syncUnits(state);
  }

  drawTerrain(state: GameState): void {
    const { map } = state;
    const g = this.terrainLayer.clear();
    for (const child of this.terrainArt.removeChildren()) child.destroy();
    this.tileSprites = Array<Sprite | null>(map.width * map.height).fill(null);
    this.animated.clear();
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const id = terrainAt(this.data, map, { x, y }).id;
        if (!this.placeTile(map.width, { x, y }, id)) drawTerrainTile(g, id, x * TILE, y * TILE);
      }
    }
    // Faint grid lines make tile counting easier.
    for (let x = 1; x < map.width; x++) g.rect(x * TILE, 0, 1, map.height * TILE).fill({ color: 0x000000, alpha: 0.1 });
    for (let y = 1; y < map.height; y++) g.rect(0, y * TILE, map.width * TILE, 1).fill({ color: 0x000000, alpha: 0.1 });
  }

  /** Puts terrain `id`'s art on `p` (replacing what was there); false if it has no art. */
  private placeTile(width: number, p: Pos, id: string): boolean {
    const i = p.y * width + p.x;
    this.tileSprites[i]?.destroy();
    this.tileSprites[i] = null;
    this.animated.delete(i);
    const texture = art.tile(id);
    if (!texture) return false;
    const frames = art.tileFrames(id);
    const tile = new Sprite(frames ? frames[this.tileFrame(frames.length)]! : texture);
    tile.position.set(p.x * TILE, p.y * TILE);
    this.terrainArt.addChild(tile);
    this.tileSprites[i] = tile;
    if (frames) this.animated.set(i, frames);
    return true;
  }

  private tileFrame(count: number): number {
    return Math.floor(this.tileTime / TILE_FRAME_MS) % count;
  }

  /**
   * Changes one tile (a tide washing in, a village burning). Tiles without art need the whole
   * map redrawn (drawTerrain with the new state).
   */
  setTile(state: GameState, p: Pos, id: string): void {
    if (!this.placeTile(state.map.width, p, id)) this.drawTerrain(state);
  }

  /** Static map markers, e.g. the seize point. */
  private drawMarkers(state: GameState): void {
    const g = this.markerLayer.clear();
    const o = state.objective;
    const frame = (p: Pos, color: number) => {
      for (const [dx, dy, w, h] of [
        [0, 0, TILE, 2],
        [0, TILE - 2, TILE, 2],
        [0, 0, 2, TILE],
        [TILE - 2, 0, 2, TILE],
      ] as const) {
        g.rect(p.x * TILE + dx, p.y * TILE + dy, w, h).fill(color);
      }
    };
    if (o.type === "seize" || o.type === "defend" || o.type === "arrive") frame(o.at, o.type === "defend" ? PALETTE.enemy : PALETTE.crit);
    if (o.type === "escape" || o.type === "escort") for (const p of o.at) frame(p, PALETTE.crit);
    // Thieves' exits, in the enemy's colour: where stolen chests leave the map.
    const exits = new Set<string>();
    for (const u of [...state.units, ...state.reinforcements.map((r) => r.unit)]) for (const p of u.faction === "enemy" ? (u.aiExit ?? []) : []) exits.add(`${p.x},${p.y}`);
    for (const key of exits) {
      const [x, y] = key.split(",").map(Number);
      frame({ x: x!, y: y! }, PALETTE.enemy);
    }
  }

  /**
   * Foresight (4.3): for each enemy that moves, a dashed line to where it will stop; for each
   * attack, an arrow to its target with the damage it will take, and a cross on whoever falls.
   * Null clears it.
   */
  showForesight(f: Foresight | null, state: GameState): void {
    for (const child of this.foresightLayer.removeChildren()) child.destroy();
    if (!f) return;
    const g = new Graphics();
    this.foresightLayer.addChild(g);
    const c = (p: Pos) => ({ x: p.x * TILE + TILE / 2, y: p.y * TILE + TILE / 2 });
    const dashed = (a: Pos, b: Pos, color: number) => {
      const [p, q] = [c(a), c(b)];
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      for (let d = 0; d < len; d += 4) {
        const t0 = d / len;
        const t1 = Math.min(1, (d + 2) / len);
        g.moveTo(p.x + (q.x - p.x) * t0, p.y + (q.y - p.y) * t0).lineTo(p.x + (q.x - p.x) * t1, p.y + (q.y - p.y) * t1);
      }
      g.stroke({ width: 1, color, alpha: 0.9 });
    };
    const damage = new Map<string, number>();
    for (const m of f.moves) {
      if (m.from.x !== m.to.x || m.from.y !== m.to.y) {
        dashed(m.from, m.to, PALETTE.enemy);
        g.rect(m.to.x * TILE + 3, m.to.y * TILE + 3, TILE - 6, TILE - 6).stroke({ width: 1, color: PALETTE.enemy, alpha: 0.9 });
      }
      if (!m.targetId) continue;
      const target = state.units.find((u) => u.id === m.targetId);
      if (!target) continue;
      const [p, q] = [c(m.to), c(target.pos)];
      g.moveTo(p.x, p.y).lineTo(q.x, q.y).stroke({ width: 2, color: PALETTE.crit, alpha: 0.95 });
      const ang = Math.atan2(q.y - p.y, q.x - p.x);
      const tip = { x: q.x - Math.cos(ang) * 4, y: q.y - Math.sin(ang) * 4 };
      g.poly([tip.x + Math.cos(ang) * 3, tip.y + Math.sin(ang) * 3, tip.x + Math.cos(ang + 2.3) * 4, tip.y + Math.sin(ang + 2.3) * 4, tip.x + Math.cos(ang - 2.3) * 4, tip.y + Math.sin(ang - 2.3) * 4]).fill(PALETTE.crit);
      damage.set(target.id, (damage.get(target.id) ?? 0) + (m.damage ?? 0));
    }
    for (const [id, amount] of damage) {
      const u = state.units.find((x) => x.id === id)!;
      const falls = f.fallen.includes(id);
      if (falls) {
        const [x, y] = [u.pos.x * TILE, u.pos.y * TILE];
        g.moveTo(x + 2, y + 2).lineTo(x + TILE - 2, y + TILE - 2).moveTo(x + TILE - 2, y + 2).lineTo(x + 2, y + TILE - 2).stroke({ width: 2, color: PALETTE.enemy });
      }
      const text = label(`-${amount}`, { size: 7, bold: true, color: falls ? PALETTE.enemy : PALETTE.crit });
      text.anchor.set(0.5, 1);
      text.position.set(u.pos.x * TILE + TILE / 2, u.pos.y * TILE + 1);
      const bg = new Graphics().rect(text.x - text.width / 2 - 1, text.y - text.height, text.width + 2, text.height).fill({ color: 0x000000, alpha: 0.6 });
      this.foresightLayer.addChild(bg, text);
    }
  }

  /** The unit on `p`, unless it is an enemy hidden by fog. */
  visibleUnitAt(state: GameState, p: Pos): UnitState | undefined {
    const u = unitAt(state, p);
    return u && (u.faction !== "enemy" || canSee(this.seen, p)) ? u : undefined;
  }

  private drawFog(state: GameState): void {
    const g = this.fogLayer.clear();
    if (!this.seen) return;
    // Night is dark blue; a sandstorm is a haze of sand. On a map with day and night (4.2),
    // even what the army sees is a little dimmer at night.
    const fog = state.storm?.blowing ? { color: 0x8a6a3a, alpha: 0.7 } : { color: 0x050a1a, alpha: 0.55 };
    const dusk = state.daylight?.night ? { color: 0x050a1a, alpha: 0.2 } : null;
    const { width, height } = state.map;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!this.seen.has(`${x},${y}`)) g.rect(x * TILE, y * TILE, TILE, TILE).fill(fog);
        else if (dusk) g.rect(x * TILE, y * TILE, TILE, TILE).fill(dusk);
      }
    }
  }

  /** Brings sprites (and fog) in line with the state: new units, deaths, promotions, positions. */
  syncUnits(state: GameState): void {
    this.seen = visibleTiles(this.data, state);
    this.drawFog(state);
    this.mapFx.sync(state);
    const alive = new Set(state.units.map((u) => u.id));
    for (const [id, sprite] of this.sprites) {
      if (!alive.has(id)) {
        sprite.destroy({ children: true });
        this.sprites.delete(id);
      }
    }
    for (const unit of state.units) {
      const key = `${unit.classId}:${unit.faction}`;
      let sprite = this.sprites.get(unit.id);
      if (sprite && sprite.key !== key) {
        // Promoted or changed sides: draw it anew.
        sprite.destroy({ children: true });
        sprite = undefined;
      }
      if (!sprite) {
        sprite = new UnitSprite(getClass(this.data, unit.classId).letter, art.unit(unit.classId, unit.faction), key);
        this.sprites.set(unit.id, sprite);
        this.unitLayer.addChild(sprite);
      }
      sprite.update(unit);
      sprite.alpha = 1;
      sprite.visible = unit.faction !== "enemy" || canSee(this.seen, unit.pos);
      sprite.position.set(unit.pos.x * TILE, unit.pos.y * TILE);
    }
  }

  placeSprite(unitId: string, p: Pos): void {
    this.sprites.get(unitId)?.position.set(p.x * TILE, p.y * TILE);
  }

  animate(dtMs: number): void {
    for (const sprite of this.sprites.values()) sprite.animate(dtMs);
    const before = this.tileTime;
    this.tileTime += dtMs;
    if (Math.floor(before / TILE_FRAME_MS) !== Math.floor(this.tileTime / TILE_FRAME_MS)) {
      for (const [i, frames] of this.animated) this.tileSprites[i]!.texture = frames[this.tileFrame(frames.length)]!;
    }
    this.mapFx.update(dtMs);
  }

  /** Draws the highlights (replacing the previous ones). */
  highlight(h: Highlights): void {
    const g = this.overlay.clear();
    // Colour-blind mode marks each kind of tile with a pattern as well as a colour.
    const patterned = isColorBlind();
    const tile = (key: string, color: number, alpha: number, pattern: Pattern = "none") => {
      const [x, y] = key.split(",").map(Number) as [number, number];
      g.rect(x * TILE, y * TILE, TILE - 1, TILE - 1).fill({ color, alpha });
      if (patterned) drawPattern(g, x * TILE, y * TILE, pattern, color);
    };
    for (const key of h.danger ?? []) tile(key, PALETTE.threat, 0.22, "dots");
    if (h.threat) {
      for (const key of h.threat.move) tile(key, PALETTE.moveRange, 0.5);
      for (const key of h.threat.attack) tile(key, PALETTE.attackRange, 0.45, "stripes");
    }
    for (const p of h.tiles?.at ?? []) tile(posKey(p), h.tiles!.color, 0.45, h.tiles!.color === PALETTE.staffRange ? "cross" : "stripes");
    this.drawPath(h.path ?? []);
  }

  private drawPath(path: readonly Pos[]): void {
    const g = this.pathLayer.clear();
    if (path.length < 2) return;
    const c = (p: Pos) => ({ x: p.x * TILE + TILE / 2, y: p.y * TILE + TILE / 2 });

    for (const [width, color] of [
      [6, PALETTE.pathEdge],
      [4, PALETTE.path],
    ] as const) {
      for (let i = 1; i < path.length; i++) {
        const a = c(path[i - 1]!);
        const b = c(path[i]!);
        const half = width / 2;
        const x = Math.min(a.x, b.x) - half;
        const y = Math.min(a.y, b.y) - half;
        g.rect(x, y, Math.abs(a.x - b.x) + width, Math.abs(a.y - b.y) + width).fill(color);
      }
    }

    // Arrowhead pointing along the last step.
    const end = c(path[path.length - 1]!);
    const prev = c(path[path.length - 2]!);
    const dx = Math.sign(end.x - prev.x);
    const dy = Math.sign(end.y - prev.y);
    const tip = { x: end.x + dx * 6, y: end.y + dy * 6 };
    const l = { x: end.x - dy * 6, y: end.y + dx * 6 };
    const r = { x: end.x + dy * 6, y: end.y - dx * 6 };
    g.poly([tip.x, tip.y, l.x, l.y, r.x, r.y]).fill(PALETTE.path).stroke({ width: 1, color: PALETTE.pathEdge });
  }
}
