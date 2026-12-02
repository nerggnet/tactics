// The battle screen: a close-up of a fight, as in the GBA games. The two fighters stand on
// their terrain (yours on the left facing right, the enemy on the right facing left), wind
// up and strike in turn — melee fighters dash in, archers and throwers send a projectile,
// mages a spell — with flashes, shakes, damage numbers and draining HP bars below.
//
// It is played as a list of animations (see playback.ts) on top of the map, which the
// battle scene keeps underneath; Options → Battle scenes: Off shows fights on the map.

import { Container, Graphics, Sprite, TilingSprite, type Text, type Texture } from "pixi.js";
import type { CombatantStats, Strike } from "../../engine/combat";
import type { GameEvent } from "../../engine/actions";
import { getClass, getUnit, manhattan, terrainAt } from "../../engine/grid";
import type { Faction, GameData, GameState, UnitState, WeaponType } from "../../engine/types";
import { Call, Delay, Tween, type Anim } from "../animations";
import type { Button } from "../input";
import { art, BATTLE_FRAME } from "../art";
import { audio } from "../audio";
import { PALETTE, SCREEN_H, SCREEN_W, TERRAIN_COLORS } from "../theme";
import { label } from "../ui";

type CombatEvent = Extract<GameEvent, { type: "combat" }>;

/** Fighters are drawn at 3× (24×20 frames → 72×60). */
const SCALE = 3;
/** The ground line the fighters stand on, and the top of the info panels. */
const GROUND_Y = 102;
const PANEL_Y = 118;
/** Feet are on row 17 of a battle frame. */
const FEET = 18;
/** Where each side's frame starts (x), and how far a melee fighter dashes in. */
const HOME_X = { left: 18, right: SCREEN_W - 18 - BATTLE_FRAME.w * SCALE } as const;
const DASH = 58;

const MELEE: ReadonlySet<WeaponType> = new Set(["sword", "lance", "axe"]);
const SPELL_COLORS: Partial<Record<WeaponType, number>> = { anima: 0xff7a30, light: 0xfff0a0, dark: 0xa050e0 };
const INDOOR = new Set(["floor", "pillar", "throne", "door", "gate", "chest", "chest_empty", "wall"]);
const SIDE_FILL: Readonly<Record<Faction, number>> = { player: 0x1c2c6c, ally: 0x1c5a2c, enemy: 0x6a1c26 };

/** The battle screen's container label (the e2e hook looks for it). */
export const BATTLE_SCREEN = "battle-screen";

/** Whether a battle screen can be shown for these units (it needs their artwork). */
export function hasBattleArt(units: readonly UnitState[]): boolean {
  return units.every((u) => art.battle(u.classId, u.faction) ?? art.unit(u.classId, u.faction));
}

/** One fighter: its poses, a white flash on top, and where it stands. */
class Fighter extends Container {
  private readonly body: Sprite;
  private readonly flash: Sprite;
  private readonly frames: Texture[];
  readonly home: number;

  constructor(
    readonly unit: UnitState,
    readonly side: "left" | "right",
  ) {
    super();
    const poses = art.battle(unit.classId, unit.faction);
    // Without battle art, the map sprite stands in (one pose), placed like a battle frame's figure.
    this.frames = poses ?? [art.unit(unit.classId, unit.faction)![0]!];
    this.body = new Sprite(this.frames[0]!);
    this.flash = new Sprite(this.frames[0]!);
    this.flash.blendMode = "add";
    this.flash.alpha = 0;
    if (!poses) {
      this.body.position.set(4, 4);
      this.flash.position.set(4, 4);
    }
    this.addChild(this.body, this.flash);
    this.scale.set(SCALE);
    this.home = HOME_X[side];
    this.position.set(this.home, GROUND_Y - FEET * SCALE);
  }

