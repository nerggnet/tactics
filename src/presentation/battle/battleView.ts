// The battle screen: a close-up of a fight, as in the GBA games. The two fighters stand on
// their terrain (yours on the left facing right, the enemy on the right facing left) and play
// the animation of the weapon in hand (battle/fighterArt.ts): swords dash in and slash, lances
// thrust, axes chop, bows draw and loose, throwers hurl, and magic is cast. Each weapon has
// its own effects (slash arcs, thrust streaks, dust, fire, light, darkness), a critical blow
// its own animation, and the target dodges or reels; HP bars drain below.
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
import { art } from "../art";
import { fighterArt, type FighterStep } from "./fighterArt";
import { audio } from "../audio";
import { t } from "../strings";
import { PALETTE, SCREEN_H, SCREEN_W, TERRAIN_COLORS } from "../theme";
import { label } from "../ui";

type CombatEvent = Extract<GameEvent, { type: "combat" }>;

/** The ground line behind the fighters, and the top of the info panels. */
const GROUND_Y = 102;
const PANEL_Y = 118;
/** Where the fighters stand: their feet, on the ground strip. */
const FEET_Y = GROUND_Y + 9;
const HOME_X = { left: 70, right: SCREEN_W - 70 } as const;
/** How close a melee attacker comes to its target (feet to feet). */
const REACH = 46;

const MELEE: ReadonlySet<WeaponType> = new Set(["sword", "lance", "axe"]);
const MAGIC: ReadonlySet<WeaponType> = new Set(["anima", "light", "dark"]);
const INDOOR = new Set(["floor", "pillar", "throne", "door", "gate", "chest", "chest_empty", "wall"]);
const SIDE_FILL: Readonly<Record<Faction, number>> = { player: 0x1c2c6c, ally: 0x1c5a2c, enemy: 0x6a1c26 };

/** The battle screen's container label (the e2e hook looks for it). */
export const BATTLE_SCREEN = "battle-screen";

/** Whether a battle screen can be shown for these units (it needs their artwork). */
export function hasBattleArt(units: readonly UnitState[]): boolean {
  return units.every((u) => fighterArt(u.classId, u.faction) ?? art.unit(u.classId, u.faction));
}

/** Stand-in animations for a fighter without battle art (its map sprite, scaled up). */
const PLAIN: Readonly<Record<string, readonly FighterStep[]>> = {
  idle: [[0, 400]],
  dodge: [[0, 300]],
  hit: [[0, 300]],
  attack: [[0, 150], [0, 90, "dash"], [0, 90, "hit"], [0, 120], [0, 60, "back"]],
  ranged: [[0, 150], [0, 80, "launch"], [0, 200]],
};

/** One fighter: its frames, a white flash on top, where it stands, and an idle loop. */
class Fighter extends Container {
  private readonly body: Sprite;
  private readonly flash: Sprite;
  private readonly frames: readonly Texture[];
  private readonly anims: Readonly<Record<string, readonly FighterStep[]>>;
  readonly home: number;
  /** Mounted fighters are longer: they stop further from their target. */
  readonly reach: number;
  /** Set while an action plays (the idle loop waits). */
  acting = false;
  private idleAt = 0;

  constructor(
    readonly unit: UnitState,
    readonly side: "left" | "right",
    x: number = HOME_X[side],
  ) {
    super();
    const fa = fighterArt(unit.classId, unit.faction);
    // Without battle art, the map sprite stands in (one pose, three times its size).
    this.frames = fa?.frames ?? [art.unit(unit.classId, unit.faction)![0]!];
    this.anims = fa?.anims ?? PLAIN;
    this.reach = REACH + (fa?.mounted ? 18 : 0);
    this.body = new Sprite(this.frames[0]!);
    this.flash = new Sprite(this.frames[0]!);
    this.flash.blendMode = "add";
    this.flash.alpha = 0;
    for (const sprite of [this.body, this.flash]) {
      if (fa) sprite.anchor.set(fa.feet.x / fa.size.w, fa.feet.y / fa.size.h);
      else {
        sprite.anchor.set(0.5, 0.95);
        sprite.scale.set(3);
      }
      // Fighters on the right face left.
      sprite.scale.x *= side === "left" ? 1 : -1;
    }
    // A soft shadow under the feet (a mount's is longer).
    const shadow = new Graphics().ellipse(fa?.mounted ? this.facing * 2 : 0, 0, fa?.mounted ? 24 : 13, 2.5).fill({ color: 0x000000, alpha: 0.25 });
    this.addChild(shadow, this.body, this.flash);
    this.home = x;
    this.position.set(x, FEET_Y);
    this.show(this.steps("idle")[0]![0]);
  }

