// The map screen: renders the battle and turns player input into engine actions.
//
// Moves are tentative until an action is chosen: the sprite moves on screen, but
// the engine only sees one action (wait/attack, path included), so cancelling
// never needs to undo engine state. Engine events are then played back as
// animations before the scene syncs to the new state.

import { Container } from "pixi.js";
import type { Action } from "../engine/actions";
import { decideAction } from "../engine/ai";
import { dropTiles, rescueTargets } from "../engine/carry";
import { keySlots, openableFrom, picksLocks, talksFrom, villageAt } from "../engine/field";
import { canPromote } from "../engine/promotion";
import { canSee } from "../engine/vision";
import { armedAt, SIEGE_SLOT, weaponChoices } from "../engine/siege";
import { canSeize, describeObjective } from "../engine/objectives";
import { forecast, statusHitRate } from "../engine/combat";
import { areAllied, getClass, getUnit, manhattan, posKey, samePos, terrainAt, unitAt } from "../engine/grid";
import {
  canWield,
  equippedWeapon,
  getItem,
  isConsumable,
  MAX_INVENTORY,
  tilesInRange,
  usableStaffSlots,
  weaponReaches,
} from "../engine/items";
import { computeMoveRange, extendPath, shortestPath } from "../engine/movement";
import { apply, canSupply, CONVOY_SIZE, isPhaseComplete } from "../engine/reducer";
import { unitThreat } from "../engine/threat";
import type { Faction, GameData, GameState, ItemStack, Pos, StaffDef, UnitState, WeaponDef } from "../engine/types";
import { chapterNumber } from "../content/campaign";
import type { GameContent } from "../content/load";
import { MoveAlong } from "./animations";
import { audio } from "./audio";
import { isTrack, type Track } from "./songs";
import type { BattleHandle } from "./commands";
import { HOLD_B_FACTOR, SPEED_FACTOR, type AnimationSpeed } from "./settings";
import { Cursor } from "./cursor";
import { CombatPanel, EndScreen, ForecastWindow, ObjectivePanel, PhaseBanner, TerrainInfoWindow, UnitInfoWindow } from "./hud";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { ExpPanel, HealPreview, LevelUpWindow, Toast } from "./progressUi";
import { StatScreen } from "./statScreen";
import { PALETTE, SCREEN_H, SCREEN_W } from "./theme";
import { TransferSession } from "./transfer";
import { TransferScreen } from "./transferScreen";
import { Menu } from "./ui";
import { Camera } from "./battle/camera";
import { MapView, type Highlights } from "./battle/mapView";
import {
  AI_FOCUS_MS,
  AI_GAP_MS,
  BANNER_MS,
  BROWSE,
  DIRS,
  inputSound,
  onMap,
  SIDE_MARGIN,
  TITLE_MS,
  WATCHING,
  type Mode,
  type PendingMove,
  type TargetOption,
} from "./battle/modes";
import { eventAnimations } from "./battle/playback";
import { HintPanel } from "./battle/hint";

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

export class BattleScene implements Scene {
  readonly root = new Container();
  readonly ownsSounds = true;

  private readonly cursor = new Cursor();
  private readonly map: MapView;
  private readonly camera: Camera;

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
  private readonly hint = new HintPanel();
  /** Hint triggers already shown in this battle. */
  private readonly shownHints = new Set<string>();

  private readonly data: GameData;
  private state: GameState;
  private mode: Mode = BROWSE;
  private showThreat = false;

