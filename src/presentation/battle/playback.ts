// Turns engine events into animations: moves, combat, deaths, healing, EXP and level-ups,
// dialogue, items, status effects and so on. The scene plays them back in order.

import type { Container } from "pixi.js";
import type { GameEvent } from "../../engine/actions";
import { getClass, getUnit, posKey } from "../../engine/grid";
import { getItem, isConsumable } from "../../engine/items";
import type { GameData, GameState, Pos } from "../../engine/types";
import { Call, Delay, FadeOut, MoveAlong, Popup, StrikeAnim, Tween, type Anim } from "../animations";
import { audio, type Sfx } from "../audio";
import { DialogueAnim } from "../dialogueScene";
import type { CombatPanel } from "../hud";
import type { ExpPanel, LevelUpWindow, Toast } from "../progressUi";
import type { UnitSprite } from "../sprites";
import { t, type StringKey } from "../strings";
import { PALETTE } from "../theme";
import { battleScreenAnimations, hasBattleArt, promotionAnimations } from "./battleView";
import { tideWaves } from "./mapEffects";
import type { BattleScenes } from "../settings";

/** What the animations draw on and update. */
export type PlaybackContext = {
  readonly data: GameData;
  /** The state after the action (dead units are gone). */
  readonly state: GameState;
  /** The state before it. */
  readonly before: GameState;
  readonly sprites: ReadonlyMap<string, UnitSprite>;
  readonly fxLayer: Container;
  readonly hud: Container;
  readonly combatPanel: CombatPanel;
  readonly expPanel: ExpPanel;
  readonly levelUpWindow: LevelUpWindow;
  readonly toast: Toast;
  /** A tile's vertical position on screen, 0–1 (to keep the combat panel clear of the fight). */
  readonly screenY: (p: Pos) => number;
  readonly moveCursor: (p: Pos) => void;
  /** Changes one tile of the drawn map. */
  readonly setTerrain: (at: Pos, terrain: string) => void;
  /** Options → Battle scenes: every fight on the battle screen, only those you start, or none. */
  readonly battleScenes: BattleScenes;
};

/** A tide reaches one more ring of tiles every this many ms. */
const TIDE_WAVE_MS = 160;
/** …but the whole tide takes no longer than this. */
const TIDE_MS = 1200;

const sound = (sfx: Sfx): Anim => new Call(() => audio.play(sfx));

const toastAnims = (ctx: PlaybackContext, message: string): Anim[] => [
  new Call(() => ctx.toast.show(message)),
  sound("item"),
  new Delay(1300),
  new Call(() => ctx.toast.hide()),
];

