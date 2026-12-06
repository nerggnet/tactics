// The title screen's picture (5.1): the painted scene (assets/title/background.png, from
// tools/pixelart/title.mjs) with what moves on it: stars twinkle, mist drifts along the
// valley, embers rise from the palace windows, the serpent's eye glows, and now and then a
// gleam runs across the gold lettering. Purely decoration; without the art it falls back to
// a plain night-blue grid.

import { Container, Graphics, Sprite } from "pixi.js";
import { art } from "./art";
import { SCREEN_H, SCREEN_W } from "./theme";

/** Where the painting's moving parts are (TITLE_SPOTS in tools/pixelart/title.mjs). */
const EYE = { x: 173, y: 62 };
const WINDOWS: readonly (readonly [number, number])[] = [[149, 98], [167, 92], [208, 96], [224, 90], [216, 104], [156, 106]];
const HORIZON = 122;
/** How long the logo takes to come in, and how often the gleam crosses it (ms). */
export const LOGO_IN_MS = 900;
const GLEAM_EVERY_MS = 5200;
const GLEAM_MS = 900;

type Star = { g: Graphics; phase: number; speed: number };
type Ember = { x: number; y: number; vy: number; drift: number; life: number; age: number };
type Mist = { x: number; y: number; w: number; speed: number; alpha: number };

/** A small deterministic random source, so the sky looks the same every time. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export class TitleBackdrop extends Container {
  private readonly stars: Star[] = [];
  private readonly embers: Ember[] = [];
  private readonly mists: Mist[] = [];
  private readonly emberLayer = new Graphics();
  private readonly mistLayer = new Graphics();
  private readonly eye = new Graphics();
  private time = 0;
  private emberClock = 0;
  private readonly random = seeded(7);
  /** Whether the painted scene is there (false: the plain fallback). */
  readonly painted: boolean;

  constructor() {
    super();
    const picture = art.title("background");
    this.painted = picture !== null;
    if (!picture) {
      const g = new Graphics().rect(0, 0, SCREEN_W, SCREEN_H).fill(0x0c1430);
      for (let y = 0; y < SCREEN_H; y += 16) g.rect(0, y, SCREEN_W, 1).fill({ color: 0x1c2c6c, alpha: 0.5 });
      for (let x = 0; x < SCREEN_W; x += 16) g.rect(x, 0, 1, SCREEN_H).fill({ color: 0x1c2c6c, alpha: 0.5 });
      this.addChild(g);
      return;
    }
    this.addChild(new Sprite(picture));
    const r = seeded(3);
    for (let i = 0; i < 26; i++) {
      const g = new Graphics();
      const bright = r() < 0.35;
      g.rect(0, 0, 1, 1).fill(bright ? 0xfff6d0 : 0xb8c0f0);
      if (bright) g.rect(-1, 0, 3, 1).fill({ color: 0xfff6d0, alpha: 0.35 }).rect(0, -1, 1, 3).fill({ color: 0xfff6d0, alpha: 0.35 });
      g.position.set(Math.floor(r() * SCREEN_W), Math.floor(r() * 60));
      this.stars.push({ g, phase: r() * Math.PI * 2, speed: 0.6 + r() * 1.6 });
      this.addChild(g);
    }
    for (let i = 0; i < 5; i++) {
      this.mists.push({ x: r() * SCREEN_W, y: HORIZON + 6 + r() * 26, w: 50 + r() * 60, speed: 2 + r() * 4, alpha: 0.08 + r() * 0.08 });
    }
    this.addChild(this.mistLayer, this.eye, this.emberLayer);
  }

  update(dtMs: number): void {
    if (!this.painted) return;
    const dt = Math.min(dtMs, 100) / 1000;
    this.time += dt;
    for (const s of this.stars) s.g.alpha = 0.35 + 0.65 * Math.max(0, Math.sin(this.time * s.speed + s.phase));
    // Mist drifts east along the valley and comes round again.
    const m = this.mistLayer.clear();
    for (const mist of this.mists) {
      mist.x += mist.speed * dt;
      if (mist.x - mist.w / 2 > SCREEN_W) mist.x = -mist.w / 2;
      m.ellipse(mist.x, mist.y, mist.w / 2, 3).fill({ color: 0xc8c0e0, alpha: mist.alpha });
      m.ellipse(mist.x + mist.w / 5, mist.y - 2, mist.w / 4, 2).fill({ color: 0xd8d0f0, alpha: mist.alpha * 0.8 });
    }
    // The serpent's eye smoulders.
    const glow = 0.5 + 0.5 * Math.sin(this.time * 2.2);
    this.eye.clear().circle(EYE.x + 1, EYE.y, 2.5 + glow).fill({ color: 0xff4a3a, alpha: 0.18 + glow * 0.2 }).rect(EYE.x, EYE.y, 2, 1).fill(glow > 0.6 ? 0xffd0a0 : 0xff4a3a);
    // Embers rise from the windows, flicker and die.
    this.emberClock += dtMs;
    while (this.emberClock > 260) {
      this.emberClock -= 260;
      const [wx, wy] = WINDOWS[Math.floor(this.random() * WINDOWS.length)]!;
      this.embers.push({ x: wx + this.random() * 2, y: wy, vy: 6 + this.random() * 6, drift: (this.random() - 0.5) * 6, life: 1.6 + this.random() * 1.4, age: 0 });
    }
    const e = this.emberLayer.clear();
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const em = this.embers[i]!;
      em.age += dt;
      em.y -= em.vy * dt;
      em.x += Math.sin(em.age * 3 + em.drift) * 0.15 + em.drift * dt * 0.3;
      if (em.age > em.life) {
        this.embers.splice(i, 1);
        continue;
      }
      const fade = 1 - em.age / em.life;
      e.rect(Math.round(em.x), Math.round(em.y), 1, 1).fill({ color: fade > 0.5 ? 0xffd070 : 0xe06030, alpha: fade });
    }
  }
}