  constructor(
    private readonly content: GameContent,
    private readonly chapterId: string,
    initial: GameState,
    private readonly callbacks: BattleCallbacks,
  ) {
    this.data = content.data;
    this.state = initial;
    this.map = new MapView(this.data, this.cursor);
    this.camera = new Camera(this.map);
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
      this.hint,
      this.endScreen,
    );
    this.root.addChild(this.map, this.hud);
    this.startBattle();
  }

  private get chapter() {
    return this.content.chapters[this.chapterId]!;
  }

  update(dtMs: number, buttons: readonly Button[], held: (b: Button) => boolean): void {
    if (buttons.length > 0) this.hint.hide();
    for (const button of buttons) {
      if (!WATCHING.has(this.mode.kind) && this.mode.kind !== "ended") audio.play(inputSound(button));
      this.handleButton(button);
    }
    // Animations and enemy turns run faster with the speed setting, and while B is held.
    const watching = WATCHING.has(this.mode.kind);
    const speed = watching ? SPEED_FACTOR[this.callbacks.speed()] * (held("b") ? HOLD_B_FACTOR : 1) : 1;
    this.tick(dtMs * speed);

    this.cursor.update(dtMs);
    this.map.animate(dtMs);
    this.camera.follow(this.cursor.tile, this.state.map, dtMs, onMap(this.mode));
    this.updateHud();
  }

  private startBattle(): void {
    this.showThreat = false;
    this.map.reset(this.state);
    this.focusFirstReadyUnit(true);
    this.enterMode({ kind: "title", remaining: TITLE_MS });
    audio.music(this.phaseMusic(this.state.phase));
  }

  // -------------------------------------------------------------------------
  // Mode handling
  // -------------------------------------------------------------------------

  /** Shows the chapter's tip for `on`, once per battle. */
  private showHint(on: "start" | "move" | "target" | "enemy-phase"): void {
    if (this.shownHints.has(on)) return;
    const hint = this.chapter.hints.find((h) => h.on === on);
    if (!hint) return;
    this.shownHints.add(on);
    // Keep the tip clear of the cursor (and the unit it's about).
    this.hint.show(hint.text, this.camera.screenY(this.cursor.tile) < 0.5);
  }

  private enterMode(mode: Mode): void {
    const previousMenu = this.menuOf(this.mode);
    if (previousMenu && previousMenu !== this.menuOf(mode)) previousMenu.destroy({ children: true });
    this.mode = mode;

    const cursorModes: readonly Mode["kind"][] = ["browse", "move-select", "target-select", "staff-select", "trade-select", "pick"];
    this.cursor.visible = cursorModes.includes(mode.kind);
    this.banner.hide();
    if (mode.kind === "banner") this.banner.show(mode.phase, this.state.turn);
    if (mode.kind === "title") this.banner.showText(this.chapter.title, `Chapter ${chapterNumber(this.content, this.chapterId)}`, PALETTE.panelFill);
    if (mode.kind === "browse" && this.state.phase === "player") this.showHint("start");
    if (mode.kind === "move-select") this.showHint("move");
    if (mode.kind === "target-select") this.showHint("target");
    if (mode.kind === "ai" && this.state.phase === "enemy") this.showHint("enemy-phase");
    if (mode.kind === "ended") this.hint.hide();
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
      const onLeft = this.camera.onLeft(this.cursor.tile);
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
    if (dir) this.camera.panned = false;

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
          this.map.placeSprite(mode.move.unit.id, mode.move.unit.pos);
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
    const unseen = !canSee(this.map.seen, unit.pos) && !canSee(this.map.seen, end) && action.type !== "attack";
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

    const sprite = this.map.sprites.get(move.unit.id);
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
      const targets = hostiles.filter((h) => weaponReaches(weapon, from, h.pos) && canSee(this.map.seen, h.pos));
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
      (u) => !areAllied(u.faction, move.unit.faction) && !u.sleep && canSee(this.map.seen, u.pos),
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
    this.map.placeSprite(move.unit.id, this.destination(move));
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
      this.map.syncUnits(this.state);
      const ended = result.events.find((e) => e.type === "battle-ended");
      const phase = result.events.find((e) => e.type === "phase-started");
      if (ended) this.enterMode({ kind: "ended", outcome: ended.outcome });
      else if (phase) this.startPhase(phase.phase);
      else then();
    };

    const anims = eventAnimations(
      {
        data: this.data,
        state: this.state,
        before,
        sprites: this.map.sprites,
        fxLayer: this.map.fxLayer,
        hud: this.hud,
        combatPanel: this.combatPanel,
        expPanel: this.expPanel,
        levelUpWindow: this.levelUpWindow,
        toast: this.toast,
        screenY: (p) => this.camera.screenY(p),
        moveCursor: (p) => this.cursor.setTile(p),
        redrawTerrain: () => this.map.drawTerrain(this.state),
      },
      result.events,
      alreadyMoved,
    );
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

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  /** The unit on `p`, unless it is an enemy hidden by fog. */
  private visibleUnitAt(p: Pos): UnitState | undefined {
    return this.map.visibleUnitAt(this.state, p);
  }

  /** Highlights for the current mode: ranges, danger zone, targets and the move path. */
  private redrawOverlay(): void {
    const mode = this.mode;
    const h: { -readonly [K in keyof Highlights]: Highlights[K] } = {};
    if (this.showThreat && onMap(mode)) {
      const danger = new Set<string>();
      for (const enemy of this.state.units.filter((u) => u.faction === "enemy" && canSee(this.map.seen, u.pos))) {
        const t = unitThreat(this.data, this.state, enemy);
        for (const key of [...t.move, ...t.attack]) danger.add(key);
      }
      h.danger = danger;
    }
    if (mode.kind === "browse") h.threat = mode.inspect;
    if (mode.kind === "move-select") {
      h.threat = mode.move.threat;
      h.path = mode.move.path;
    }
    if (mode.kind === "target-select") {
      const item = this.weaponFor(mode.move, mode.option.slot);
      h.tiles = { at: tilesInRange(this.state.map, this.destination(mode.move), item.range), color: PALETTE.attackRange };
    }
    if (mode.kind === "pick") h.tiles = { at: mode.tiles, color: PALETTE.crit };
    if (mode.kind === "staff-select") {
      const staff = getItem(this.data, mode.move.unit.inventory[mode.option.slot]!.itemId) as StaffDef;
      h.tiles = { at: tilesInRange(this.state.map, this.destination(mode.move), staff.range), color: PALETTE.staffRange };
    }
    this.map.highlight(h);
  }

  private showForecast(mode: Extract<Mode, { kind: "target-select" }>): void {
    const target = mode.option.targets[mode.index]!;
    const attacker = armedAt(this.data, this.state.map, mode.move.unit, this.destination(mode.move), mode.option.slot);
    this.forecastWindow.show(forecast(this.data, this.state, attacker, target), attacker, target);
    const targetOnLeft = this.camera.onLeft(target.pos, true);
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
    const targetOnLeft = this.camera.onLeft(target.pos, true);
    this.healPreview.position.set(targetOnLeft ? SCREEN_W - this.healPreview.panelWidth - SIDE_MARGIN : SIDE_MARGIN, SIDE_MARGIN);
  }

  private updateHud(): void {
    const mode = this.mode;
    const mapHud = mode.kind === "browse" || mode.kind === "move-select";
    const onLeft = this.camera.onLeft(this.cursor.tile);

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

  /** The battle as it stands (for saving: tentative moves are not part of it yet). */
  get currentState(): GameState {
    return this.state;
  }

  /** A snapshot for end-to-end tests (?e2e): mode, phase, cursor, camera and units. */
  debugInfo(): Record<string, unknown> {
    return {
      mode: this.mode.kind,
      phase: this.state.phase,
      turn: this.state.turn,
      outcome: this.state.outcome,
      hint: this.hint.current,
      cursor: { ...this.cursor.tile },
      camera: { x: Math.round(this.camera.pos.x), y: Math.round(this.camera.pos.y) },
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
        this.map.syncUnits(this.state);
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
    this.hint.hide();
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
    const tile = this.camera.tileAt(x, y, this.state.map);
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
    this.camera.pan(dx, dy, this.state.map);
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
    if (instant) this.camera.snap(this.cursor.tile, this.state.map);
  }

  private cycleReadyUnit(): void {
    const ready = this.state.units.filter((u) => u.faction === "player" && !u.hasActed);
    if (ready.length === 0) return;
    const current = unitAt(this.state, this.cursor.tile);
    const idx = current ? ready.findIndex((u) => u.id === current.id) : -1;
    this.cursor.setTile(ready[(idx + 1) % ready.length]!.pos);
  }

}

