// A tiny pixel canvas with the drawing helpers the generators need.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { encodePng } from "./png.mjs";

/** "#rrggbb" → [r, g, b, 255]; null → transparent. */
export const rgb = (hex) => (hex === null ? [0, 0, 0, 0] : [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255]);

/** Deterministic pseudo-random numbers (mulberry32), so every run draws the same art. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h * 4);
  }
  inside(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  get(x, y) {
    if (!this.inside(x, y)) return [0, 0, 0, 0];
    const i = (y * this.w + x) * 4;
    return [this.px[i], this.px[i + 1], this.px[i + 2], this.px[i + 3]];
  }
  opaque(x, y) {
    return this.get(x, y)[3] > 0;
  }
  set(x, y, color) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this.inside(x, y) || color === undefined) return this;
    const c = typeof color === "string" || color === null ? rgb(color) : color;
    const i = (y * this.w + x) * 4;
    this.px.set(c, i);
    return this;
  }
  rect(x, y, w, h, color) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, color);
    return this;
  }
  fill(color) {
    return this.rect(0, 0, this.w, this.h, color);
  }
  /** Filled ellipse centred on (cx, cy) with radii rx, ry (half-pixel friendly). */
  ellipse(cx, cy, rx, ry, color) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, color);
      }
    return this;
  }
  /** Draws an ASCII grid: each character maps to a colour via `palette` ('.' and ' ' are skipped). */
  grid(x0, y0, rows, palette) {
    rows.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch === "." || ch === " ") return;
        if (!(ch in palette)) throw new Error(`No colour for '${ch}'`);
        this.set(x0 + x, y0 + y, palette[ch]);
      }),
    );
    return this;
  }
  /** Draws another canvas on top (transparent pixels are skipped). */
  draw(other, x0 = 0, y0 = 0, { flip = false } = {}) {
    for (let y = 0; y < other.h; y++)
      for (let x = 0; x < other.w; x++) {
        const c = other.get(flip ? other.w - 1 - x : x, y);
        if (c[3] > 0) this.set(x0 + x, y0 + y, c);
      }
    return this;
  }
  /** Adds a 1-pixel outline around every opaque shape (transparent neighbours only). */
  outline(color, { diagonal = false } = {}) {
    const marks = [];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.opaque(x, y)) continue;
        const n = [[1, 0], [-1, 0], [0, 1], [0, -1], ...(diagonal ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : [])];
        if (n.some(([dx, dy]) => this.opaque(x + dx, y + dy))) marks.push([x, y]);
      }
    for (const [x, y] of marks) this.set(x, y, color);
    return this;
  }
  /** Replaces colours: map of "#rrggbb" → "#rrggbb". */
  recolor(map) {
    const out = this.clone();
    const m = new Map(Object.entries(map).map(([a, b]) => [rgb(a).join(","), rgb(b)]));
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const k = this.get(x, y).join(",");
        if (m.has(k)) out.set(x, y, m.get(k));
      }
    return out;
  }
  clone() {
    const c = new Canvas(this.w, this.h);
    c.px.set(this.px);
    return c;
  }
  /** Copies a region into a new canvas. */
  crop(x0, y0, w, h) {
    const c = new Canvas(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) c.set(x, y, this.get(x0 + x, y0 + y));
    return c;
  }
  /** Nearest-neighbour scale (for previews). */
  scaled(k) {
    const c = new Canvas(this.w * k, this.h * k);
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) c.set(x, y, this.get(Math.floor(x / k), Math.floor(y / k)));
    return c;
  }
  save(path) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, encodePng(this.w, this.h, this.px));
  }
}

/** Lays canvases out in a grid on a background (preview sheets). */
export function sheet(items, { cols = 8, scale = 4, gap = 2, bg = "#30303a" } = {}) {
  const cw = Math.max(...items.map((c) => c.w));
  const ch = Math.max(...items.map((c) => c.h));
  const rows = Math.ceil(items.length / cols);
  const out = new Canvas(cols * (cw + gap) + gap, rows * (ch + gap) + gap).fill(bg);
  items.forEach((c, i) => out.draw(c, gap + (i % cols) * (cw + gap), gap + Math.floor(i / cols) * (ch + gap)));
  return out.scaled(scale);
}
