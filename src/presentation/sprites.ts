// Sprite registry: the only place that knows what things look like.
// Milestone 1 draws everything procedurally as placeholders; real art replaces this module.

import { Container, Graphics, Sprite, Text, type Texture } from "pixi.js";
import type { Faction, UnitState } from "../engine/types";
import { FONT, PALETTE, TERRAIN_COLORS, TILE } from "./theme";

const FALLBACK: readonly [number, number] = [0xff00ff, 0x000000];

/** Draws one terrain tile with its top-left corner at (px, py). */
export function drawTerrainTile(g: Graphics, terrainId: string, px: number, py: number): void {
  const [base, detail] = TERRAIN_COLORS[terrainId] ?? FALLBACK;
  g.rect(px, py, TILE, TILE).fill(base);

  const r = (x: number, y: number, w: number, h: number, color = detail) => g.rect(px + x, py + y, w, h).fill(color);
  const tri = (x: number, y: number, w: number, h: number, color = detail) =>
    g.poly([px + x, py + y + h, px + x + w / 2, py + y, px + x + w, py + y + h]).fill(color);

  switch (terrainId) {
    case "plains":
      r(3, 4, 1, 1);
      r(11, 10, 1, 1);
      break;
    case "forest":
      tri(1, 2, 7, 7);
      tri(8, 6, 7, 8);
      r(4, 9, 1, 2, 0x5a3a1a);
      r(11, 14, 1, 2, 0x5a3a1a);
      break;
    case "mountain":
      tri(1, 3, 14, 12);
      break;
    case "peak":
      tri(1, 1, 14, 14, 0x5a4634);
      tri(5, 1, 6, 5);
      break;
    case "water":
      r(2, 4, 5, 1);
      r(9, 10, 5, 1);
      break;
    case "bridge":
      for (let y = 1; y < TILE; y += 4) r(0, y, TILE, 1);
      break;
    case "wall":
      for (let y = 0; y < TILE; y += 4) r(0, y, TILE, 1);
      r(4, 1, 1, 3);
      r(12, 5, 1, 3);
      r(4, 9, 1, 3);
      r(12, 13, 1, 3);
      break;
    case "fort":
      r(3, 3, 10, 10);
      r(5, 5, 6, 6, base);
      r(7, 9, 2, 4);
      break;
    case "village":
      tri(2, 2, 12, 6, 0xb04030);
      r(4, 8, 8, 6);
      r(7, 11, 2, 3, 0x5a3a1a);
      break;
    case "throne":
      r(4, 2, 8, 12);
      r(6, 4, 4, 6, base);
      break;
    case "floor":
      r(0, 0, TILE, 1);
      r(0, 0, 1, TILE);
      r(8, 8, TILE / 2, 1);
      r(8, 8, 1, TILE / 2);
      break;
    case "pillar":
      r(4, 1, 8, 14);
      r(3, 1, 10, 2);
      r(3, 13, 10, 2);
      break;
    case "gate":
      r(1, 1, 14, 14);
      r(3, 3, 4, 12, base);
      r(9, 3, 4, 12, base);
      break;
    case "sea":
      r(1, 3, 6, 1);
      r(9, 7, 6, 1);
      r(3, 12, 6, 1);
      break;
    case "ballista":
      r(0, 0, TILE, 1, 0xa48c66);
      r(0, 0, 1, TILE, 0xa48c66);
      r(3, 7, 10, 2);
      r(7, 3, 2, 10);
      r(12, 6, 3, 4, 0x8a6a40);
      break;
    case "sand":
      r(2, 3, 3, 1);
      r(9, 7, 4, 1);
      r(4, 12, 3, 1);
      break;
    case "oasis":
      r(3, 4, 10, 8);
      r(2, 6, 12, 4);
      r(5, 6, 3, 1, 0x8cc8f0);
      r(2, 2, 2, 3, 0x3a8a3a);
      r(12, 11, 2, 3, 0x3a8a3a);
      break;
    case "ruins":
      r(2, 9, 5, 5);
      r(9, 6, 4, 8);
      r(3, 7, 2, 2, 0x2a2a2a);
      r(10, 4, 2, 2, 0x2a2a2a);
      break;
    case "door":
      r(0, 0, TILE, TILE, 0x3a2410);
      r(2, 1, 12, 15);
      for (let x = 4; x < 14; x += 3) r(x, 1, 1, 15, 0x4a2c14);
      r(10, 8, 2, 2, 0xe0c040);
      break;
    case "chest":
    case "chest_empty":
      r(0, 0, TILE, 1, 0xa48c66);
      r(0, 0, 1, TILE, 0xa48c66);
      r(3, 6, 10, 7, terrainId === "chest" ? detail : 0x5a4020);
      r(3, 6, 10, 1, 0x5a3a10);
      if (terrainId === "chest") r(7, 8, 2, 2, 0xfff0a0);
      break;
  }
}