/** Animations for `events`; `alreadyMoved` names a unit whose move was shown tentatively. */
export function eventAnimations(ctx: PlaybackContext, events: readonly GameEvent[], alreadyMoved: string | null): Anim[] {
  const { data, state, before, sprites, fxLayer } = ctx;
  const anims: Anim[] = [];
  // While a battle screen is up, the fight's aftermath (deaths, EXP, level-ups) shows on
  // it; anything else closes it first.
  let closeScreen: Anim[] | null = null;
  const close = () => {
    if (closeScreen) anims.push(...closeScreen);
    closeScreen = null;
  };
  const tideTiles = new Set<string>();
  for (const ev of events) {
    if (closeScreen && !ON_BATTLE_SCREEN.has(ev.type)) close();
    switch (ev.type) {
      case "unit-moved": {
        const sprite = sprites.get(ev.unitId);
        if (sprite && sprite.visible && ev.unitId !== alreadyMoved) {
          anims.push(new Call(() => ctx.moveCursor(ev.path[ev.path.length - 1]!)), new MoveAlong(sprite, ev.path));
        }
        break;
      }
      case "combat": {
        const screen = showOnBattleScreen(ctx, ev) ? battleScreen(ctx, ev) : null;
        if (screen) {
          anims.push(...screen.open);
          closeScreen = screen.close;
        } else anims.push(...combatAnimations(ctx, ev));
        break;
      }
      case "unit-died": {
        const sprite = sprites.get(ev.unitId);
        // The battle screen already showed the fall: just take the sprite off the map.
        if (sprite && closeScreen) anims.push(new Call(() => (sprite.alpha = 0)));
        else if (sprite) anims.push(sound("death"), new FadeOut(sprite));
        break;
      }
      case "items-to-convoy": {
        const name = getUnit(before, ev.unitId)?.name ?? "";
        const lost = ev.lost.length > 0 ? t("toast.convoyFull", { n: ev.lost.length }) : "";
        if (ev.itemIds.length > 0 || ev.lost.length > 0) anims.push(...toastAnims(ctx, `${t("toast.toConvoy", { name })}${lost}`));
        break;
      }
      case "healed": {
        const sprite = sprites.get(ev.unitId);
        const unit = getUnit(state, ev.unitId);
        if (!sprite || !unit) break;
        anims.push(
          new Delay(150),
          new Call(() => {
            sprite.setHp(ev.hpAfter, unit.stats.hp);
            audio.play("heal");
          }),
          new Popup(fxLayer, `+${ev.amount}`, PALETTE.hpFill, unit.pos),
        );
        break;
      }
      case "item-broke": {
        if (closeScreen) break; // the battle screen showed it
        const unit = getUnit(state, ev.unitId);
        const item = getItem(data, ev.itemId);
        const text = t(isConsumable(item) ? "toast.usedUp" : "toast.broke", { item: item.name });
        if (unit) anims.push(new Popup(fxLayer, text, isConsumable(item) ? PALETTE.textDim : PALETTE.disadvantage, unit.pos, 900));
        break;
      }
      case "exp-gained": {
        const name = getUnit(before, ev.unitId)?.name ?? "";
        const from = ev.expBefore;
        const to = Math.min(100, from + ev.amount);
        // On the battle screen the bar sits mid-screen, clear of the fighters' panels.
        const y = closeScreen ? 44 : null;
        let home = 0;
        anims.push(
          new Call(() => {
            home = ctx.expPanel.y;
            if (y !== null) ctx.expPanel.y = y;
            ctx.expPanel.show(name, from);
          }),
          new Tween(Math.min(900, 250 + ev.amount * 12), (t) => ctx.expPanel.setExp(from + (to - from) * t)),
          new Delay(350),
          new Call(() => {
            ctx.expPanel.hide();
            ctx.expPanel.y = home;
          }),
        );
        break;
      }
      case "level-up": {
        const unit = getUnit(state, ev.unitId) ?? getUnit(before, ev.unitId);
        if (!unit) break;
        anims.push(
          sound("levelup"),
          new Call(() => ctx.levelUpWindow.show(unit, ev.level, ev.stats, ev.gains)),
          new Delay(2200),
          new Call(() => ctx.levelUpWindow.hide()),
        );
        break;
      }
      case "promoted": {
        const unit = getUnit(state, ev.unitId);
        if (!unit) break;
        const header = t("toast.promotion", { name: unit.name, class: getClass(data, ev.classTo).name });
        // The ceremony (with battle scenes on), then the gains on top of it.
        const ceremony =
          ctx.battleScenes === "off"
            ? null
            : promotionAnimations(data, state, ctx.hud, ctx.hud.getChildIndex(ctx.expPanel), unit, ev.classFrom, ev.classTo);
        if (ceremony) anims.push(ceremony.open);
        else anims.push(sound("levelup"));
        anims.push(
          new Call(() => ctx.levelUpWindow.show(unit, 1, ev.stats, ev.gains, header)),
          new Delay(2600),
          new Call(() => ctx.levelUpWindow.hide()),
          ...(ceremony?.close ?? []),
        );
        break;
      }
      case "dialogue": {
        const allies = new Set(state.units.filter((u) => u.faction === "player").map((u) => u.name));
        anims.push(new DialogueAnim(ctx.hud, ev.lines, allies));
        break;
      }
      case "item-gained":
        anims.push(...toastAnims(ctx, t(ev.toConvoy ? "toast.sentToConvoy" : "toast.got", { item: getItem(data, ev.itemId).name })));
        break;
      case "item-bought":
        anims.push(...toastAnims(ctx, t(ev.toConvoy ? "toast.boughtToConvoy" : "toast.bought", { item: getItem(data, ev.itemId).name, gold: ev.total })));
        break;
      case "gold-gained":
        anims.push(...toastAnims(ctx, t("toast.gold", { amount: ev.amount, total: ev.total })));
        break;
      case "terrain-changed":
        // A tide's tiles change together with the tide event, wave by wave.
        if (!tideTiles.has(posKey(ev.at))) anims.push(new Call(() => ctx.setTerrain(ev.at, ev.terrain)));
        break;
      case "status": {
        const unit = getUnit(state, ev.unitId);
        if (!unit) break;
        anims.push(
          sound(ev.hit ? "heal" : "miss"),
          new Popup(fxLayer, t(ev.hit ? "toast.asleep" : "toast.resisted"), ev.hit ? PALETTE.staffRange : PALETTE.textDim, unit.pos),
        );
        break;
      }
      case "stat-boosted": {
        const unit = getUnit(state, ev.unitId);
        const key = Object.hasOwn(STAT_LABELS, ev.stat) ? STAT_LABELS[ev.stat] : undefined;
        const label = key ? t(key) : ev.stat;
        if (unit) anims.push(sound("levelup"), new Popup(fxLayer, `+${ev.amount} ${label}`, PALETTE.advantage, unit.pos, 1000));
        break;
      }
      case "village-razed":
        anims.push(sound("crit"), ...toastAnims(ctx, t("toast.razed")));
        break;
      case "recruited": {
        const name = getUnit(state, ev.unitId)?.name ?? "";
        anims.push(...toastAnims(ctx, t("toast.joined", { name })));
        break;
      }
      case "rescued": {
        const sprite = sprites.get(ev.targetId);
        if (sprite) anims.push(new FadeOut(sprite, 250));
        break;
      }
      case "unit-escaped": {
        const unit = getUnit(before, ev.unitId);
        const sprite = sprites.get(ev.unitId);
        if (sprite) anims.push(sound("cursor"), new FadeOut(sprite, 300));
        if (unit?.faction === "player") anims.push(...toastAnims(ctx, t("toast.escaped", { name: unit.name })));
        else if (unit && ev.stolen.length > 0) anims.push(...toastAnims(ctx, t("toast.gotAway", { name: unit.name, item: getItem(data, ev.stolen[0]!).name })));
        break;
      }
      case "storm":
        anims.push(...toastAnims(ctx, t(ev.blowing ? "toast.stormIn" : "toast.stormOut")));
        break;
      case "daylight":
        anims.push(...toastAnims(ctx, t(ev.night ? "toast.nightFalls" : "toast.dayBreaks")));
        break;
      case "ignited":
        // One crackle for every fire lit at once (a spreading fire lights several).
        if (events.find((e) => e.type === "ignited") === ev) anims.push(sound("spell"));
        break;
      case "broke":
        anims.push(sound("crit"), new Delay(200));
        break;
      case "burned": {
        const sprite = sprites.get(ev.unitId);
        const unit = getUnit(state, ev.unitId);
        if (!sprite || !unit) break;
        anims.push(
          new Delay(150),
          new Call(() => {
            sprite.setHp(ev.hpAfter, unit.stats.hp);
            audio.play("hit");
          }),
          new Popup(fxLayer, `-${ev.amount}`, PALETTE.crit, unit.pos),
        );
        break;
      }
      case "tide": {
        // The water washes in from the open sea (and drains back toward it), a row of tiles at a time.
        const changes = events.flatMap((e) => (e.type === "terrain-changed" ? [e] : []));
        for (const c of changes) tideTiles.add(posKey(c.at));
        const terrainOf = new Map(changes.map((c) => [posKey(c.at), c.terrain]));
        const waves = tideWaves(before.map, changes.map((c) => c.at));
        if (!ev.rising) waves.reverse();
        anims.push(new Call(() => ctx.toast.show(t(ev.rising ? "toast.tideIn" : "toast.tideOut"))), sound("item"));
        const step = Math.min(TIDE_WAVE_MS, TIDE_MS / Math.max(1, waves.length));
        for (const wave of waves) anims.push(new Call(() => wave.forEach((p) => ctx.setTerrain(p, terrainOf.get(posKey(p))!))), new Delay(step));
        anims.push(new Delay(Math.max(300, 1300 - waves.length * step)), new Call(() => ctx.toast.hide()));
        break;
      }
      case "item-stolen": {
        const name = getUnit(before, ev.unitId)?.name ?? t("toast.thief");
        anims.push(sound("crit"), ...toastAnims(ctx, t("toast.stole", { name, item: getItem(data, ev.itemId).name })));
        break;
      }
      default:
        break;
    }
  }
  close();
  return anims;
}