  /** An animation's steps, or the nearest stand-in. */
  steps(name: string): readonly FighterStep[] {
    const base = name.split("_")[0]!;
    return this.anims[name] ?? this.anims[base] ?? PLAIN[base === "throw" || base === "crit" ? "attack" : base] ?? PLAIN.idle!;
  }

  has(name: string): boolean {
    return name in this.anims;
  }

  show(frame: number): void {
    const t = this.frames[frame] ?? this.frames[0]!;
    this.body.texture = t;
    this.flash.texture = t;
  }

  /** Advances the idle loop while nothing else plays. */
  tick(dtMs: number): void {
    if (this.acting) return;
    const idle = this.steps("idle");
    const total = idle.reduce((n, s) => n + s[1], 0);
    this.idleAt = (this.idleAt + dtMs) % total;
    let t = this.idleAt;
    for (const [frame, ms] of idle) {
      if (t < ms) return this.show(frame);
      t -= ms;
    }
  }

  /** 0–1: how white the fighter is (hit flashes). */
  set white(v: number) {
    this.flash.alpha = v;
  }

  /** Where a shot or spell leaves from (screen pixels). */
  get hand(): { x: number; y: number } {
    return { x: this.x + this.facing * 20, y: this.y - 34 };
  }
  get centre(): { x: number; y: number } {
    return { x: this.x + this.facing * 2, y: this.y - 28 };
  }
  /** About the top of the head, for numbers that pop up. */
  get top(): number {
    return this.y - 58;
  }

  /** +1 when facing right (the left fighter), −1 otherwise. */
  get facing(): 1 | -1 {
    return this.side === "left" ? 1 : -1;
  }
}

/**
 * Plays `steps` on a fighter. Steps marked "dash" carry it to `dashTo` (spread over their
 * time); a "back" step returns it home. Returns the animations up to (and showing) the step
 * where the blow lands or the shot leaves, and those after it.
 */