/** Read when drawing, so a palette change (Options → Colours) shows on the next redraw. */
const FACTION_COLORS: Readonly<Record<Faction, number>> = {
  get player() {
    return PALETTE.player;
  },
  get enemy() {
    return PALETTE.enemy;
  },
  get ally() {
    return PALETTE.ally;
  },
};

/** Placeholder unit: a coloured box with the class letter and a tiny HP bar. */
const FRAME_MS = 400;

export class UnitSprite extends Container {
  private readonly box = new Graphics();
  private readonly flashOverlay = new Graphics();
  private readonly letter: Text;
  /** Artwork, when assets/units/ has a sprite for this class. */
  private readonly art: Sprite | null;
  private frameTime = 0;
  private fill: number = PALETTE.player;
  private faction: Faction = "player";
  private hp = 1;
  private maxHp = 1;
  private carrying = false;
  private asleep = false;

  /**
   * @param key identifies what the sprite depicts (class and faction); the scene
   *   recreates the sprite when a unit's key changes (promotion, recruitment).
   */
  constructor(
    letter: string,
    private readonly frames: Texture[] | null,
    readonly key: string,
  ) {
    super();
    this.letter = new Text({
      text: letter,
      style: { fontFamily: FONT, fontSize: 9, fontWeight: "bold", fill: PALETTE.letter },
    });
    this.letter.anchor.set(0.5);
    this.letter.position.set(TILE / 2, 7);
    this.flashOverlay.rect(1, 1, 14, 14).fill(0xffffff);
    this.flashOverlay.alpha = 0;
    this.art = frames ? new Sprite(frames[0]) : null;
    if (this.art) this.letter.visible = false;
    // With artwork the box only holds overlays (HP bar, badges), so it goes on top.
    if (this.art) this.addChild(this.art, this.box, this.letter, this.flashOverlay);
    else this.addChild(this.box, this.letter, this.flashOverlay);
  }

  update(unit: UnitState): void {
    this.carrying = unit.carrying !== undefined;
    this.asleep = (unit.sleep ?? 0) > 0;
    this.faction = unit.faction;
    this.fill = unit.hasActed ? PALETTE.acted : FACTION_COLORS[unit.faction];
    this.letter.alpha = unit.hasActed ? 0.7 : 1;
    if (this.art) this.art.tint = unit.hasActed ? 0x808080 : 0xffffff;
    this.setHp(unit.hp, unit.stats.hp);
  }

  /** Advances the idle animation of artwork with several frames. */
  animate(dtMs: number): void {
    if (!this.art || !this.frames || this.frames.length < 2) return;
    this.frameTime += dtMs;
    this.art.texture = this.frames[Math.floor(this.frameTime / FRAME_MS) % this.frames.length]!;
  }

  /** Shows an HP value without touching the rest of the unit's state (used during combat playback). */
  setHp(hp: number, maxHp: number): void {
    this.hp = hp;
    this.maxHp = maxHp;
    this.redraw();
  }

  /** 0 = normal, 1 = fully white (hit flash). */
  set flash(amount: number) {
    this.flashOverlay.alpha = amount;
  }

  private redraw(): void {
    const ratio = this.maxHp > 0 ? Math.max(0, this.hp / this.maxHp) : 0;
    this.box.clear();
    if (this.art) {
      // Artwork keeps rows 14–15 free: a 1-pixel HP bar over a faction-coloured line.
      this.box
        .rect(2, 14, 12, 1)
        .fill(PALETTE.hpBack)
        .rect(2, 14, Math.round(12 * ratio), 1)
        .fill(PALETTE.hpFill);
      // The faction line also differs in pattern, not just colour (colour-blind players):
      // player solid, enemy dashed, ally dotted.
      const color = FACTION_COLORS[this.faction];
      const [on, off] = this.faction === "player" ? [12, 0] : this.faction === "enemy" ? [2, 1] : [1, 1];
      for (let x = 2; x < 14; x += on + off) this.box.rect(x, 15, Math.min(on, 14 - x), 1).fill(color);
    } else {
      this.box
        .rect(1, 1, 14, 14)
        .fill(PALETTE.unitBorder)
        .rect(2, 2, 12, 12)
        .fill(this.fill)
        .rect(2, 12, 12, 2)
        .fill(PALETTE.hpBack)
        .rect(2, 12, Math.round(12 * ratio), 2)
        .fill(PALETTE.hpFill);
    }
    // Carrying a rescued ally: a small badge in the top-right corner.
    if (this.carrying) this.box.rect(10, 0, 6, 6).fill(PALETTE.unitBorder).rect(11, 1, 4, 4).fill(PALETTE.crit);
    // Asleep: a small "z" mark in the top-left corner.
    if (this.asleep) this.box.rect(0, 0, 6, 6).fill(PALETTE.unitBorder).rect(1, 1, 4, 1).fill(0x9ad0ff).rect(3, 2, 1, 1).fill(0x9ad0ff).rect(2, 3, 1, 1).fill(0x9ad0ff).rect(1, 4, 4, 1).fill(0x9ad0ff);
  }
}

export const factionColor = (f: Faction): number => FACTION_COLORS[f];