/** Events that belong to a fight and show on its battle screen. */
/** A boosted stat's short name (a stat booster's popup). */
const STAT_LABELS: Readonly<Record<string, StringKey>> = {
  hp: "stat.hp",
  str: "stat.str",
  mag: "stat.mag",
  skl: "stat.skl",
  spd: "stat.spd",
  lck: "stat.lck",
  def: "stat.def",
  res: "stat.res",
  con: "stat.con",
};

const ON_BATTLE_SCREEN: ReadonlySet<GameEvent["type"]> = new Set(["unit-died", "item-broke", "items-to-convoy", "exp-gained", "level-up"]);

function showOnBattleScreen(ctx: PlaybackContext, ev: Extract<GameEvent, { type: "combat" }>): boolean {
  const attacker = getUnit(ctx.before, ev.attackerId);
  const defender = getUnit(ctx.before, ev.defenderId);
  if (!attacker || !defender || !hasBattleArt([attacker, defender])) return false;
  return ctx.battleScenes === "on" || (ctx.battleScenes === "player" && attacker.faction === "player");
}

/** The fight on the battle screen (under the EXP and level-up windows); the map sprites then show the HP left. */
function battleScreen(ctx: PlaybackContext, ev: Extract<GameEvent, { type: "combat" }>): { open: Anim[]; close: Anim[] } | null {
  const screen = battleScreenAnimations(ctx.data, ctx.before, ctx.hud, ctx.hud.getChildIndex(ctx.expPanel), ev);
  if (!screen) return null;
  const hpAfter = (id: string, start: number) => [...ev.strikes].reverse().find((s) => s.targetId === id)?.targetHpAfter ?? start;
  return {
    open: [
      screen.open,
      new Call(() => {
        for (const [id, start] of [[ev.attackerId, ev.attackerHp], [ev.defenderId, ev.defenderHp]] as const) {
          const unit = getUnit(ctx.before, id);
          if (unit) ctx.sprites.get(id)?.setHp(hpAfter(id, start), unit.stats.hp);
        }
      }),
    ],
    close: screen.close,
  };
}

