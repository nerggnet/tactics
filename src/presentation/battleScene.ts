// The map screen: renders the battle and turns player input into engine actions.
//
// Moves are tentative until an action is chosen: the sprite moves on screen, but
// the engine only sees one action (wait/attack, path included), so cancelling
// never needs to undo engine state. Engine events are then played back as
// animations before the scene syncs to the new state.

import { Container, Graphics, Sprite } from "pixi.js";
import type { Action, GameEvent } from "../engine/actions";
import { decideAction } from "../engine/ai";
import { dropTiles, rescueTargets } from "../engine/carry";
import { keySlots, openableFrom, picksLocks, talksFrom, villageAt } from "../engine/field";
import { canPromote } from "../engine/promotion";
import { canSee, visibleTiles } from "../engine/vision";
import { armedAt, SIEGE_SLOT, weaponChoices } from "../engine/siege";
import { canSeize, describeObjective } from "../engine/objectives";
import { forecast, statusHitRate } from "../engine/combat";
import { areAllied, getClass, getUnit, manhattan, posKey, samePos, terrainAt, unitAt } from "../engine/grid";
import {
  canWield,
  equip,
  equippedWeapon,
  getItem,
  isConsumable,
  MAX_INVENTORY,
  tilesInRange,
  usableStaffSlots,
  usableWeaponSlots,
  weaponInSlot,
  weaponReaches,
} from "../engine/items";
import { computeMoveRange, extendPath, shortestPath, type MoveRange } from "../engine/movement";
import { apply, canSupply, CONVOY_SIZE, isPhaseComplete } from "../engine/reducer";
import { unitThreat, type Threat } from "../engine/threat";
import type { Faction, GameData, GameState, ItemStack, Pos, StaffDef, UnitState, WeaponDef } from "../engine/types";
import { chapterNumber } from "../content/campaign";
import type { GameContent } from "../content/load";
import { Call, Delay, FadeOut, MoveAlong, Popup, StrikeAnim, Tween, type Anim } from "./animations";
import { art } from "./art";
import { audio, type Sfx } from "./audio";
import { isTrack, type Track } from "./songs";
import type { BattleHandle } from "./commands";
import { HOLD_B_FACTOR, SPEED_FACTOR, type AnimationSpeed } from "./settings";
import { Cursor } from "./cursor";
import { CombatPanel, EndScreen, ForecastWindow, ObjectivePanel, PhaseBanner, TerrainInfoWindow, UnitInfoWindow } from "./hud";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { DialogueAnim } from "./dialogueScene";
import { ExpPanel, HealPreview, LevelUpWindow, Toast } from "./progressUi";
import { drawTerrainTile, UnitSprite } from "./sprites";
import { StatScreen } from "./statScreen";
import { PALETTE, SCREEN_H, SCREEN_W, TILE } from "./theme";
import { TransferSession } from "./transfer";
import { TransferScreen } from "./transferScreen";
import { Menu } from "./ui";

/**
 * A unit's tentative move, carried through the action menus. After a trade or
 * supply the move is committed and `locked`: the unit may still act, but not move.
 */
type PendingMove = { unit: UnitState; range: MoveRange; threat: Threat; path: Pos[]; locked: boolean };

/** A weapon or staff slot and the units it can target from the destination. */
type TargetOption = { readonly slot: number; readonly targets: readonly UnitState[] };

type Mode =
  | { kind: "title"; remaining: number }
  | { kind: "banner"; remaining: number; phase: Faction }
  | { kind: "browse"; inspect: Threat | null; inspectId: string | null }
  | { kind: "move-select"; move: PendingMove }
  | { kind: "action-menu"; move: PendingMove; menu: Menu }
  | { kind: "weapon-menu"; move: PendingMove; menu: Menu; options: readonly TargetOption[] }
  | { kind: "target-select"; move: PendingMove; option: TargetOption; index: number; viaWeaponMenu: boolean }
  | { kind: "staff-menu"; move: PendingMove; menu: Menu; options: readonly TargetOption[] }
  | { kind: "staff-select"; move: PendingMove; option: TargetOption; index: number; viaStaffMenu: boolean }
  | { kind: "item-menu"; move: PendingMove; menu: Menu }
  | { kind: "item-action"; move: PendingMove; slot: number; menu: Menu; enabled: readonly boolean[] }
  | { kind: "trade-select"; move: PendingMove; partners: readonly UnitState[]; index: number }
  | { kind: "transfer"; move: PendingMove; session: TransferSession; partnerId: string | null }
  /** Choose one of several tiles (talk partner, rescue target, drop tile, door/chest). */
  | { kind: "pick"; move: PendingMove; tiles: readonly Pos[]; index: number; onPick: (p: Pos) => void }
  | { kind: "map-menu"; menu: Menu }
  | { kind: "objective" }
  | { kind: "stats"; unitIds: readonly string[]; index: number; returnTo: Mode }
  | { kind: "playback"; anims: Anim[]; then: () => void }
  | { kind: "ai"; pending: string[]; delay: number; queued: Action | null }
  | { kind: "ended"; outcome: "victory" | "defeat" };

const BANNER_MS = 1100;
const TITLE_MS = 1800;
const AI_FOCUS_MS = 300;
const AI_GAP_MS = 150;
const CAMERA_MARGIN_TILES = 2;
const CAMERA_PX_PER_MS = 0.4;
const SIDE_MARGIN = 3;

const DIRS: Partial<Record<Button, Pos>> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const BROWSE: Mode = { kind: "browse", inspect: null, inspectId: null };

export type BattleCallbacks = {
  /** Current animation speed setting. */
  readonly speed: () => AnimationSpeed;
  /** Open the Options screen (on top of the battle). */
  readonly onOptions: () => void;
  /** The battle was won; `final` is the state at the end. */
  readonly onVictory: (final: GameState) => void;
  /** The battle was lost (after the Game Over screen). */
  readonly onDefeat: () => void;
  /** The player chose Suspend; null when suspending is not available. */
  readonly onSuspend: ((state: GameState) => void) | null;
};

/** Modes in which the player only watches (animations, enemy turns, banners). */
const WATCHING: ReadonlySet<Mode["kind"]> = new Set(["title", "banner", "playback", "ai"]);

export class BattleScene implements Scene {
  readonly root = new Container();
  readonly ownsSounds = true;

  private readonly world = new Container();
  private readonly terrainLayer = new Graphics();
  /** Terrain tiles that have artwork (drawn over the procedural tiles). */
  private readonly terrainArt = new Container();
  private readonly markerLayer = new Graphics();
  /** Darkens tiles the player can't see (fog of war). */
  private readonly fogLayer = new Graphics();
  /** Tiles the player can see; null = no fog. Updated whenever units are synced. */
  private visible: ReadonlySet<string> | null = null;
  private readonly overlay = new Graphics();
  private readonly pathLayer = new Graphics();
  private readonly unitLayer = new Container();
  private readonly fxLayer = new Container();
  private readonly cursor = new Cursor();

  private readonly hud = new Container();
  private readonly unitWindow = new UnitInfoWindow();
  private readonly terrainWindow = new TerrainInfoWindow();
  private readonly forecastWindow = new ForecastWindow();
  private readonly combatPanel = new CombatPanel();
  private readonly banner = new PhaseBanner();
  private readonly endScreen = new EndScreen();
  private readonly objectivePanel = new ObjectivePanel();
  private readonly statScreen = new StatScreen();
  private readonly expPanel = new ExpPanel();
  private readonly levelUpWindow = new LevelUpWindow();
  private readonly healPreview = new HealPreview();
  private readonly transferScreen = new TransferScreen();
  private readonly toast = new Toast();