  pose(p: "ready" | "windup" | "strike"): void {
    const t = this.frames[{ ready: 0, windup: 1, strike: 2 }[p]] ?? this.frames[0]!;
    this.body.texture = t;
    this.flash.texture = t;
  }

  /** 0–1: how white the fighter is (hit flashes). */
  set white(v: number) {
    this.flash.alpha = v;
  }

  /** The point a projectile leaves from / aims at (screen pixels). */
  get hand(): { x: number; y: number } {
    return { x: this.x + (this.side === "left" ? 18 : 6) * SCALE, y: this.y + 11 * SCALE };
  }
  get centre(): { x: number; y: number } {
    return { x: this.x + 12 * SCALE, y: this.y + 10 * SCALE };
  }

  /** +1 when facing right (the left fighter), −1 otherwise. */
  get facing(): 1 | -1 {
    return this.side === "left" ? 1 : -1;
  }
}

/** Name, weapon, numbers and HP bar for one side. */
class SidePanel extends Container {
  private readonly hpText: Text;
  private readonly bar = new Graphics();
  private hp: number;

  constructor(
    unit: UnitState,
    stats: CombatantStats,
    side: "left" | "right",
    private readonly maxHp: number,
    hp: number,
  ) {
    super();
    const w = SCREEN_W / 2;
    this.x = side === "left" ? 0 : w;
    this.y = PANEL_Y;
    const frame = new Graphics()
      .rect(0, 0, w, SCREEN_H - PANEL_Y)
      .fill(PALETTE.panelBorder)
      .rect(1, 1, w - 2, SCREEN_H - PANEL_Y - 2)
      .fill(SIDE_FILL[unit.faction]);
    const name = label(unit.name, { bold: true });
    name.position.set(5, 2);
    const weapon = label(stats.weapon?.name ?? "—", { size: 7, color: PALETTE.textDim });
    weapon.anchor.set(1, 0);
    weapon.position.set(w - 5, 3);
    const n = (v: number) => (stats.canStrike ? String(v) : "--");
    const numbers = label(`HIT ${n(stats.hit)}  DMG ${n(stats.damage)}  CRT ${n(stats.crit)}`, { size: 7 });
    numbers.position.set(5, 14);
    this.hpText = label("", { bold: true });
    this.hpText.position.set(5, 26);
    this.hp = hp;
    this.addChild(frame, name, weapon, numbers, this.hpText, this.bar);
    this.draw();
  }

  /** Shown HP (animated by the caller). */
  set value(hp: number) {
    this.hp = hp;
    this.draw();
  }
  get value(): number {
    return this.hp;
  }

  private draw(): void {
    const shown = Math.max(0, Math.round(this.hp));
    this.hpText.text = `HP ${String(shown).padStart(2)}`;
    const x = 44;
    const width = SCREEN_W / 2 - x - 6;
    this.bar
      .clear()
      .rect(x, 29, width, 5)
      .fill(PALETTE.hpBack)
      .rect(x, 29, Math.round((width * shown) / Math.max(1, this.maxHp)), 5)
      .fill(PALETTE.hpFill);
  }
}