/**
 * The game's name in gold (assets/title/logo.png) and the subtitle under it, coming in from
 * above, with a gleam that crosses the letters now and then. Null without the art.
 */
export class TitleLogo extends Container {
  private readonly logo: Sprite;
  private readonly subtitle: Sprite;
  private readonly gleam = new Graphics();
  private time = 0;
  readonly logoHeight: number;

  static create(): TitleLogo | null {
    const logo = art.title("logo");
    const subtitle = art.title("subtitle");
    return logo && subtitle ? new TitleLogo(new Sprite(logo), new Sprite(subtitle)) : null;
  }

  private constructor(logo: Sprite, subtitle: Sprite) {
    super();
    this.logo = logo;
    this.subtitle = subtitle;
    logo.position.set(Math.round((SCREEN_W - logo.width) / 2), 0);
    subtitle.position.set(Math.round((SCREEN_W - subtitle.width) / 2), Math.round(logo.height) + 1);
    this.logoHeight = Math.round(logo.height + subtitle.height + 1);
    // The gleam only shows on the letters: a copy of the logo masks it.
    const mask = new Sprite(logo.texture);
    mask.position.copyFrom(logo.position);
    this.gleam.mask = mask;
    this.addChild(logo, subtitle, this.gleam, mask);
    this.update(0);
  }

  /** Skips the entrance (any button on the title screen). */
  finish(): void {
    this.time = Math.max(this.time, LOGO_IN_MS);
    this.update(0);
  }

  update(dtMs: number): void {
    this.time += dtMs;
    const t = Math.min(1, this.time / LOGO_IN_MS);
    const ease = 1 - (1 - t) ** 3;
    this.logo.alpha = ease;
    this.logo.y = Math.round(-8 * (1 - ease));
    this.subtitle.alpha = Math.min(1, Math.max(0, (this.time - LOGO_IN_MS * 0.5) / (LOGO_IN_MS * 0.6)));
    // A diagonal band of light sweeps left to right across the letters.
    const g = this.gleam.clear();
    const since = this.time - LOGO_IN_MS;
    if (since < 0) return;
    const p = (since % GLEAM_EVERY_MS) / GLEAM_MS;
    if (p > 1) return;
    const x = this.logo.x - 20 + p * (this.logo.width + 40);
    const h = this.logo.height;
    g.poly([x, this.logo.y, x + 8, this.logo.y, x - 4, this.logo.y + h, x - 12, this.logo.y + h]).fill({ color: 0xffffff, alpha: 0.55 });
    g.poly([x + 10, this.logo.y, x + 12, this.logo.y, x, this.logo.y + h, x - 2, this.logo.y + h]).fill({ color: 0xffffff, alpha: 0.35 });
  }
}