  private readonly sprites = new Map<string, UnitSprite>();
  private readonly data: GameData;
  private state: GameState;
  private mode: Mode = BROWSE;
  private showThreat = false;
  private camera = { x: 0, y: 0 };
  private cameraTarget = { x: 0, y: 0 };
  /** The map was dragged: the camera stays put until the cursor moves by button. */
  private panned = false;

  constructor(
    private readonly content: GameContent,
    private readonly chapterId: string,
    initial: GameState,
    private readonly callbacks: BattleCallbacks,
  ) {
    this.data = content.data;
    this.state = initial;
    this.world.addChild(this.terrainLayer, this.terrainArt, this.markerLayer, this.fogLayer, this.overlay, this.pathLayer, this.unitLayer, this.cursor, this.fxLayer);
    this.hud.addChild(
      this.unitWindow,
      this.terrainWindow,
      this.forecastWindow,
      this.combatPanel,
      this.banner,
      this.healPreview,
      this.expPanel,
      this.levelUpWindow,
      this.objectivePanel,
      this.statScreen,
      this.transferScreen,
      this.toast,
      this.endScreen,
    );
    this.root.addChild(this.world, this.hud);
    this.startBattle();
  }

  private get chapter() {
    return this.content.chapters[this.chapterId]!;
  }

  update(dtMs: number, buttons: readonly Button[], held: (b: Button) => boolean): void {
    for (const button of buttons) {
      if (!WATCHING.has(this.mode.kind) && this.mode.kind !== "ended") audio.play(inputSound(button));
      this.handleButton(button);
    }
    // Animations and enemy turns run faster with the speed setting, and while B is held.
    const watching = WATCHING.has(this.mode.kind);
    const speed = watching ? SPEED_FACTOR[this.callbacks.speed()] * (held("b") ? HOLD_B_FACTOR : 1) : 1;
    this.tick(dtMs * speed);

    this.cursor.update(dtMs);
    for (const sprite of this.sprites.values()) sprite.animate(dtMs);
    this.updateCamera(dtMs);
    this.updateHud();
  }

  private startBattle(): void {
    for (const sprite of this.sprites.values()) sprite.destroy({ children: true });
    this.sprites.clear();
    this.showThreat = false;
    this.drawTerrain();
    this.drawMarkers();
    this.syncUnits();
    this.focusFirstReadyUnit(true);
    this.enterMode({ kind: "title", remaining: TITLE_MS });
    audio.music(this.phaseMusic(this.state.phase));
  }

  // -------------------------------------------------------------------------
  // Mode handling
  // -------------------------------------------------------------------------

  private enterMode(mode: Mode): void {
    const previousMenu = this.menuOf(this.mode);
    if (previousMenu && previousMenu !== this.menuOf(mode)) previousMenu.destroy({ children: true });
    this.mode = mode;

    const cursorModes: readonly Mode["kind"][] = ["browse", "move-select", "target-select", "staff-select", "trade-select", "pick"];
    this.cursor.visible = cursorModes.includes(mode.kind);
    this.banner.hide();
    if (mode.kind === "banner") this.banner.show(mode.phase, this.state.turn);
    if (mode.kind === "title") this.banner.showText(this.chapter.title, `Chapter ${chapterNumber(this.content, this.chapterId)}`, PALETTE.panelFill);
    this.endScreen.visible = mode.kind === "ended";
    if (mode.kind === "ended") {
      this.endScreen.show(mode.outcome, this.endHint(mode.outcome));
      audio.music(null);
      audio.play(mode.outcome === "victory" ? "victory" : "defeat");
    }
    this.objectivePanel.visible = mode.kind === "objective";
    if (mode.kind === "objective") {
      this.objectivePanel.show(this.chapter.title, describeObjective(this.state), this.state.turn);
    }
    this.statScreen.visible = mode.kind === "stats";
    if (mode.kind === "stats") this.statScreen.show(this.data, getUnit(this.state, mode.unitIds[mode.index]!)!);
    this.forecastWindow.visible = mode.kind === "target-select";
    if (mode.kind === "target-select") this.showForecast(mode);
    this.healPreview.visible = mode.kind === "staff-select";
    if (mode.kind === "staff-select") this.showHealPreview(mode);
    if (mode.kind === "transfer") this.renderTransfer(mode);
    else this.transferScreen.hide();

    const menu = this.menuOf(mode);
    if (menu) {
      this.hud.addChild(menu);
      const onLeft = this.cursorScreenX() < SCREEN_W / 2;
      menu.position.set(onLeft ? SCREEN_W - menu.panelWidth - SIDE_MARGIN : SIDE_MARGIN, SIDE_MARGIN);
    }

    this.redrawOverlay();
  }

  private menuOf(mode: Mode): Menu | null {
    switch (mode.kind) {
      case "action-menu":
      case "weapon-menu":
      case "staff-menu":
      case "item-menu":
      case "item-action":
      case "map-menu":
        return mode.menu;
      default:
        return null;
    }
  }