/** Sky and ground behind the fighters, from the terrain each one stands on. */
function backdrop(leftTerrain: string, rightTerrain: string): Container {
  const c = new Container();
  const indoor = INDOOR.has(leftTerrain) && INDOOR.has(rightTerrain);
  const sky = new Graphics();
  const bands = indoor ? [0x1a1626, 0x221c30, 0x2a2238, 0x332a42] : [0x3a64b8, 0x5684d0, 0x78a4e0, 0x9cc4ee];
  const bandH = Math.ceil(GROUND_Y / bands.length);
  bands.forEach((color, i) => sky.rect(0, i * bandH, SCREEN_W, bandH).fill(color));
  if (indoor) {
    // Stone pillars in the gloom.
    for (let x = 20; x < SCREEN_W; x += 60) sky.rect(x, 10, 10, GROUND_Y - 10).fill({ color: 0x3c3450, alpha: 0.7 });
  } else {
    // Distant hills.
    for (let x = -20; x < SCREEN_W; x += 50) sky.ellipse(x + 25, GROUND_Y - 2, 40, 14 + ((x / 50) % 2) * 6).fill({ color: 0x5c8a6a, alpha: 0.8 });
  }
  c.addChild(sky);
  ([[leftTerrain, 0], [rightTerrain, SCREEN_W / 2]] as const).forEach(([terrain, x]) => {
    const tile = art.tile(terrain);
    const h = PANEL_Y - GROUND_Y;
    if (tile) {
      const ground = new TilingSprite({ texture: tile, width: SCREEN_W / 2, height: h });
      ground.position.set(x, GROUND_Y);
      c.addChild(ground);
    } else {
      const [base] = TERRAIN_COLORS[terrain] ?? [0x8cc46c];
      c.addChild(new Graphics().rect(x, GROUND_Y, SCREEN_W / 2, h).fill(base));
    }
  });
  // A dark edge where the ground meets the sky.
  c.addChild(new Graphics().rect(0, GROUND_Y, SCREEN_W, 1).fill({ color: 0x000000, alpha: 0.35 }));
  return c;
}

/**
 * The battle screen for one combat event. `open` adds it to `layer` at `index` (under the EXP
 * and level-up windows, which can then show on top of it) and plays the fight; A or Start
 * skips to the end of it. `close` fades it out and removes it. `before` is the state before
 * the fight.
 */
export function battleScreenAnimations(
  data: GameData,
  before: GameState,
  layer: Container,
  index: number,
  ev: CombatEvent,
): { open: Anim; close: Anim[] } | null {
  const attacker = getUnit(before, ev.attackerId);
  const defender = getUnit(before, ev.defenderId);
  if (!attacker || !defender) return null;
  // Your side (and allies) on the left; an enemy attacking you stands on the right.
  const attackerLeft = attacker.faction !== "enemy";
  const side = (left: boolean) => (left ? "left" : "right");
  const terrainId = (p: { x: number; y: number }) => terrainAt(data, before.map, p).id;

  const view = new Container({ label: BATTLE_SCREEN });
  const a = new Fighter(attacker, side(attackerLeft));
  const d = new Fighter(defender, side(!attackerLeft));
  const leftTerrain = terrainId(attackerLeft ? ev.attackerPos : ev.defenderPos);
  const rightTerrain = terrainId(attackerLeft ? ev.defenderPos : ev.attackerPos);
  const aPanel = new SidePanel(attacker, ev.forecast.attacker, side(attackerLeft), attacker.stats.hp, ev.attackerHp);
  const dPanel = new SidePanel(defender, ev.forecast.defender, side(!attackerLeft), defender.stats.hp, ev.defenderHp);
  const fx = new Container();
  const whiteout = new Graphics().rect(0, 0, SCREEN_W, SCREEN_H).fill(0xffffff);
  whiteout.alpha = 0;
  view.addChild(backdrop(leftTerrain, rightTerrain), a, d, fx, aPanel, dPanel, whiteout);
  view.alpha = 0;

  const anims: Anim[] = [
    new Call(() => layer.addChildAt(view, Math.min(index, layer.children.length))),
    new Tween(180, (t) => (view.alpha = t)),
    new Delay(180),
  ];
  for (const strike of ev.strikes) {
    const byAttacker = strike.strikerId === attacker.id;
    const [striker, target] = byAttacker ? [a, d] : [d, a];
    const panel = byAttacker ? dPanel : aPanel;
    const weapon = (byAttacker ? ev.forecast.attacker : ev.forecast.defender).weapon;
    const ranged = manhattan(ev.attackerPos, ev.defenderPos) > 1;
    anims.push(...strikeAnims(striker, target, panel, strike, weapon?.kind ?? "sword", ranged, fx, whiteout, view));
  }
  anims.push(new Delay(300));
  return {
    open: new Sequence(anims, true),
    close: [new Tween(180, (t) => (view.alpha = 1 - t)), new Call(() => view.destroy({ children: true }))],
  };
}