function combatAnimations(ctx: PlaybackContext, ev: Extract<GameEvent, { type: "combat" }>): Anim[] {
  const attacker = getUnit(ctx.before, ev.attackerId);
  const defender = getUnit(ctx.before, ev.defenderId);
  const aSprite = ctx.sprites.get(ev.attackerId);
  const dSprite = ctx.sprites.get(ev.defenderId);
  if (!attacker || !defender || !aSprite || !dSprite) return [];

  const anims: Anim[] = [
    // Keep the panel away from the fight.
    new Call(() => ctx.combatPanel.show(attacker, defender, ev.attackerHp, ev.defenderHp, ctx.screenY(defender.pos) > 0.5)),
    new Delay(180),
  ];
  for (const strike of ev.strikes) {
    const attackerStrikes = strike.strikerId === attacker.id;
    const [striker, target] = attackerStrikes ? [aSprite, dSprite] : [dSprite, aSprite];
    const targetUnit = attackerStrikes ? defender : attacker;
    anims.push(
      new StrikeAnim(striker, target, strike, ctx.fxLayer, () => {
        audio.play(!strike.hit ? "miss" : strike.crit ? "crit" : "hit");
        ctx.combatPanel.setHp(attackerStrikes ? 1 : 0, strike.targetHpAfter);
        target.setHp(strike.targetHpAfter, targetUnit.stats.hp);
      }),
      new Delay(60),
    );
  }
  anims.push(new Delay(250), new Call(() => ctx.combatPanel.hide()));
  return anims;
}