  private handleButton(button: Button): void {
    const mode = this.mode;
    const dir = DIRS[button];
    if (dir) this.panned = false;

    if (button === "select" && (mode.kind === "browse" || mode.kind === "move-select")) {
      this.showThreat = !this.showThreat;
      this.redrawOverlay();
      return;
    }

    switch (mode.kind) {
      case "browse":
        if (dir) this.moveCursor(dir);
        else if (button === "a") this.browseConfirm(mode);
        else if (button === "b" && mode.inspect) this.enterMode(BROWSE);
        else if (button === "start") this.openMapMenu();
        else if (button === "l") this.cycleReadyUnit();
        else if (button === "r") this.openStats(mode);
        return;

      case "move-select":
        if (dir) {
          this.moveCursor(dir);
          const { unit, range, path } = mode.move;
          mode.move.path = extendPath(this.data, this.state, unit, range, path, this.cursor.tile);
          this.redrawOverlay();
        } else if (button === "a") this.confirmDestination(mode.move);
        else if (button === "r") this.openStats(mode);
        else if (button === "b") {
          this.cursor.setTile(mode.move.unit.pos);
          this.enterMode(BROWSE);
        }
        return;

      case "action-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "a") this.chooseUnitAction(mode.move, mode.menu.selected);
        else if (button === "b" && !mode.move.locked) {
          // Undo the tentative move.
          this.placeSprite(mode.move.unit.id, mode.move.unit.pos);
          this.cursor.setTile(this.destination(mode.move));
          this.enterMode({ kind: "move-select", move: mode.move });
        }
        return;

      case "weapon-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "a") this.selectTarget(mode.move, mode.options[mode.menu.selectedIndex]!, true);
        else if (button === "b") this.openActionMenu(mode.move);
        return;

      case "target-select":
        if (dir) {
          const n = mode.option.targets.length;
          mode.index = (mode.index + (dir.x + dir.y > 0 ? 1 : -1) + n) % n;
          this.cursor.setTile(mode.option.targets[mode.index]!.pos);
          this.showForecast(mode);
        } else if (button === "a") {
          const target = mode.option.targets[mode.index]!;
          const { unit, path } = mode.move;
          this.cursor.setTile(this.destination(mode.move));
          this.perform(
            { type: "attack", unitId: unit.id, path, weaponSlot: mode.option.slot, targetId: target.id },
            unit.id,
            () => this.afterPlayerAction(),
          );
        } else if (button === "b") {
          this.cursor.setTile(this.destination(mode.move));
          if (mode.viaWeaponMenu) this.openWeaponMenu(mode.move);
          else this.openActionMenu(mode.move);
        }
        return;

      case "staff-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "a") this.selectStaffTarget(mode.move, mode.options[mode.menu.selectedIndex]!, true);
        else if (button === "b") this.openActionMenu(mode.move);
        return;

      case "staff-select":
        if (dir) {
          const n = mode.option.targets.length;
          mode.index = (mode.index + (dir.x + dir.y > 0 ? 1 : -1) + n) % n;
          this.cursor.setTile(mode.option.targets[mode.index]!.pos);
          this.showHealPreview(mode);
        } else if (button === "a") {
          const target = mode.option.targets[mode.index]!;
          const { unit, path } = mode.move;
          this.cursor.setTile(this.destination(mode.move));
          this.perform({ type: "staff", unitId: unit.id, path, slot: mode.option.slot, targetId: target.id }, unit.id, () =>
            this.afterPlayerAction(),
          );
        } else if (button === "b") {
          this.cursor.setTile(this.destination(mode.move));
          if (mode.viaStaffMenu) this.openStaffMenu(mode.move);
          else this.openActionMenu(mode.move);
        }
        return;

      case "item-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "a") this.openItemActions(mode.move, mode.menu.selectedIndex);
        else if (button === "b") this.openActionMenu(mode.move);
        return;

      case "item-action":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "a" && mode.enabled[mode.menu.selectedIndex]) this.chooseItemAction(mode);
        else if (button === "b") this.openItemMenu(mode.move);
        return;

      case "trade-select":
        if (dir) {
          const n = mode.partners.length;
          mode.index = (mode.index + (dir.x + dir.y > 0 ? 1 : -1) + n) % n;
          this.cursor.setTile(mode.partners[mode.index]!.pos);
        } else if (button === "a") this.openTrade(mode.move, mode.partners[mode.index]!);
        else if (button === "b") {
          this.cursor.setTile(this.destination(mode.move));
          this.openActionMenu(mode.move);
        }
        return;

      case "transfer":
        this.handleTransfer(mode, button);
        return;

      case "pick":
        if (dir) {
          const n = mode.tiles.length;
          mode.index = (mode.index + (dir.x + dir.y > 0 ? 1 : -1) + n) % n;
          this.cursor.setTile(mode.tiles[mode.index]!);
          this.redrawOverlay();
        } else if (button === "a") {
          const tile = mode.tiles[mode.index]!;
          this.cursor.setTile(this.destination(mode.move));
          mode.onPick(tile);
        } else if (button === "b") {
          this.cursor.setTile(this.destination(mode.move));
          this.openActionMenu(mode.move);
        }
        return;

      case "map-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "b") this.enterMode(BROWSE);
        else if (button === "a" && mode.menu.selected === "End Turn") this.perform({ type: "end-phase" }, null, () => {});
        else if (button === "a" && mode.menu.selected === "Objective") this.enterMode({ kind: "objective" });
        else if (button === "a" && mode.menu.selected === "Suspend") this.callbacks.onSuspend?.(this.state);
        else if (button === "a" && mode.menu.selected === "Options") this.callbacks.onOptions();
        return;

      case "objective":
        if (button === "a" || button === "b") this.openMapMenu();
        return;

      case "stats":
        if (button === "up" || button === "down") {
          const n = mode.unitIds.length;
          this.enterMode({ ...mode, index: (mode.index + (button === "up" ? -1 : 1) + n) % n });
        } else if (button === "b" || button === "r") this.enterMode(mode.returnTo);
        return;

      case "ended":
        if (button === "a") {
          if (mode.outcome === "victory") this.callbacks.onVictory(this.state);
          else this.callbacks.onDefeat();
        }
        return;

      case "playback":
        mode.anims[0]?.handle?.(button); // e.g. advancing a dialogue
        return;

      case "title":
      case "banner":
      case "ai":
        return; // input is blocked
    }
  }

  private tick(dtMs: number): void {
    const mode = this.mode;
    switch (mode.kind) {
      case "title":
        mode.remaining -= dtMs;
        if (mode.remaining <= 0) this.enterMode({ kind: "banner", remaining: BANNER_MS, phase: this.state.phase });
        return;

      case "banner":
        mode.remaining -= dtMs;
        if (mode.remaining <= 0) {
          if (mode.phase === "player") this.enterMode(BROWSE);
          else {
            const pending = this.state.units.filter((u) => u.faction === mode.phase).map((u) => u.id);
            this.enterMode({ kind: "ai", pending, delay: 0, queued: null });
          }
        }
        return;

      case "playback": {
        let dt = dtMs;
        while (mode.anims.length > 0 && this.mode === mode) {
          if (!mode.anims[0]!.update(dt)) return;
          mode.anims.shift();
          dt = 0; // zero-time steps (Calls) run in the same frame
        }
        if (this.mode === mode) mode.then();
        return;
      }

      case "ai":
        this.tickAi(mode, dtMs);
        return;

      default:
        return;
    }
  }

  private tickAi(mode: Extract<Mode, { kind: "ai" }>, dtMs: number): void {
    mode.delay -= dtMs;
    if (mode.delay > 0) return;
    const resume = (delay: number) => () => this.enterMode({ kind: "ai", pending: mode.pending, delay, queued: null });

    if (mode.queued) {
      const action = mode.queued;
      mode.queued = null;
      this.perform(action, null, resume(AI_GAP_MS));
      return;
    }

    const id = mode.pending.shift();
    if (id === undefined) {
      this.perform({ type: "end-phase" }, null, () => {});
      return;
    }
    const unit = getUnit(this.state, id);
    if (!unit || unit.hasActed) return; // died or asleep; next tick continues

    const action = decideAction(this.data, this.state, id);
    const end = "path" in action ? action.path[action.path.length - 1]! : unit.pos;
    const unseen = !canSee(this.visible, unit.pos) && !canSee(this.visible, end) && action.type !== "attack";
    if ((action.type === "wait" && action.path.length === 1) || unseen) {
      this.perform(action, null, resume(0)); // standing still, or moving in the dark: nothing to look at
      return;
    }
    // Pan to the unit first, then act.
    this.cursor.setTile(unit.pos);
    mode.queued = action;
    mode.delay = AI_FOCUS_MS;
  }

  private browseConfirm(mode: Extract<Mode, { kind: "browse" }>): void {
    const unit = this.visibleUnitAt(this.cursor.tile);
    if (!unit) {
      this.openMapMenu();
    } else if (unit.faction === "player" && this.state.phase === "player" && !unit.hasActed) {
      const range = computeMoveRange(this.data, this.state, unit, unit.hasMoved ? 0 : undefined);
      const threat = unitThreat(this.data, this.state, unit, range);
      this.enterMode({ kind: "move-select", move: { unit, range, threat, path: [unit.pos], locked: unit.hasMoved } });
    } else if (mode.inspectId === unit.id) {
      this.enterMode(BROWSE);
    } else {
      // Show any other unit's movement and attack range.
      this.enterMode({ kind: "browse", inspect: unitThreat(this.data, this.state, unit), inspectId: unit.id });
    }
  }

  private confirmDestination(move: PendingMove): void {
    const target = this.cursor.tile;
    if (!move.range.stoppable.has(posKey(target))) return;

    const last = move.path[move.path.length - 1];
    const path = last && samePos(last, target) ? move.path : shortestPath(move.range, target);
    if (!path) return;
    move.path = path;

    const sprite = this.sprites.get(move.unit.id);
    if (path.length === 1 || !sprite) this.openActionMenu(move);
    else this.enterMode({ kind: "playback", anims: [new MoveAlong(sprite, path)], then: () => this.openActionMenu(move) });
  }

  private destination(move: PendingMove): Pos {
    return move.path[move.path.length - 1]!;
  }

  /** Weapons that can hit at least one hostile from the move's destination, with their targets. */
  private attackOptions(move: PendingMove): TargetOption[] {
    const from = this.destination(move);
    const hostiles = this.state.units.filter((u) => !areAllied(u.faction, move.unit.faction));
    return weaponChoices(this.data, this.state.map, move.unit, from).flatMap(({ slot, weapon }) => {
      const targets = hostiles.filter((h) => weaponReaches(weapon, from, h.pos) && canSee(this.visible, h.pos));
      return targets.length > 0 ? [{ slot, targets }] : [];
    });
  }

  /** Staffs that can heal at least one hurt ally from the destination. */
  private staffOptions(move: PendingMove): TargetOption[] {
    const from = this.destination(move);
    const hurt = this.state.units.filter(
      (u) => u.id !== move.unit.id && areAllied(u.faction, move.unit.faction) && u.hp < u.stats.hp,
    );
    const awakeFoes = this.state.units.filter(
      (u) => !areAllied(u.faction, move.unit.faction) && !u.sleep && canSee(this.visible, u.pos),
    );
    return usableStaffSlots(this.data, move.unit).flatMap((slot) => {
      const staff = getItem(this.data, move.unit.inventory[slot]!.itemId) as StaffDef;
      const pool = staff.sleep !== undefined ? awakeFoes : hurt;
      const targets = pool.filter((u) => weaponReaches(staff, from, u.pos));
      return targets.length > 0 ? [{ slot, targets }] : [];
    });
  }

  /** The weapon behind an attack option (an inventory weapon or the siege weapon on the tile). */
  private weaponFor(move: PendingMove, slot: number): WeaponDef {
    const choice = weaponChoices(this.data, this.state.map, move.unit, this.destination(move)).find((c) => c.slot === slot);
    if (!choice) throw new Error(`No weapon for slot ${slot}`);
    return choice.weapon;
  }

  private tradePartners(move: PendingMove): UnitState[] {
    const from = this.destination(move);
    return this.state.units.filter((u) => u.faction === move.unit.faction && u.id !== move.unit.id && manhattan(u.pos, from) === 1);
  }

  private itemLabel = (stack: ItemStack, equipped = false): string =>
    `${equipped ? "E" : " "} ${getItem(this.data, stack.itemId).name.padEnd(11)} ${String(stack.uses).padStart(2)}`;

  private openActionMenu(move: PendingMove): void {
    this.placeSprite(move.unit.id, this.destination(move));
    const dest = this.destination(move);
    const unit = move.unit;
    const options = [
      ...(canSeize(this.state.objective, unit, dest) ? ["Seize"] : []),
      ...(talksFrom(this.state, unit, dest).length > 0 ? ["Talk"] : []),
      ...(this.attackOptions(move).length > 0 ? ["Attack"] : []),
      ...(this.staffOptions(move).length > 0 ? ["Staff"] : []),
      ...(villageAt(this.state, dest) ? ["Visit"] : []),
      ...(openableFrom(this.data, this.state, unit, dest).length > 0 ? ["Open"] : []),
      ...(unit.carrying
        ? dropTiles(this.data, this.state, unit, dest).length > 0
          ? ["Drop"]
          : []
        : rescueTargets(this.data, this.state, unit, dest).length > 0
          ? ["Rescue"]
          : []),
      ...(move.unit.inventory.length > 0 ? ["Item"] : []),
      ...(this.tradePartners(move).length > 0 ? ["Trade"] : []),
      ...(canSupply(this.state, move.unit, dest) ? ["Supply"] : []),
      "Wait",
    ];
    this.enterMode({ kind: "action-menu", move, menu: new Menu(options) });
  }

  private openWeaponMenu(move: PendingMove): void {
    const options = this.attackOptions(move);
    const labels = options.map(({ slot }) => {
      if (slot === SIEGE_SLOT) return "Ballista";
      const stack = move.unit.inventory[slot]!;
      return `${getItem(this.data, stack.itemId).name.padEnd(11)} ${String(stack.uses).padStart(2)}`;
    });
    this.enterMode({ kind: "weapon-menu", move, menu: new Menu(labels), options });
  }

  private openStaffMenu(move: PendingMove): void {
    const options = this.staffOptions(move);
    const labels = options.map(({ slot }) => this.itemLabel(move.unit.inventory[slot]!).trimStart());
    this.enterMode({ kind: "staff-menu", move, menu: new Menu(labels), options });
  }

  private selectStaffTarget(move: PendingMove, option: TargetOption, viaStaffMenu: boolean): void {
    this.cursor.setTile(option.targets[0]!.pos);
    this.enterMode({ kind: "staff-select", move, option, index: 0, viaStaffMenu });
  }

  private openItemMenu(move: PendingMove): void {
    if (move.unit.inventory.length === 0) {
      this.openActionMenu(move);
      return;
    }
    const equippedSlot = equippedWeapon(this.data, move.unit)?.slot;
    const labels = move.unit.inventory.map((stack, i) => this.itemLabel(stack, i === equippedSlot));
    this.enterMode({ kind: "item-menu", move, menu: new Menu(labels) });
  }

  private openItemActions(move: PendingMove, slot: number): void {
    const stack = move.unit.inventory[slot]!;
    const item = getItem(this.data, stack.itemId);
    const options: string[] = [];
    const enabled: boolean[] = [];
    if (isConsumable(item)) {
      options.push("Use");
      enabled.push(
        item.heal !== undefined
          ? move.unit.hp < move.unit.stats.hp
          : item.boost !== undefined
            ? move.unit.stats[item.boost.stat] < getClass(this.data, move.unit.classId).caps[item.boost.stat]
            : item.promotes === true && canPromote(this.data, move.unit),
      );
    } else if (item.kind !== "staff") {
      options.push("Equip");
      enabled.push(canWield(this.data, move.unit, stack) && equippedWeapon(this.data, move.unit)?.slot !== slot);
    }
    options.push("Discard");
    enabled.push(true);
    const menu = new Menu(options, enabled.map((e) => !e));
    this.enterMode({ kind: "item-action", move, slot, menu, enabled });
  }

  private chooseItemAction(mode: Extract<Mode, { kind: "item-action" }>): void {
    const { move, slot } = mode;
    const refresh = () => {
      move.unit = getUnit(this.state, move.unit.id)!;
      this.openItemMenu(move);
    };
    switch (mode.menu.selected) {
      case "Use":
        this.perform({ type: "use-item", unitId: move.unit.id, path: move.path, slot }, move.unit.id, () => this.afterPlayerAction());
        return;
      case "Equip":
        this.perform({ type: "equip", unitId: move.unit.id, slot }, null, refresh);
        return;
      case "Discard":
        this.perform({ type: "discard", unitId: move.unit.id, slot }, null, refresh);
        return;
    }
  }

  private openTrade(move: PendingMove, partner: UnitState): void {
    const unit = getUnit(this.state, move.unit.id)!;
    const session = new TransferSession(unit.inventory, partner.inventory, { mode: "swap", capacity: [MAX_INVENTORY, MAX_INVENTORY] });
    this.enterMode({ kind: "transfer", move, session, partnerId: partner.id });
  }

  private openSupply(move: PendingMove): void {
    const unit = getUnit(this.state, move.unit.id)!;
    const session = new TransferSession(unit.inventory, this.state.convoy, { mode: "move", capacity: [MAX_INVENTORY, CONVOY_SIZE] });
    this.enterMode({ kind: "transfer", move, session, partnerId: null });
  }

  private renderTransfer(mode: Extract<Mode, { kind: "transfer" }>): void {
    const partner = mode.partnerId ? getUnit(this.state, mode.partnerId) : undefined;
    const titles = [mode.move.unit.name, partner ? partner.name : "Convoy"] as const;
    const hint = partner ? "A pick / place   B done" : "A send / take   ←→ switch   B done";
    this.transferScreen.show(mode.session, titles, (st) => this.itemLabel(st).trimStart(), mode.session.options.capacity, hint);
  }

  private handleTransfer(mode: Extract<Mode, { kind: "transfer" }>, button: Button, tapped?: { side: 0 | 1; row: number }): void {
    const result = tapped ? mode.session.tapRow(tapped.side, tapped.row) : mode.session.handle(button);
    if (result === "continue") {
      this.renderTransfer(mode);
      return;
    }
    if (result === "cancel") {
      this.openActionMenu(mode.move);
      return;
    }
    const { move, session, partnerId } = mode;
    const action: Action = partnerId
      ? { type: "trade", unitId: move.unit.id, path: move.path, targetId: partnerId, keep: session.keep }
      : { type: "supply", unitId: move.unit.id, path: move.path, keep: session.keep };
    this.perform(action, move.unit.id, () => {
      // The move is now committed: the unit can still act, but not move again.
      const unit = getUnit(this.state, move.unit.id)!;
      move.unit = unit;
      move.path = [unit.pos];
      move.range = computeMoveRange(this.data, this.state, unit, 0);
      move.threat = unitThreat(this.data, this.state, unit, move.range);
      move.locked = true;
      this.openActionMenu(move);
    });
  }

  private selectTarget(move: PendingMove, option: TargetOption, viaWeaponMenu: boolean): void {
    this.cursor.setTile(option.targets[0]!.pos);
    this.enterMode({ kind: "target-select", move, option, index: 0, viaWeaponMenu });
  }

  private openMapMenu(): void {
    const options = ["Objective", ...(this.callbacks.onSuspend ? ["Suspend"] : []), "Options", "End Turn"];
    this.enterMode({ kind: "map-menu", menu: new Menu(options) });
  }

  /** Runs `onPick` right away for a single choice, otherwise lets the player pick a tile. */
  private pickTile(move: PendingMove, tiles: readonly Pos[], onPick: (p: Pos) => void): void {
    if (tiles.length === 1) {
      onPick(tiles[0]!);
      return;
    }
    this.cursor.setTile(tiles[0]!);
    this.enterMode({ kind: "pick", move, tiles, index: 0, onPick });
  }

  private chooseUnitAction(move: PendingMove, choice: string): void {
    const dest = this.destination(move);
    if (choice === "Attack") {
      const options = this.attackOptions(move);
      if (options.length === 1) this.selectTarget(move, options[0]!, false);
      else this.openWeaponMenu(move);
    } else if (choice === "Staff") {
      const options = this.staffOptions(move);
      if (options.length === 1) this.selectStaffTarget(move, options[0]!, false);
      else this.openStaffMenu(move);
    } else if (choice === "Item") {
      this.openItemMenu(move);
    } else if (choice === "Talk") {
      const targets = talksFrom(this.state, move.unit, dest).map((t) => getUnit(this.state, t.toId)!);
      this.pickTile(move, targets.map((t) => t.pos), (p) => {
        const target = targets.find((t) => samePos(t.pos, p))!;
        this.perform({ type: "talk", unitId: move.unit.id, path: move.path, targetId: target.id }, move.unit.id, () => this.afterPlayerAction());
      });
    } else if (choice === "Visit") {
      this.perform({ type: "visit", unitId: move.unit.id, path: move.path }, move.unit.id, () => this.afterPlayerAction());
    } else if (choice === "Open") {
      this.pickTile(move, openableFrom(this.data, this.state, move.unit, dest), (p) => {
        const lock = terrainAt(this.data, this.state.map, p).lock!;
        // Thieves pick the lock; others use their first matching key.
        const keySlot = picksLocks(this.data, move.unit) ? null : keySlots(this.data, move.unit, lock)[0]!;
        this.perform({ type: "open", unitId: move.unit.id, path: move.path, keySlot, at: p }, move.unit.id, () => this.afterPlayerAction());
      });
    } else if (choice === "Rescue") {
      const targets = rescueTargets(this.data, this.state, move.unit, dest);
      this.pickTile(move, targets.map((t) => t.pos), (p) => {
        const target = targets.find((t) => samePos(t.pos, p))!;
        this.perform({ type: "rescue", unitId: move.unit.id, path: move.path, targetId: target.id }, move.unit.id, () => this.afterPlayerAction());
      });
    } else if (choice === "Drop") {
      this.pickTile(move, dropTiles(this.data, this.state, move.unit, dest), (at) =>
        this.perform({ type: "drop", unitId: move.unit.id, path: move.path, at }, move.unit.id, () => this.afterPlayerAction()),
      );
    } else if (choice === "Trade") {
      const partners = this.tradePartners(move);
      if (partners.length === 1) this.openTrade(move, partners[0]!);
      else {
        this.cursor.setTile(partners[0]!.pos);
        this.enterMode({ kind: "trade-select", move, partners, index: 0 });
      }
    } else if (choice === "Supply") {
      this.openSupply(move);
    } else if (choice === "Seize") {
      this.perform({ type: "seize", unitId: move.unit.id, path: move.path }, move.unit.id, () => this.afterPlayerAction());
    } else if (choice === "Wait") {
      this.perform({ type: "wait", unitId: move.unit.id, path: move.path }, move.unit.id, () => this.afterPlayerAction());
    }
  }

  /** Opens the stat screen for the unit under the cursor, cycling through its faction. */
  private openStats(returnTo: Mode): void {
    const unit = this.visibleUnitAt(this.cursor.tile);
    if (!unit) return;
    const unitIds = this.state.units.filter((u) => u.faction === unit.faction).map((u) => u.id);
    this.enterMode({ kind: "stats", unitIds, index: unitIds.indexOf(unit.id), returnTo });
  }

  private endHint(outcome: "victory" | "defeat"): string {
    return outcome === "defeat" ? "Press A to retry the chapter" : "Press A to continue";
  }

  private afterPlayerAction(): void {
    if (isPhaseComplete(this.state)) this.perform({ type: "end-phase" }, null, () => {});
    else this.enterMode(BROWSE);
  }

  // -------------------------------------------------------------------------
  // Engine bridge
  // -------------------------------------------------------------------------

  /**
   * Applies an action, plays back its events, then syncs sprites and continues
   * with `then` — unless the action ended the battle or started a new phase.
   * `alreadyMoved` names a unit whose move was already animated tentatively.
   */
  private perform(action: Action, alreadyMoved: string | null, then: () => void): void {
    const before = this.state;
    const result = apply(this.data, before, action);
    if (!result.ok) throw new Error(`Illegal action ${action.type}: ${result.error}`);
    this.state = result.state;

    const finish = () => {
      this.syncUnits();
      const ended = result.events.find((e) => e.type === "battle-ended");
      const phase = result.events.find((e) => e.type === "phase-started");
      if (ended) this.enterMode({ kind: "ended", outcome: ended.outcome });
      else if (phase) this.startPhase(phase.phase);
      else then();
    };

    const anims = this.animationsFor(result.events, before, alreadyMoved);
    if (anims.length === 0) finish();
    else this.enterMode({ kind: "playback", anims, then: finish });
  }

  /** The chapter's music for a phase: enemy phases get the enemy track, the others the player's. */
  private phaseMusic(phase: Faction): Track {
    const side = phase === "enemy" ? "enemy" : "player";
    const chosen = this.chapter.music?.[side];
    return chosen && isTrack(chosen) ? chosen : side;
  }

  private startPhase(phase: Faction): void {
    audio.music(this.phaseMusic(phase));
    audio.play("phase");
    this.showThreat = false;
    if (phase === "player") this.focusFirstReadyUnit(false);
    this.enterMode({ kind: "banner", remaining: BANNER_MS, phase });
  }

  private animationsFor(events: readonly GameEvent[], before: GameState, alreadyMoved: string | null): Anim[] {
    const anims: Anim[] = [];
    for (const ev of events) {
      switch (ev.type) {
        case "unit-moved": {
          const sprite = this.sprites.get(ev.unitId);
          if (sprite && sprite.visible && ev.unitId !== alreadyMoved) {
            anims.push(new Call(() => this.cursor.setTile(ev.path[ev.path.length - 1]!)), new MoveAlong(sprite, ev.path));
          }
          break;
        }
        case "combat":
          anims.push(...this.combatAnimations(ev, before));
          break;
        case "unit-died": {
          const sprite = this.sprites.get(ev.unitId);
          if (sprite) anims.push(this.sound("death"), new FadeOut(sprite));
          break;
        }
        case "healed": {
          const sprite = this.sprites.get(ev.unitId);
          const unit = getUnit(this.state, ev.unitId);
          if (!sprite || !unit) break;
          anims.push(
            new Delay(150),
            new Call(() => {
              sprite.setHp(ev.hpAfter, unit.stats.hp);
              audio.play("heal");
            }),
            new Popup(this.fxLayer, `+${ev.amount}`, PALETTE.hpFill, unit.pos),
          );
          break;
        }
        case "item-broke": {
          const unit = getUnit(this.state, ev.unitId);
          const item = getItem(this.data, ev.itemId);
          const text = `${item.name} ${isConsumable(item) ? "used up" : "broke!"}`;
          if (unit) anims.push(new Popup(this.fxLayer, text, isConsumable(item) ? PALETTE.textDim : PALETTE.disadvantage, unit.pos, 900));
          break;
        }
        case "exp-gained": {
          const name = getUnit(before, ev.unitId)?.name ?? "";
          const from = ev.expBefore;
          const to = Math.min(100, from + ev.amount);
          anims.push(
            new Call(() => this.expPanel.show(name, from)),
            new Tween(Math.min(900, 250 + ev.amount * 12), (t) => this.expPanel.setExp(from + (to - from) * t)),
            new Delay(350),
            new Call(() => this.expPanel.hide()),
          );
          break;
        }
        case "level-up": {
          const unit = getUnit(this.state, ev.unitId) ?? getUnit(before, ev.unitId);
          if (!unit) break;
          anims.push(
            this.sound("levelup"),
            new Call(() => this.levelUpWindow.show(unit, ev.level, ev.stats, ev.gains)),
            new Delay(2200),
            new Call(() => this.levelUpWindow.hide()),
          );
          break;
        }
        case "promoted": {
          const unit = getUnit(this.state, ev.unitId);
          if (!unit) break;
          const header = `Promotion!  ${unit.name}: ${getClass(this.data, ev.classTo).name}`;
          anims.push(
            this.sound("levelup"),
            new Call(() => this.levelUpWindow.show(unit, 1, ev.stats, ev.gains, header)),
            new Delay(2600),
            new Call(() => this.levelUpWindow.hide()),
          );
          break;
        }
        case "dialogue": {
          const allies = new Set(this.state.units.filter((u) => u.faction === "player").map((u) => u.name));
          anims.push(new DialogueAnim(this.hud, ev.lines, allies));
          break;
        }
        case "item-gained":
          anims.push(...this.toastAnims(`${ev.toConvoy ? "Sent to convoy" : "Got"}: ${getItem(this.data, ev.itemId).name}`));
          break;
        case "terrain-changed":
          anims.push(new Call(() => this.drawTerrain()));
          break;
        case "status": {
          const unit = getUnit(this.state, ev.unitId);
          if (!unit) break;
          anims.push(
            this.sound(ev.hit ? "heal" : "miss"),
            new Popup(this.fxLayer, ev.hit ? "Asleep!" : "Resisted", ev.hit ? PALETTE.staffRange : PALETTE.textDim, unit.pos),
          );
          break;
        }
        case "stat-boosted": {
          const unit = getUnit(this.state, ev.unitId);
          const label = { hp: "HP", str: "Str", mag: "Mag", skl: "Skl", spd: "Spd", lck: "Lck", def: "Def", res: "Res", con: "Con" }[ev.stat] ?? ev.stat;
          if (unit) anims.push(this.sound("levelup"), new Popup(this.fxLayer, `+${ev.amount} ${label}`, PALETTE.advantage, unit.pos, 1000));
          break;
        }
        case "village-razed":
          anims.push(this.sound("crit"), ...this.toastAnims("A village was burned!"));
          break;
        case "recruited": {
          const name = getUnit(this.state, ev.unitId)?.name ?? "";
          anims.push(...this.toastAnims(`${name} joined the army!`));
          break;
        }
        case "rescued": {
          const sprite = this.sprites.get(ev.targetId);
          if (sprite) anims.push(new FadeOut(sprite, 250));
          break;
        }
        default:
          break;
      }
    }
    return anims;
  }

  private toastAnims(message: string): Anim[] {
    return [new Call(() => this.toast.show(message)), this.sound("item"), new Delay(1300), new Call(() => this.toast.hide())];
  }

  private sound(sfx: Sfx): Anim {
    return new Call(() => audio.play(sfx));
  }

  private combatAnimations(ev: Extract<GameEvent, { type: "combat" }>, before: GameState): Anim[] {
    const attacker = getUnit(before, ev.attackerId);
    const defender = getUnit(before, ev.defenderId);
    const aSprite = this.sprites.get(ev.attackerId);
    const dSprite = this.sprites.get(ev.defenderId);
    if (!attacker || !defender || !aSprite || !dSprite) return [];

    const anims: Anim[] = [
      new Call(() => {
        // Keep the panel away from the fight.
        const fightY = (defender.pos.y * TILE - this.camera.y + TILE / 2) / SCREEN_H;
        this.combatPanel.show(attacker, defender, ev.attackerHp, ev.defenderHp, fightY > 0.5);
      }),
      new Delay(180),
    ];
    for (const strike of ev.strikes) {
      const attackerStrikes = strike.strikerId === attacker.id;
      const [striker, target] = attackerStrikes ? [aSprite, dSprite] : [dSprite, aSprite];
      const targetUnit = attackerStrikes ? defender : attacker;
      anims.push(
        new StrikeAnim(striker, target, strike, this.fxLayer, () => {
          audio.play(!strike.hit ? "miss" : strike.crit ? "crit" : "hit");
          this.combatPanel.setHp(attackerStrikes ? 1 : 0, strike.targetHpAfter);
          target.setHp(strike.targetHpAfter, targetUnit.stats.hp);
        }),
        new Delay(60),
      );
    }
    anims.push(new Delay(250), new Call(() => this.combatPanel.hide()));
    return anims;
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  private drawTerrain(): void {
    const { map } = this.state;
    const g = this.terrainLayer.clear();
    for (const child of this.terrainArt.removeChildren()) child.destroy();
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const id = terrainAt(this.data, map, { x, y }).id;
        const texture = art.tile(id);
        if (texture) {
          const tile = new Sprite(texture);
          tile.position.set(x * TILE, y * TILE);
          this.terrainArt.addChild(tile);
        } else {
          drawTerrainTile(g, id, x * TILE, y * TILE);
        }
      }
    }
    // Faint grid lines make tile counting easier.
    for (let x = 1; x < map.width; x++) g.rect(x * TILE, 0, 1, map.height * TILE).fill({ color: 0x000000, alpha: 0.1 });
    for (let y = 1; y < map.height; y++) g.rect(0, y * TILE, map.width * TILE, 1).fill({ color: 0x000000, alpha: 0.1 });
  }

  /** Static map markers, e.g. the seize point. */
  private drawMarkers(): void {
    const g = this.markerLayer.clear();
    const o = this.state.objective;
    if (o.type !== "seize" && o.type !== "defend" && o.type !== "arrive") return;
    const color = o.type === "defend" ? PALETTE.enemy : PALETTE.crit;
    const x = o.at.x * TILE;
    const y = o.at.y * TILE;
    for (const [dx, dy, w, h] of [
      [0, 0, TILE, 2],
      [0, TILE - 2, TILE, 2],
      [0, 0, 2, TILE],
      [TILE - 2, 0, 2, TILE],
    ] as const) {
      g.rect(x + dx, y + dy, w, h).fill(color);
    }
  }

  /** The unit on `p`, unless it is an enemy hidden by fog. */
  private visibleUnitAt(p: Pos): UnitState | undefined {
    const u = unitAt(this.state, p);
    return u && (u.faction !== "enemy" || canSee(this.visible, p)) ? u : undefined;
  }

  private drawFog(): void {
    const g = this.fogLayer.clear();
    if (!this.visible) return;
    const { width, height } = this.state.map;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!this.visible.has(`${x},${y}`)) g.rect(x * TILE, y * TILE, TILE, TILE).fill({ color: 0x050a1a, alpha: 0.55 });
      }
    }
  }

  private syncUnits(): void {
    this.visible = visibleTiles(this.data, this.state);
    this.drawFog();
    const alive = new Set(this.state.units.map((u) => u.id));
    for (const [id, sprite] of this.sprites) {
      if (!alive.has(id)) {
        sprite.destroy({ children: true });
        this.sprites.delete(id);
      }
    }
    for (const unit of this.state.units) {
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
      sprite.visible = unit.faction !== "enemy" || canSee(this.visible, unit.pos);
      sprite.position.set(unit.pos.x * TILE, unit.pos.y * TILE);
    }
  }

  private placeSprite(unitId: string, p: Pos): void {
    this.sprites.get(unitId)?.position.set(p.x * TILE, p.y * TILE);
  }

  private redrawOverlay(): void {
    const g = this.overlay.clear();
    const mode = this.mode;
    const tile = (key: string, color: number, alpha: number) => {
      const [x, y] = key.split(",").map(Number) as [number, number];
      g.rect(x * TILE, y * TILE, TILE - 1, TILE - 1).fill({ color, alpha });
    };
    const drawThreat = (t: Threat) => {
      for (const key of t.move) tile(key, PALETTE.moveRange, 0.5);
      for (const key of t.attack) tile(key, PALETTE.attackRange, 0.45);
    };

    if (this.showThreat && (mode.kind === "browse" || mode.kind === "move-select")) {
      const danger = new Set<string>();
      for (const enemy of this.state.units.filter((u) => u.faction === "enemy" && canSee(this.visible, u.pos))) {
        const t = unitThreat(this.data, this.state, enemy);
        for (const key of [...t.move, ...t.attack]) danger.add(key);
      }
      for (const key of danger) tile(key, PALETTE.threat, 0.22);
    }

    if (mode.kind === "browse" && mode.inspect) drawThreat(mode.inspect);
    if (mode.kind === "move-select") drawThreat(mode.move.threat);
    if (mode.kind === "target-select") {
      const item = this.weaponFor(mode.move, mode.option.slot);
      for (const p of tilesInRange(this.state.map, this.destination(mode.move), item.range)) {
        tile(posKey(p), PALETTE.attackRange, 0.45);
      }
    }
    if (mode.kind === "pick") {
      for (const p of mode.tiles) tile(posKey(p), PALETTE.crit, 0.45);
    }
    if (mode.kind === "staff-select") {
      const staff = getItem(this.data, mode.move.unit.inventory[mode.option.slot]!.itemId) as StaffDef;
      for (const p of tilesInRange(this.state.map, this.destination(mode.move), staff.range)) {
        tile(posKey(p), PALETTE.staffRange, 0.45);
      }
    }

    this.drawPath(mode.kind === "move-select" ? mode.move.path : []);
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

  private showForecast(mode: Extract<Mode, { kind: "target-select" }>): void {
    const target = mode.option.targets[mode.index]!;
    const attacker = armedAt(this.data, this.state.map, mode.move.unit, this.destination(mode.move), mode.option.slot);
    this.forecastWindow.show(forecast(this.data, this.state, attacker, target), attacker, target);
    const targetOnLeft = target.pos.x * TILE - this.cameraTarget.x < SCREEN_W / 2;
    const w = this.forecastWindow.panelWidth;
    this.forecastWindow.position.set(targetOnLeft ? SCREEN_W - w - SIDE_MARGIN : SIDE_MARGIN, SIDE_MARGIN);
  }

  private showHealPreview(mode: Extract<Mode, { kind: "staff-select" }>): void {
    const target = mode.option.targets[mode.index]!;
    const staff = getItem(this.data, mode.move.unit.inventory[mode.option.slot]!.itemId) as StaffDef;
    if (staff.sleep !== undefined) {
      this.healPreview.showStatus(staff.name, target, `Sleep  Hit ${statusHitRate(mode.move.unit, target)}%`);
    } else {
      const amount = Math.min(target.stats.hp - target.hp, mode.move.unit.stats.mag + (staff.heal ?? 0));
      this.healPreview.show(staff.name, target, amount);
    }
    const targetOnLeft = target.pos.x * TILE - this.cameraTarget.x < SCREEN_W / 2;
    this.healPreview.position.set(targetOnLeft ? SCREEN_W - this.healPreview.panelWidth - SIDE_MARGIN : SIDE_MARGIN, SIDE_MARGIN);
  }

  private updateHud(): void {
    const mode = this.mode;
    const mapHud = mode.kind === "browse" || mode.kind === "move-select";
    const onLeft = this.cursorScreenX() < SCREEN_W / 2;

    const hovered = mapHud ? this.visibleUnitAt(this.cursor.tile) : undefined;
    this.unitWindow.visible = hovered !== undefined;
    if (hovered) {
      this.unitWindow.show(hovered, getClass(this.data, hovered.classId).name);
      const w = this.unitWindow.panelWidth;
      this.unitWindow.position.set(onLeft ? SCREEN_W - w - SIDE_MARGIN : SIDE_MARGIN, SIDE_MARGIN);
    }

    this.terrainWindow.visible = mapHud;
    if (mapHud) {
      this.terrainWindow.show(terrainAt(this.data, this.state.map, this.cursor.tile));
      const { panelWidth: w, panelHeight: h } = this.terrainWindow;
      this.terrainWindow.position.set(onLeft ? SCREEN_W - w - SIDE_MARGIN : SIDE_MARGIN, SCREEN_H - h - SIDE_MARGIN);
    }
  }

  // -------------------------------------------------------------------------
  // Developer console
  // -------------------------------------------------------------------------

  /** A snapshot for end-to-end tests (?e2e): mode, phase, cursor, camera and units. */
  debugInfo(): Record<string, unknown> {
    return {
      mode: this.mode.kind,
      phase: this.state.phase,
      turn: this.state.turn,
      outcome: this.state.outcome,
      cursor: { ...this.cursor.tile },
      camera: { x: Math.round(this.camera.x), y: Math.round(this.camera.y) },
      units: this.state.units.map((u) => ({ id: u.id, name: u.name, faction: u.faction, pos: { ...u.pos }, hp: u.hp, hasActed: u.hasActed })),
    };
  }

  /** The battle as the ":" console sees it (see commands.ts). */
  consoleHandle(): BattleHandle {
    const idle = ["browse", "move-select", "map-menu", "objective", "stats"].includes(this.mode.kind);
    return {
      state: this.state,
      cursorUnitId: unitAt(this.state, this.cursor.tile)?.id ?? null,
      busy: idle ? null : this.state.phase !== "player" ? "Not now: wait for the player phase" : "Not now: finish the current action first",
      update: (state) => {
        this.state = state;
        this.syncUnits();
        this.redrawOverlay();
        if (state.outcome !== "ongoing") this.enterMode({ kind: "ended", outcome: state.outcome });
        else if (this.mode.kind !== "browse") this.enterMode(BROWSE);
      },
    };
  }

  // -------------------------------------------------------------------------
  // Touch / mouse
  // -------------------------------------------------------------------------

  /**
   * A tap at screen position (x, y). On the map it moves the cursor to the tile, and a tap
   * on the cursor's tile confirms (like A); in target selection the first tap on a target
   * shows the forecast and the second confirms. Menus: tapping an option chooses it, and
   * tapping outside cancels (like B). Elsewhere a tap counts as A.
   */
  tap(x: number, y: number): void {
    const mode = this.mode;
    const press = (b: Button) => {
      audio.play(inputSound(b));
      this.handleButton(b);
    };
    if ("menu" in mode) {
      const i = mode.menu.indexAt(x, y);
      if (i < 0) return press("b");
      mode.menu.select(i);
      return press("a");
    }
    const tile = this.tileAt(x, y);
    switch (mode.kind) {
      case "browse":
      case "move-select":
        if (!tile) return;
        if (samePos(tile, this.cursor.tile)) return press("a");
        audio.play("cursor");
        this.cursor.setTile(tile);
        if (mode.kind === "move-select") {
          const { unit, range, path } = mode.move;
          mode.move.path = extendPath(this.data, this.state, unit, range, path, tile);
          this.redrawOverlay();
        }
        return;
      case "target-select":
      case "staff-select":
      case "trade-select":
      case "pick": {
        const spots = mode.kind === "pick" ? mode.tiles : (mode.kind === "trade-select" ? mode.partners : mode.option.targets).map((u) => u.pos);
        const i = tile ? spots.findIndex((p) => samePos(p, tile)) : -1;
        if (i < 0) return;
        if (i === mode.index) return press("a");
        audio.play("cursor");
        mode.index = i;
        this.cursor.setTile(spots[i]!);
        if (mode.kind === "target-select") this.showForecast(mode);
        else if (mode.kind === "staff-select") this.showHealPreview(mode);
        else if (mode.kind === "pick") this.redrawOverlay();
        return;
      }
      case "stats":
        return press("b");
      case "transfer": {
        const hit = this.transferScreen.rowAt(x, y);
        audio.play(inputSound(hit ? "a" : "b"));
        return hit ? this.handleTransfer(mode, "a", hit) : this.handleTransfer(mode, "b");
      }
      case "objective":
      case "ended":
      case "playback":
        return press("a");
      default:
        return; // banners and enemy turns ignore taps
    }
  }

  /** Dragging scrolls the map (while browsing or choosing where to move). */
  drag(dx: number, dy: number): void {
    if (this.mode.kind !== "browse" && this.mode.kind !== "move-select") return;
    const { width, height } = this.state.map;
    const clamp = (v: number, view: number, mapPx: number) => (mapPx <= view ? Math.floor((mapPx - view) / 2) : Math.max(0, Math.min(mapPx - view, v)));
    this.cameraTarget = { x: clamp(this.cameraTarget.x - dx, SCREEN_W, width * TILE), y: clamp(this.cameraTarget.y - dy, SCREEN_H, height * TILE) };
    this.camera = { ...this.cameraTarget };
    this.panned = true;
  }

  /** The map tile under screen position (x, y), if any. */
  private tileAt(x: number, y: number): Pos | null {
    const tx = Math.floor((x + this.camera.x) / TILE);
    const ty = Math.floor((y + this.camera.y) / TILE);
    return tx >= 0 && ty >= 0 && tx < this.state.map.width && ty < this.state.map.height ? { x: tx, y: ty } : null;
  }

  // -------------------------------------------------------------------------
  // Cursor & camera
  // -------------------------------------------------------------------------

  private moveCursor(d: Pos): void {
    const { width, height } = this.state.map;
    const x = Math.max(0, Math.min(width - 1, this.cursor.tile.x + d.x));
    const y = Math.max(0, Math.min(height - 1, this.cursor.tile.y + d.y));
    this.cursor.setTile({ x, y });
  }

  private focusFirstReadyUnit(instant: boolean): void {
    const ready = this.state.units.filter((u) => u.faction === "player" && !u.hasActed);
    const unit = ready.find((u) => u.isLord) ?? ready[0];
    if (unit) this.cursor.setTile(unit.pos, instant);
    if (instant) {
      this.cameraTarget = this.computeCameraTarget(this.cameraTarget);
      this.camera = { ...this.cameraTarget };
    }
  }

  private cycleReadyUnit(): void {
    const ready = this.state.units.filter((u) => u.faction === "player" && !u.hasActed);
    if (ready.length === 0) return;
    const current = unitAt(this.state, this.cursor.tile);
    const idx = current ? ready.findIndex((u) => u.id === current.id) : -1;
    this.cursor.setTile(ready[(idx + 1) % ready.length]!.pos);
  }

  private cursorScreenX(): number {
    return this.cursor.tile.x * TILE - this.camera.x;
  }

  private computeCameraTarget(prev: { x: number; y: number }): { x: number; y: number } {
    const margin = CAMERA_MARGIN_TILES * TILE;
    const axis = (cursorPx: number, cam: number, view: number, mapPx: number) => {
      if (mapPx <= view) return Math.floor((mapPx - view) / 2);
      let c = cam;
      if (cursorPx - c < margin) c = cursorPx - margin;
      if (cursorPx + TILE - c > view - margin) c = cursorPx + TILE - view + margin;
      return Math.max(0, Math.min(mapPx - view, c));
    };
    const { width, height } = this.state.map;
    return {
      x: axis(this.cursor.tile.x * TILE, prev.x, SCREEN_W, width * TILE),
      y: axis(this.cursor.tile.y * TILE, prev.y, SCREEN_H, height * TILE),
    };
  }

  private updateCamera(dtMs: number): void {
    if (this.panned && this.mode.kind !== "browse" && this.mode.kind !== "move-select") this.panned = false;
    if (!this.panned) this.cameraTarget = this.computeCameraTarget(this.cameraTarget);
    const step = CAMERA_PX_PER_MS * dtMs;
    const approach = (c: number, t: number) => (Math.abs(t - c) <= step ? t : c + Math.sign(t - c) * step);
    this.camera = { x: approach(this.camera.x, this.cameraTarget.x), y: approach(this.camera.y, this.cameraTarget.y) };
    this.world.position.set(-Math.round(this.camera.x), -Math.round(this.camera.y));
  }
}

function inputSound(b: Button): Sfx {
  if (b === "a" || b === "start") return "select";
  if (b === "b") return "cancel";
  return "cursor";
}