function playSteps(f: Fighter, steps: readonly FighterStep[], dashTo: number | null): { before: Anim[]; after: Anim[] } {
  const event = steps.findIndex((s) => s[2] === "hit" || s[2] === "launch");
  const dashMs = steps.reduce((n, s) => n + (s[2] === "dash" ? s[1] : 0), 0);
  let ran = 0;
  const step = ([frame, ms, ev]: FighterStep, held: boolean): Anim[] => {
    const out: Anim[] = [new Call(() => f.show(frame))];
    if (ev === "dash" && dashTo !== null) {
      const from = ran;
      ran += ms;
      out.push(new Tween(ms, (t) => (f.x = f.home + (dashTo - f.home) * Math.min(1, (from + t * ms) / dashMs))));
    } else if (ev === "back" && dashTo !== null) {
      out.push(new Tween(Math.max(ms, 130), (t) => (f.x = dashTo + (f.home - dashTo) * t)));
    } else if (!held) out.push(new Delay(ms));
    return out;
  };
  const cut = event < 0 ? steps.length : event + 1;
  return {
    before: steps.slice(0, cut).flatMap((s, i) => step(s, i === event)),
    after: steps.slice(cut).flatMap((s) => step(s, false)),
  };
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
    const numbers = label(t("battle.screenNumbers", { hit: n(stats.hit), dmg: n(stats.damage), crt: n(stats.crit) }), { size: 7 });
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
    this.hpText.text = `${t("stat.hp")} ${String(shown).padStart(2)}`;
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

/** The kind of place a fight is in, from the terrain the two stand on (the more striking one wins). */
type Scenery = "indoor" | "forest" | "mountain" | "desert" | "sea" | "plains";
const SCENERY: Readonly<Record<string, Scenery>> = {
  forest: "forest",
  mountain: "mountain",
  peak: "mountain",
  fort: "mountain",
  sand: "desert",
  oasis: "desert",
  sea: "sea",
  shallows: "sea",
  water: "sea",
  lake: "sea",
  bridge: "sea",
  old_bridge: "sea",
  fire: "forest",
};
function sceneryOf(left: string, right: string): Scenery {
  if (INDOOR.has(left) && INDOOR.has(right)) return "indoor";
  const order: Scenery[] = ["sea", "desert", "mountain", "forest"];
  return order.find((k) => SCENERY[left] === k || SCENERY[right] === k) ?? "plains";
}

/** Sky, distant scenery and the ground the fighters stand on, drawn at the screen's own pixels. */
function backdrop(leftTerrain: string, rightTerrain: string): Container {
  const c = new Container();
  const scene = sceneryOf(leftTerrain, rightTerrain);
  const g = new Graphics();
  const bands =
    scene === "indoor"
      ? [0x1a1626, 0x221c30, 0x2a2238, 0x332a42]
      : scene === "desert"
        ? [0x5a8ad0, 0x7aa4dc, 0xa8c4e4, 0xe8d4a8]
        : [0x3a64b8, 0x5684d0, 0x78a4e0, 0x9cc4ee];
  const bandH = Math.ceil(GROUND_Y / bands.length);
  bands.forEach((color, i) => g.rect(0, i * bandH, SCREEN_W, bandH).fill(color));
  if (scene === "indoor") {
    // Stone walls: courses of brick, pillars and banners.
    for (let y = 4; y < GROUND_Y; y += 8) for (let x = (y / 8) % 2 ? 0 : 10; x < SCREEN_W; x += 20) g.rect(x, y, 19, 1).fill({ color: 0x0e0c18, alpha: 0.5 });
    for (let x = 14; x < SCREEN_W; x += 56) {
      g.rect(x, 6, 12, GROUND_Y - 6).fill(0x3c3450).rect(x, 6, 3, GROUND_Y - 6).fill(0x4c4462).rect(x + 10, 6, 2, GROUND_Y - 6).fill(0x2a2438);
      g.rect(x + 26, 14, 10, 26).fill(0x8a2c2c).poly([x + 26, 40, x + 31, 46, x + 36, 40]).fill(0x8a2c2c).rect(x + 26, 14, 10, 2).fill(0xf0c43c);
    }
  } else {
    // Clouds.
    for (const [x, y, w] of [[30, 14, 22], [120, 8, 30], [196, 18, 18]] as const) {
      g.ellipse(x, y, w / 2, 4).fill({ color: 0xffffff, alpha: 0.75 }).ellipse(x + w / 4, y - 3, w / 3, 4).fill({ color: 0xffffff, alpha: 0.75 });
    }
    const horizon = GROUND_Y;
    if (scene === "mountain") {
      for (const [x, h, w] of [[20, 52, 40], [70, 64, 46], [130, 48, 38], [180, 60, 44], [232, 44, 34]] as const) {
        g.poly([x - w, horizon, x, horizon - h, x + w, horizon]).fill(0x6a6a88);
        g.poly([x - 8, horizon - h + 10, x, horizon - h, x + 8, horizon - h + 10]).fill(0xeef0f6);
      }
      for (let x = -20; x < SCREEN_W; x += 50) g.ellipse(x + 25, horizon - 2, 40, 12).fill({ color: 0x5c8a6a, alpha: 0.9 });
    } else if (scene === "forest") {
      for (let x = -6; x < SCREEN_W + 10; x += 12) {
        const h = 26 + ((x * 7) % 13);
        g.rect(x + 4, horizon - 10, 3, 10).fill(0x3a2a1c);
        g.poly([x - 4, horizon - 8, x + 5, horizon - h, x + 15, horizon - 8]).fill(x % 24 === 0 ? 0x2a6a34 : 0x2e7a3c);
      }
    } else if (scene === "desert") {
      for (const [x, w, h] of [[30, 70, 16], [140, 90, 22], [230, 60, 14]] as const) g.ellipse(x, horizon, w, h).fill(0xd8b878);
      for (const [x, w, h] of [[90, 60, 10], [200, 50, 8]] as const) g.ellipse(x, horizon, w, h).fill(0xe8c888);
    } else if (scene === "sea") {
      g.rect(0, horizon - 22, SCREEN_W, 22).fill(0x2a5aa8);
      for (let y = horizon - 20; y < horizon; y += 5) for (let x = (y % 10) * 2; x < SCREEN_W; x += 22) g.rect(x, y, 8, 1).fill({ color: 0x9cc4ee, alpha: 0.8 });
    } else {
      // Distant hills.
      for (let x = -20; x < SCREEN_W; x += 50) g.ellipse(x + 25, horizon - 2, 40, 14 + ((x / 50) % 2) * 6).fill({ color: 0x5c8a6a, alpha: 0.8 });
    }
  }
  c.addChild(g);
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
  c.addChild(
    new Graphics()
      .rect(0, GROUND_Y, SCREEN_W, 1)
      .fill({ color: 0x000000, alpha: 0.35 }),
  );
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
    open: new Clock(new Sequence(anims, true), [a, d]),
    close: [new Tween(180, (t) => (view.alpha = 1 - t)), new Call(() => view.destroy({ children: true }))],
  };
}