/** Plays animations one after another; a skippable one jumps to its end on A or Start (silently). */
export class Sequence implements Anim {
  private skipping = false;
  constructor(
    private readonly anims: Anim[],
    private readonly skippable = false,
  ) {}

  handle(button: Button): void {
    if (this.skippable && (button === "a" || button === "start")) this.skipping = true;
  }

  update(dtMs: number): boolean {
    if (this.skipping) {
      audio.silently(() => {
        for (const anim of this.anims) for (let guard = 0; guard < 1000 && !anim.update(10_000); guard++);
      });
      this.anims.length = 0;
      return true;
    }
    let dt = dtMs;
    while (this.anims.length > 0) {
      if (!this.anims[0]!.update(dt)) return false;
      this.anims.shift();
      dt = 0;
    }
    return true;
  }
}

/** Wind-up, the blow (a dash, a projectile or a spell), its effect, and the way back. */
function strikeAnims(
  striker: Fighter,
  target: Fighter,
  panel: SidePanel,
  strike: Strike,
  kind: WeaponType,
  ranged: boolean,
  fx: Container,
  whiteout: Graphics,
  view: Container,
): Anim[] {
  // Swords, lances and axes dash in; at range (javelins, hand axes) they're thrown.
  const melee = MELEE.has(kind) && !ranged;
  const anims: Anim[] = [new Call(() => striker.pose("windup")), new Delay(strike.crit ? 320 : 170)];
  if (strike.crit) {
    // A gleam before a critical hit.
    anims.push(new Tween(160, (t) => (striker.white = Math.sin(t * Math.PI) * 0.9)));
  }
  if (melee) {
    anims.push(
      new Call(() => audio.play("swing")),
      new Tween(90, (t) => (striker.x = striker.home + striker.facing * DASH * t)),
      new Call(() => striker.pose("strike")),
    );
  } else {
    anims.push(new Call(() => striker.pose("strike")), ...projectile(striker, target, kind, fx));
  }
  anims.push(...impact(target, panel, strike, fx, whiteout, view), new Delay(140));
  if (strike.weaponBroke) anims.push(...popup(fx, "Broke!", PALETTE.disadvantage, striker.centre.x, striker.y + 8));
  anims.push(new Call(() => striker.pose("ready")));
  if (melee) anims.push(new Tween(130, (t) => (striker.x = striker.home + striker.facing * DASH * (1 - t))));
  if (strike.targetHpAfter <= 0) {
    anims.push(
      new Call(() => audio.play("death")),
      new Tween(650, (t) => {
        target.white = t < 0.6 ? (Math.floor(t * 12) % 2 === 0 ? 0.9 : 0) : 0;
        target.alpha = t < 0.5 ? 1 : 1 - (t - 0.5) * 2;
      }),
    );
  }
  anims.push(new Delay(110));
  return anims;
}

/** An arrow (bows), a spinning weapon (thrown) or a glowing orb (magic) flying across. */
function projectile(from: Fighter, to: Fighter, kind: WeaponType, fx: Container): Anim[] {
  const start = from.hand;
  const end = to.centre;
  const color = SPELL_COLORS[kind];
  const g = new Graphics();
  if (color !== undefined) g.circle(0, 0, 4).fill({ color, alpha: 0.5 }).circle(0, 0, 2.5).fill(color).circle(0, 0, 1).fill(0xffffff);
  else if (kind === "bow") g.rect(-6, -0.5, 10, 1).fill(0xe8d6a0).poly([4, -2, 7, 0, 4, 2]).fill(0xd8dce8);
  else g.rect(-3, -3, 6, 6).fill(0xd8dce8).rect(-1, -1, 2, 2).fill(0x62381a);
  g.scale.x = from.facing;
  const ms = color !== undefined ? 320 : 220;
  return [
    new Call(() => {
      fx.addChild(g);
      audio.play(color !== undefined ? "spell" : kind === "bow" ? "arrow" : "swing");
    }),
    new Tween(ms, (t) => {
      g.position.set(start.x + (end.x - start.x) * t, start.y + (end.y - start.y) * t - Math.sin(t * Math.PI) * (kind === "bow" ? 6 : 10));
      if (color === undefined && kind !== "bow") g.rotation = t * 12;
    }),
    new Call(() => g.destroy()),
  ];
}

