// Living maps (2.6): what moves on the battle map besides the units. Snow falls in the
// mountains (a chapter's `weather`), sand blows across the map while a sandstorm rages, and
// smoke rises from burned villages and burning forests. Drawn over the units, in map pixels; purely decoration.
// Also the order a rising or falling tide reaches its tiles (tideWaves), for the playback.

import { Container, Graphics } from "pixi.js";
import type { GameState, MapState, Pos } from "../../engine/types";
import { TILE } from "../theme";

/** A chapter's weather (content `weather`): heavy snow or a few flakes. */
export type Weather = "snow" | "flurries";

/** Flakes per 1,000 square pixels of map. */
const FLAKE_DENSITY: Readonly<Record<Weather, number>> = { snow: 3.2, flurries: 0.8 };
const SAND_DENSITY = 1.6;
/** A burned village puffs smoke this often (ms), and a puff lasts PUFF_MS. */
const PUFF_EVERY = 420;
const PUFF_MS = 2600;

type Flake = { x: number; y: number; vy: number; sway: number; phase: number; size: number };
type Grain = { x: number; y: number; vx: number; vy: number; len: number; alpha: number };
type Puff = { x: number; y: number; age: number; drift: number };

export class MapEffects extends Container {
  private readonly g = new Graphics();
  private weather: Weather | null = null;
  private mapW = 0;
  private mapH = 0;
  private time = 0;
  private flakes: Flake[] = [];
  private grains: Grain[] = [];
  private puffs: Puff[] = [];
  private blowing = false;
  private smokeFrom: readonly Pos[] = [];
  private puffClock = 0;

  constructor() {
    super();
    this.addChild(this.g);
  }

  /** A new battle: its map size and weather. */
  reset(state: GameState, weather: Weather | null): void {
    this.mapW = state.map.width * TILE;
    this.mapH = state.map.height * TILE;
    this.weather = weather;
    this.flakes = weather ? Array.from({ length: Math.round((this.mapW * this.mapH * FLAKE_DENSITY[weather]) / 1000) }, () => this.flake(true)) : [];
    this.grains = [];
    this.puffs = [];
    this.sync(state);
    // A storm already blowing (a resumed battle) fills the map at once.
    if (this.blowing) this.grains = Array.from({ length: this.grainCount() }, () => this.grain(true));
  }

  /** Follows the state: whether the sandstorm blows, which villages burned. */
  sync(state: GameState): void {
    this.blowing = state.storm?.blowing === true;
    // Smoke rises from burned villages and from fires (4.2).
    this.smokeFrom = [...state.villages.filter((v) => v.razed).map((v) => v.at), ...(state.fire?.burning ?? []).map((f) => f.at)];
  }

  private grainCount(): number {
    return Math.round((this.mapW * this.mapH * SAND_DENSITY) / 1000);
  }

  private flake(anywhere: boolean): Flake {
    const near = Math.random() < 0.4;
    return {
      x: Math.random() * this.mapW,
      y: anywhere ? Math.random() * this.mapH : -2,
      vy: near ? 16 + Math.random() * 8 : 8 + Math.random() * 6,
      sway: 2 + Math.random() * 4,
      phase: Math.random() * Math.PI * 2,
      size: near ? 2 : 1,
    };
  }

  private grain(anywhere: boolean): Grain {
    return {
      x: anywhere ? Math.random() * this.mapW : this.mapW + Math.random() * 40,
      y: Math.random() * this.mapH,
      vx: -(110 + Math.random() * 90),
      vy: 6 + Math.random() * 10,
      len: 2 + Math.floor(Math.random() * 4),
      alpha: 0.35 + Math.random() * 0.4,
    };
  }

  update(dtMs: number): void {
    const dt = Math.min(dtMs, 100) / 1000;
    this.time += dt;
    // Snow drifts down, swaying, and starts again at the top.
    for (const f of this.flakes) {
      f.y += f.vy * dt;
      if (f.y > this.mapH + 2) Object.assign(f, this.flake(false));
    }
    // Sand streams in from the right while the storm blows, and runs out when it stops.
    const want = this.blowing ? this.grainCount() : 0;
    for (const s of this.grains) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    this.grains = this.grains.filter((s) => s.x > -8 && s.y < this.mapH + 4);
    while (this.grains.length < want) this.grains.push(this.grain(false));
    // Smoke puffs rise from burned villages, grow and fade.
    this.puffClock += dtMs;
    if (this.puffClock >= PUFF_EVERY) {
      this.puffClock %= PUFF_EVERY;
      for (const p of this.smokeFrom) this.puffs.push({ x: p.x * TILE + 6 + Math.random() * 4, y: p.y * TILE + 6, age: 0, drift: 2 + Math.random() * 4 });
    }
    for (const p of this.puffs) {
      p.age += dtMs;
      p.y -= 9 * dt;
      p.x += p.drift * dt;
    }
    this.puffs = this.puffs.filter((p) => p.age < PUFF_MS);
    this.draw();
  }

  private draw(): void {
    const g = this.g.clear();
    for (const p of this.puffs) {
      const t = p.age / PUFF_MS;
      g.circle(p.x, p.y, 1.5 + t * 3.5).fill({ color: t < 0.15 ? 0x6a6058 : 0x56565c, alpha: 0.55 * (1 - t) });
    }
    for (const s of this.grains) g.rect(Math.round(s.x), Math.round(s.y), s.len, 1).fill({ color: 0xe0c084, alpha: s.alpha });
    for (const f of this.flakes) {
      const x = f.x + Math.sin(this.time * 1.3 + f.phase) * f.sway;
      g.rect(Math.round(x), Math.round(f.y), f.size, f.size).fill({ color: 0xf4f8ff, alpha: f.size === 2 ? 0.9 : 0.7 });
    }
  }

  /** What is moving, for end-to-end tests (?e2e). */
  debugInfo(): { weather: Weather | null; flakes: number; sand: number; smoke: number } {
    return { weather: this.weather, flakes: this.flakes.length, sand: this.grains.length, smoke: this.smokeFrom.length };
  }
}

/**
 * The order a tide reaches `tiles`: in waves by distance from the open water (the map's sea,
 * water and shallows outside the tidal flats), nearest first. Without open water, all at once.
 */
export function tideWaves(map: MapState, tiles: readonly Pos[]): Pos[][] {
  const key = (p: Pos) => p.y * map.width + p.x;
  const tidal = new Set(tiles.map(key));
  const dist = new Map<number, number>();
  let frontier: Pos[] = [];
  const wet = new Set(["sea", "water", "shallows", "lake"]);
  for (let y = 0; y < map.height; y++)
    for (let x = 0; x < map.width; x++) {
      const i = y * map.width + x;
      if (!tidal.has(i) && wet.has(map.terrain[i]!)) frontier.push({ x, y });
    }
  for (let d = 1; frontier.length > 0; d++) {
    const next: Pos[] = [];
    for (const p of frontier)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const q = { x: p.x + dx, y: p.y + dy };
        if (q.x < 0 || q.y < 0 || q.x >= map.width || q.y >= map.height) continue;
        const k = key(q);
        if (dist.has(k) || (!tidal.has(k) && wet.has(map.terrain[k]!))) continue;
        dist.set(k, d);
        next.push(q);
      }
    frontier = next;
  }
  const waves: Pos[][] = [];
  for (const p of tiles) {
    const d = dist.get(key(p)) ?? 1;
    (waves[d - 1] ??= []).push(p);
  }
  return waves.filter((w) => w.length > 0);
}