/** Runs a sequence while keeping the fighters' idle loops going. */
class Clock implements Anim {
  constructor(
    private readonly seq: Sequence,
    private readonly fighters: readonly Fighter[],
  ) {}
  handle(button: Button): void {
    this.seq.handle(button);
  }
  update(dtMs: number): boolean {
    for (const f of this.fighters) f.tick(dtMs);
    return this.seq.update(dtMs);
  }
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

/** The striker's animation for this blow (with its effect), the target's reaction, and the way back. */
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
  const thrown = (kind === "lance" || kind === "axe") && ranged;
  const name = thrown ? `throw_${kind}` : `${strike.crit ? "crit" : "attack"}_${kind}`;
  const steps = striker.has(name) ? striker.steps(name) : striker.steps(melee ? "attack" : "ranged");
  const { before, after } = playSteps(striker, steps, melee ? target.x - striker.facing * striker.reach : null);
  const anims: Anim[] = [new Call(() => (striker.acting = true)), ...before.slice(0, 2)];
  if (strike.crit) {
    // A gleam as a critical blow winds up.
    anims.push(new Tween(160, (t) => (striker.white = Math.sin(t * Math.PI) * 0.9)));
  }
  anims.push(...before.slice(2));
  if (melee) anims.push(new Call(() => audio.play("swing")), ...meleeFx(kind, striker, target, strike, fx));
  else if (MAGIC.has(kind)) anims.push(...spell(kind, striker, target, strike.crit, fx));
  else anims.push(...projectile(striker, target, kind, strike.crit, fx));
  anims.push(...impact(target, panel, strike, fx, whiteout, view));
  if (strike.weaponBroke) anims.push(...popup(fx, t("battle.broke"), PALETTE.disadvantage, striker.centre.x, striker.top + 8));
  anims.push(
    ...after,
    new Call(() => {
      striker.acting = false;
      striker.x = striker.home;
    }),
  );
  if (strike.targetHpAfter <= 0) {
    anims.push(
      new Call(() => {
        target.acting = true;
        audio.play("death");
      }),
      new Tween(650, (t) => {
        target.white = t < 0.6 ? (Math.floor(t * 12) % 2 === 0 ? 0.9 : 0) : 0;
        target.alpha = t < 0.5 ? 1 : 1 - (t - 0.5) * 2;
      }),
    );
  }
  anims.push(new Delay(110));
  return anims;
}

/** The trail of a melee blow: a slash arc (swords), a thrust's streaks (lances), a chop and its dust (axes). */
function meleeFx(kind: WeaponType, striker: Fighter, target: Fighter, strike: Strike, fx: Container): Anim[] {
  const { x, y } = target.centre;
  const dir = striker.facing;
  const g = new Graphics();
  const color = strike.crit ? PALETTE.crit : 0xffffff;
  if (kind === "sword") {
    for (const [r, w] of strike.crit ? [[22, 3], [16, 2]] : [[19, 2]]) g.arc(0, 0, r!, -1.9, 0.9).stroke({ color, width: w!, alpha: 0.9 });
    g.position.set(x - dir * 6, y);
  } else if (kind === "lance") {
    for (const dy of strike.crit ? [-6, -2, 2, 6] : [-3, 0, 3]) g.moveTo(-30, dy).lineTo(-4 - Math.abs(dy), dy).stroke({ color, width: 1, alpha: 0.85 });
    g.circle(0, 0, strike.crit ? 5 : 3).fill({ color, alpha: 0.8 });
    g.position.set(x - dir * 6, y);
  } else {
    g.arc(0, 0, strike.crit ? 22 : 17, -2.4, 0.2).stroke({ color, width: strike.crit ? 3 : 2, alpha: 0.9 });
    g.position.set(x - dir * 4, y - 6);
  }
  g.scale.x = dir;
  const trail: Anim[] = [
    new Call(() => fx.addChild(g)),
    new Tween(strike.crit ? 240 : 170, (t) => {
      g.alpha = 1 - t;
      if (kind === "lance") g.x = x - dir * (6 - t * 8);
    }),
    new Call(() => g.destroy()),
  ];
  if (kind !== "axe") return trail;
  // Axes shake the ground: dust thrown up at the target's feet.
  const dust = new Graphics();
  for (const [dx, r] of [[-10, 4], [-4, 5], [4, 5], [10, 4]] as const) dust.circle(dx, 0, r).fill({ color: 0xd8c8a0, alpha: 0.75 });
  dust.position.set(target.x, FEET_Y - 2);
  return [
    new Call(() => fx.addChild(dust)),
    new Parallel([
      new Sequence(trail),
      new Tween(strike.crit ? 380 : 280, (t) => {
        dust.scale.set(0.6 + t * (strike.crit ? 1.4 : 0.9), 0.6 + t * 0.5);
        dust.alpha = 1 - t;
      }),
    ]),
    new Call(() => dust.destroy()),
  ];
}