/** What happens to the target: a hit (flash, shake, number, HP), a critical, or a dodge. */
function impact(target: Fighter, panel: SidePanel, strike: Strike, fx: Container, whiteout: Graphics, view: Container): Anim[] {
  const { x, y } = target.centre;
  if (!strike.hit) {
    return [
      new Call(() => audio.play("miss")),
      ...popup(fx, "MISS", PALETTE.textDim, x, target.y + 4, [
        new Tween(260, (t) => (target.x = target.home - target.facing * 14 * Math.sin(t * Math.PI))),
      ]),
    ];
  }
  const from = panel.value;
  const effects: Anim[] = [
    spark(fx, x, y, strike.crit),
    new Tween(200, (t) => {
      target.white = 1 - t;
      target.x = target.home + (t < 0.8 ? (Math.floor(t * 14) % 2 === 0 ? 2 : -2) * (strike.crit ? 2 : 1) : 0);
    }),
    new Tween(320, (t) => (panel.value = from + (strike.targetHpAfter - from) * t)),
  ];
  const text = strike.crit ? `CRITICAL ${strike.damage}` : String(strike.damage);
  return [
    new Call(() => {
      audio.play(strike.crit ? "crit" : "hit");
      if (strike.crit) whiteout.alpha = 0.8;
    }),
    ...(strike.crit ? [new Tween(120, (t) => (whiteout.alpha = 0.8 * (1 - t)))] : []),
    ...(strike.crit ? [new Tween(180, (t) => (view.x = (Math.floor(t * 10) % 2 === 0 ? 3 : -3) * (1 - t)))] : []),
    ...popup(fx, text, strike.crit ? PALETTE.crit : PALETTE.text, x, target.y + 4, effects),
  ];
}

/** A short starburst where a blow lands. */
function spark(fx: Container, x: number, y: number, big: boolean): Anim {
  const r = big ? 14 : 9;
  const g = new Graphics();
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    g.moveTo(Math.cos(angle) * 3, Math.sin(angle) * 3).lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
  }
  g.stroke({ color: 0xffffff, width: 2 }).circle(0, 0, 3).fill(0xfff4b0);
  g.position.set(x, y);
  fx.addChild(g);
  g.visible = false;
  return new Tween(200, (t) => {
    g.visible = true;
    g.scale.set(0.6 + t * 0.6);
    g.alpha = 1 - t;
    if (t >= 1) g.destroy();
  });
}

/**
 * A number or word that pops up above the target and fades, running `alongside` at the same
 * time (all of them finish before the next step).
 */
function popup(fx: Container, text: string, color: number, x: number, y: number, alongside: Anim[] = []): Anim[] {
  const t = label(text, { size: 12, bold: true, color });
  t.style.stroke = { color: 0x000000, width: 3 };
  t.anchor.set(0.5, 1);
  return [
    new Call(() => {
      t.position.set(x, y);
      fx.addChild(t);
    }),
    new Parallel([
      new Tween(450, (k) => {
        t.y = y - 12 * Math.min(1, k * 2);
        t.alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      }),
      ...alongside,
    ]),
    new Call(() => t.destroy()),
  ];
}

/** Runs several animations at once; done when all are. */
class Parallel implements Anim {
  constructor(private readonly anims: Anim[]) {}
  update(dtMs: number): boolean {
    let all = true;
    for (let i = this.anims.length - 1; i >= 0; i--) {
      if (this.anims[i]!.update(dtMs)) this.anims.splice(i, 1);
      else all = false;
    }
    return all;
  }
}

/**
 * A promotion: the unit in its old class on its terrain, a glow building to a flash, and the
 * new class standing in the light, with a banner. `open` (skippable) ends with the banner up;
 * the caller shows the stat gains on top, then plays `close`.
 */
export function promotionAnimations(
  data: GameData,
  state: GameState,
  layer: Container,
  index: number,
  unit: UnitState,
  classFrom: string,
  classTo: string,
): { open: Anim; close: Anim[] } | null {
  const before = { ...unit, classId: classFrom };
  if (!hasBattleArt([before, unit])) return null;
  const view = new Container({ label: BATTLE_SCREEN });
  const terrain = terrainAt(data, state.map, unit.pos).id;
  const oldFigure = new Fighter(before, "left");
  const newFigure = new Fighter(unit, "left");
  const centre = (SCREEN_W - BATTLE_FRAME.w * SCALE) / 2;
  for (const f of [oldFigure, newFigure]) f.x = centre;
  newFigure.visible = false;
  const glow = new Graphics().circle(0, 0, 40).fill({ color: 0xfff4b0, alpha: 0.35 }).circle(0, 0, 24).fill({ color: 0xffffff, alpha: 0.5 });
  glow.position.set(SCREEN_W / 2, GROUND_Y - 30);
  glow.alpha = 0;
  const whiteout = new Graphics().rect(0, 0, SCREEN_W, SCREEN_H).fill(0xffffff);
  whiteout.alpha = 0;
  const banner = new Graphics().rect(0, 0, SCREEN_W, 22).fill({ color: 0x000000, alpha: 0.55 });
  banner.y = 10;
  const title = label(`${unit.name}: ${getClass(data, classFrom).name}  →  ${getClass(data, classTo).name}`, { bold: true, color: PALETTE.crit });
  title.anchor.set(0.5);
  title.position.set(SCREEN_W / 2, 21);
  banner.visible = title.visible = false;
  // No fighters' panels here: the ground runs to the bottom of the screen, darkening.
  const below = new Graphics()
    .rect(0, PANEL_Y, SCREEN_W, SCREEN_H - PANEL_Y)
    .fill(0x1a1626)
    .rect(0, PANEL_Y, SCREEN_W, 3)
    .fill({ color: 0x000000, alpha: 0.4 });
  view.addChild(backdrop(terrain, terrain), below, glow, oldFigure, newFigure, whiteout, banner, title);
  view.alpha = 0;

  const anims: Anim[] = [
    new Call(() => layer.addChildAt(view, Math.min(index, layer.children.length))),
    new Tween(200, (t) => (view.alpha = t)),
    new Delay(350),
    new Call(() => audio.play("spell")),
    // The light gathers…
    new Tween(900, (t) => {
      glow.alpha = t;
      glow.scale.set(0.5 + t);
      oldFigure.white = t;
      whiteout.alpha = t * t * 0.9;
    }),
    // …flashes, and the new class stands in it.
    new Call(() => {
      oldFigure.visible = false;
      newFigure.visible = true;
      newFigure.white = 1;
      audio.play("levelup");
    }),
    new Tween(600, (t) => {
      whiteout.alpha = 0.9 * (1 - t);
      newFigure.white = 1 - t;
      glow.alpha = 1 - t * 0.6;
    }),
    new Call(() => (banner.visible = title.visible = true)),
    new Delay(500),
  ];
  return {
    open: new Sequence(anims, true),
    close: [new Tween(200, (t) => (view.alpha = 1 - t)), new Call(() => view.destroy({ children: true }))],
  };
}