/** An arrow (bows) or a spinning weapon (thrown) flying across; a critical shot glows. */
function projectile(from: Fighter, to: Fighter, kind: WeaponType, crit: boolean, fx: Container): Anim[] {
  const start = from.hand;
  const end = to.centre;
  const g = new Graphics();
  if (kind === "bow") {
    if (crit) g.rect(-14, -1.5, 16, 3).fill({ color: PALETTE.crit, alpha: 0.5 });
    g.rect(-9, -0.5, 13, 1).fill(0xe8d6a0).poly([4, -2, 8, 0, 4, 2]).fill(0xd8dce8).poly([-9, -2, -6, -0.5, -9, 0]).fill(0xf2eee2).poly([-9, 1, -6, 0.5, -9, 3]).fill(0xf2eee2);
  } else if (kind === "lance") {
    g.rect(-12, -0.5, 18, 1).fill(0x9a6232).poly([6, -2, 11, 0, 6, 2]).fill(0xd8dce8);
  } else {
    g.rect(-1, -6, 2, 10).fill(0x9a6232).poly([1, -6, 6, -4, 6, 1, 1, -1]).fill(0xd8dce8);
  }
  g.scale.x = from.facing;
  const spin = kind === "axe";
  const ms = kind === "bow" ? 200 : 260;
  return [
    new Call(() => {
      fx.addChild(g);
      audio.play(kind === "bow" ? "arrow" : "swing");
    }),
    new Tween(ms, (t) => {
      g.position.set(start.x + (end.x - start.x) * t, start.y + (end.y - start.y) * t - Math.sin(t * Math.PI) * (kind === "bow" ? 4 : 12));
      if (spin) g.rotation = t * 14 * from.facing;
    }),
    new Call(() => g.destroy()),
  ];
}

/** Magic: a fireball and its burst (anima), a column of light (light), darkness welling up around the target (dark). */
function spell(kind: WeaponType, from: Fighter, to: Fighter, crit: boolean, fx: Container): Anim[] {
  const { x, y } = to.centre;
  const size = crit ? 1.4 : 1;
  const sound = new Call(() => audio.play("spell"));
  if (kind === "anima") {
    const start = from.hand;
    const ball = new Graphics().circle(0, 0, 5).fill({ color: 0xff7a30, alpha: 0.6 }).circle(0, 0, 3.5).fill(0xffb040).circle(0, 0, 1.5).fill(0xfff4b0);
    const burst = new Graphics();
    for (const [r, c, a] of [[16, 0xc83a20, 0.55], [11, 0xff7a30, 0.75], [6, 0xffd060, 0.9]] as const) burst.circle(0, 0, r * size).fill({ color: c, alpha: a });
    burst.position.set(x, y);
    return [
      sound,
      new Call(() => fx.addChild(ball)),
      new Tween(300, (t) => {
        ball.position.set(start.x + (x - start.x) * t, start.y + (y - start.y) * t - Math.sin(t * Math.PI) * 6);
        ball.scale.set(1 + t * 0.4);
      }),
      new Call(() => {
        ball.destroy();
        fx.addChild(burst);
      }),
      new Tween(260, (t) => {
        burst.scale.set(0.4 + t * 0.8);
        burst.alpha = 1 - t * t;
      }),
      new Call(() => burst.destroy()),
    ];
  }
  if (kind === "light") {
    const column = new Graphics().rect(-7 * size, -FEET_Y, 14 * size, FEET_Y).fill({ color: 0xfff6c8, alpha: 0.55 }).rect(-3 * size, -FEET_Y, 6 * size, FEET_Y).fill({ color: 0xffffff, alpha: 0.85 });
    column.position.set(to.x, FEET_Y);
    const sparks = new Graphics();
    for (let i = 0; i < 8; i++) sparks.rect(Math.cos(i * 0.8) * 14 * size, Math.sin(i * 1.3) * 18, 2, 2).fill(0xfff4b0);
    sparks.position.set(x, y);
    return [
      sound,
      new Call(() => fx.addChild(column, sparks)),
      new Tween(420, (t) => {
        column.scale.y = Math.min(1, t * 3);
        column.alpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
        sparks.alpha = 1 - t;
        sparks.y = y - t * 12;
      }),
      new Call(() => {
        column.destroy();
        sparks.destroy();
      }),
    ];
  }
  // Dark: a ring of shadow rising from the ground and closing in on the target.
  const ring = new Graphics();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    ring.circle(Math.cos(a) * 18 * size, Math.sin(a) * 8, 3.5).fill({ color: i % 2 ? 0x6a3aa0 : 0x2a1a40, alpha: 0.85 });
  }
  const core = new Graphics().circle(0, 0, 7 * size).fill({ color: 0x1a0a2a, alpha: 0.8 }).circle(0, 0, 3 * size).fill(0xa050e0);
  return [
    sound,
    new Call(() => {
      ring.position.set(to.x, FEET_Y - 4);
      core.position.set(x, y);
      core.alpha = 0;
      fx.addChild(ring, core);
    }),
    new Tween(440, (t) => {
      ring.rotation = t * 4;
      ring.y = FEET_Y - 4 - t * 24;
      ring.scale.set(1 - t * 0.6);
      core.alpha = t;
      core.scale.set(0.5 + t);
    }),
    new Call(() => ring.destroy()),
    new Tween(160, (t) => {
      core.alpha = 1 - t;
      core.scale.set(1.5 + t);
    }),
    new Call(() => core.destroy()),
  ];
}

/** What happens to the target: a hit (flash, shake, number, HP), a critical, or a dodge. */
function impact(target: Fighter, panel: SidePanel, strike: Strike, fx: Container, whiteout: Graphics, view: Container): Anim[] {
  const { x, y } = target.centre;
  const react = (name: string): Anim => {
    const steps = target.steps(name);
    return new Sequence([
      new Call(() => (target.acting = true)),
      ...steps.flatMap(([frame, ms]) => [new Call(() => target.show(frame)), new Delay(ms)]),
      new Call(() => (target.acting = false)),
    ]);
  };
  if (!strike.hit) {
    return [
      new Call(() => audio.play("miss")),
      ...popup(fx, t("battle.miss"), PALETTE.textDim, x, target.top, [
        react("dodge"),
        new Tween(320, (t) => (target.x = target.home - target.facing * 12 * Math.sin(t * Math.PI))),
      ]),
    ];
  }
  const from = panel.value;
  const effects: Anim[] = [
    spark(fx, x, y, strike.crit),
    react("hit"),
    new Tween(200, (t) => {
      target.white = 1 - t;
      target.x = target.home + (t < 0.8 ? (Math.floor(t * 14) % 2 === 0 ? 2 : -2) * (strike.crit ? 2 : 1) : 0);
    }),
    new Tween(320, (t) => (panel.value = from + (strike.targetHpAfter - from) * t)),
  ];
  const text = strike.crit ? t("battle.critical", { n: strike.damage }) : String(strike.damage);
  return [
    new Call(() => {
      audio.play(strike.crit ? "crit" : "hit");
      if (strike.crit) whiteout.alpha = 0.8;
    }),
    ...(strike.crit ? [new Tween(120, (t) => (whiteout.alpha = 0.8 * (1 - t)))] : []),
    ...(strike.crit ? [new Tween(180, (t) => (view.x = (Math.floor(t * 10) % 2 === 0 ? 3 : -3) * (1 - t)))] : []),
    ...popup(fx, text, strike.crit ? PALETTE.crit : PALETTE.text, x, target.top, effects),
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
  const oldFigure = new Fighter(before, "left", SCREEN_W / 2 - 8);
  const newFigure = new Fighter(unit, "left", SCREEN_W / 2 - 8);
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
