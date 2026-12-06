// The map screen: renders the battle and turns player input into engine actions.
// Helpers in battle/: the windows (battleHud), the unit's action menu (unitActions), its
// items (itemMenus), the enemy phase (enemyTurn) and the playback of events (playback).
//
// Moves are tentative until an action is chosen: the sprite moves on screen, but
// the engine only sees one action (wait/attack, path included), so cancelling
// never needs to undo engine state. Engine events are then played back as
// animations before the scene syncs to the new state.

import { Container } from "pixi.js";
import type { Action } from "../engine/actions";
import { canSee } from "../engine/vision";
import { describeObjective, stormTurn, tideTurn } from "../engine/objectives";
import { getUnit, posKey, samePos, unitAt } from "../engine/grid";
import { getItem, tilesInRange } from "../engine/items";
import { computeMoveRange, extendPath, shortestPath } from "../engine/movement";
import { apply, isPhaseComplete } from "../engine/reducer";
import { unitThreat, type Threat } from "../engine/threat";
import type { Faction, GameData, GameState, Pos, StaffDef, UnitState } from "../engine/types";
import { chapterTag } from "../content/campaign";
import type { GameContent } from "../content/load";
import { MoveAlong } from "./animations";
import { audio, type Ambience } from "./audio";
import { ambienceFor } from "./battle/ambience";
import { isTrack, type Track } from "./songs";
import type { BattleHandle } from "./commands";
import { HOLD_B_FACTOR, SPEED_FACTOR, type AnimationSpeed, type BattleScenes } from "./settings";
import { Cursor } from "./cursor";
import type { Button } from "./input";
import type { Scene } from "./scene";
import { t, type StringKey } from "./strings";
import { PALETTE } from "./theme";
import { Menu } from "./ui";
import { Camera } from "./battle/camera";
import type { Weather } from "./battle/mapEffects";
import { MapView, type Highlights } from "./battle/mapView";
import { BANNER_MS, BROWSE, destination, DIRS, inputSound, onMap, REWIND_TURNS, TITLE_MS, WATCHING, type MapMenuChoice, type Mode, type PendingMove } from "./battle/modes";
import { eventAnimations } from "./battle/playback";
import { weaponFor } from "./battle/options";
import { ItemMenus } from "./battle/itemMenus";
import { BattleHud } from "./battle/battleHud";
import { appendLog, logLines, LogPanel } from "./battle/battleLog";
import { UnitActions } from "./battle/unitActions";
import { tickEnemyTurn, type EnemyTurnHost } from "./battle/enemyTurn";
import { adviceFor, adviceText } from "./battle/advice";
import { newTacticianMemory } from "../engine/tactician";
import { daylightTurn } from "../engine/terrainFx";
import { foresee, type Foresight } from "../engine/foresight";

/** The map menu's options by name in the strings table. */
const MAP_MENU_NAMES: Readonly<Record<MapMenuChoice, StringKey>> = {
  objective: "mapMenu.objective",
  log: "mapMenu.log",
  advice: "mapMenu.advice",
  restart: "mapMenu.restart",
  quit: "mapMenu.quit",
  rewind: "mapMenu.rewind",
  suspend: "mapMenu.suspend",
  options: "mapMenu.options",
  "end-turn": "mapMenu.endTurn",
};

export type BattleCallbacks = {
  /** Current animation speed setting. */
  readonly speed: () => AnimationSpeed;
  /** Options → Battle scenes: which fights show on the battle screen. */
  readonly battleScenes: () => BattleScenes;
  /** Open the Options screen (on top of the battle). */
  readonly onOptions: () => void;
  /** The battle was won; `final` is the state at the end. */
  readonly onVictory: (final: GameState) => void;
  /** The battle was lost (after the Game Over screen). */
  readonly onDefeat: () => void;
  /** The player chose Suspend; null when suspending is not available. */
  readonly onSuspend: ((state: GameState) => void) | null;
  /** Ironman (a challenge rule): no Rewind, and a lost chapter ends the campaign. */
  readonly ironman?: boolean;
  /** Snow on the map (the chapter's weather; none on a Proving Ground). */
  readonly weather?: Weather | null;
  /** The chapter's own sound under the music (none on a Proving Ground). */
  readonly ambience?: Ambience | null;
  /** The battle's name, in place of the chapter's (the Trials: "Floor 3", over "The Trials"). */
  readonly heading?: { readonly title: string; readonly over: string };
  /**
   * A puzzle (4.3): the enemies' coming moves are shown (foresight), Advice is off, and the
   * map menu offers Restart and Quit (back to the list; B does the same on Game Over).
   */
  readonly puzzle?: { readonly onRestart: () => void; readonly onQuit: () => void };
};

export class BattleScene implements Scene {
  readonly root = new Container();
  readonly ownsSounds = true;

  private readonly cursor = new Cursor();
  private readonly map: MapView;
  private readonly camera: Camera;

  private readonly hud: BattleHud;
  /** Hint triggers already shown in this battle. */
  private readonly shownHints = new Set<string>();

  private readonly data: GameData;
  /** The Item, Trade and Supply menus (battle/itemMenus.ts). */
  private readonly items: ItemMenus;
  /** The action, weapon and staff menus after a move (battle/unitActions.ts). */
  private readonly actions: UnitActions;
  /** What the helpers in battle/ need from the scene; also drives the enemy phase (battle/enemyTurn.ts). */
  private readonly host: EnemyTurnHost & { afterPlayerAction(): void; showInfo(text: string, tag: string): void };
  private state: GameState;
  /** Casual mode: the battle at the start of recent player phases, oldest first (for Rewind). */
  private turnStarts: GameState[] = [];
  private mode: Mode = BROWSE;
  private showThreat = false;
  /** Units whose ranges stay marked on the map (A on a unit that can't be moved toggles it; B clears all). */
  private marked: string[] = [];
  /** What happened in this battle, latest last (map menu → Log). */
  private log: string[] = [];
  /** Foresight (puzzles): the last one worked out, for which situation, and on what state. */
  private foresight: Foresight | null = null;
  private foresightKey = "";
  private foresightBase: GameState | null = null;
  private foresightState: GameState | null = null;
  /** What the tactician remembers in this battle (map menu → Advice). */
  private readonly tactician = newTacticianMemory();

  constructor(
    private readonly content: GameContent,
    private readonly chapterId: string,
    initial: GameState,
    private readonly callbacks: BattleCallbacks,
    /** A skirmish on this chapter's map: no chapter tips, and a defeat goes back to the world map. */
    private readonly skirmish = false,
  ) {
    this.data = content.data;
    this.state = initial;
    this.map = new MapView(this.data, this.cursor);
    this.camera = new Camera(this.map);
    this.hud = new BattleHud(this.data, this.camera);
    this.root.addChild(this.map, this.hud);
    const host = (this.host = {
      data: this.data,
      state: () => this.state,
      map: this.map,
      cursor: this.cursor,
      enterMode: (m: Mode) => this.enterMode(m),
      perform: (action: Action, moved: string | null, then: () => void) => this.perform(action, moved, then),
      afterPlayerAction: () => this.afterPlayerAction(),
      showInfo: (text: string, tag: string) => this.hud.hint.show(text, this.camera.screenY(this.cursor.tile) < 0.5, tag),
    });
    this.items = new ItemMenus({ ...host, transferScreen: this.hud.transferScreen, openActionMenu: (m) => this.actions.openActionMenu(m) });
    this.actions = new UnitActions({ ...host, items: this.items });
    this.startBattle();
  }

  private get chapter() {
    return this.content.chapters[this.chapterId]!;
  }

  /** The chapter's par in turns, shown with the turn; none in a skirmish (no rank). */
  private get par(): number | null {
    return this.skirmish ? null : this.chapter.par;
  }

  update(dtMs: number, buttons: readonly Button[], held: (b: Button) => boolean): void {
    if (buttons.length > 0 && this.mode.kind !== "advice") this.hud.hint.hide();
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
    this.hud.showCursorInfo(this.state, this.mode, this.cursor.tile, this.visibleUnitAt(this.cursor.tile), this.par);
  }

  private startBattle(): void {
    this.rememberTurnStart();
    this.showThreat = false;
    this.marked = [];
    this.map.reset(this.state, this.callbacks.weather ?? null);
    this.focusFirstReadyUnit(true);
    this.enterMode({ kind: "title", remaining: TITLE_MS });
    audio.music(this.phaseMusic(this.state.phase));
    this.updateAmbience();
  }

  // -------------------------------------------------------------------------
  // Mode handling
  // -------------------------------------------------------------------------

  /** Shows the chapter's tip for `on`, once per battle. */
  private showHint(on: "start" | "move" | "target" | "enemy-phase"): void {
    if (this.skirmish || this.shownHints.has(on)) return;
    const hint = this.chapter.hints.find((h) => h.on === on);
    if (!hint) return;
    this.shownHints.add(on);
    // Keep the tip clear of the cursor (and the unit it's about).
    this.hud.hint.show(hint.text, this.camera.screenY(this.cursor.tile) < 0.5);
  }

  private enterMode(mode: Mode): void {
    const previousMenu = this.menuOf(this.mode);
    if (previousMenu && previousMenu !== this.menuOf(mode)) previousMenu.destroy({ children: true });
    if (this.mode.kind === "advice") this.hud.hint.hide();
    this.mode = mode;

    const cursorModes: readonly Mode["kind"][] = ["browse", "move-select", "target-select", "staff-select", "trade-select", "pick", "advice"];
    this.cursor.visible = cursorModes.includes(mode.kind);
    const hud = this.hud;
    hud.banner.hide();
    if (mode.kind === "banner") hud.banner.show(mode.phase, this.state.turn);
    if (mode.kind === "title") {
      const heading = this.callbacks.heading;
      const over = heading?.over ?? (this.skirmish ? t("battle.skirmish") : t("battle.chapter", { tag: chapterTag(this.content, this.chapterId) }));
      hud.banner.showText(heading?.title ?? this.chapter.title, over, PALETTE.panelFill);
    }
    if (mode.kind === "browse" && this.state.phase === "player") this.showHint("start");
    if (mode.kind === "move-select") this.showHint("move");
    if (mode.kind === "target-select") this.showHint("target");
    if (mode.kind === "ai" && this.state.phase === "enemy") this.showHint("enemy-phase");
    if (mode.kind === "ended") hud.hint.hide();
    if (mode.kind === "advice") hud.hint.show(mode.text, this.camera.screenY(this.cursor.tile) < 0.5, t("advice.tag"));
    hud.endScreen.visible = mode.kind === "ended";
    if (mode.kind === "ended") {
      hud.endScreen.show(mode.outcome, this.endHint(mode.outcome));
      audio.music(null);
      audio.play(mode.outcome === "victory" ? "victory" : "defeat");
    }
    hud.objectivePanel.visible = mode.kind === "objective";
    if (mode.kind === "objective") {
      const tide = tideTurn(this.state);
      const storm = stormTurn(this.state);
      const daylight = daylightTurn(this.state);
      const note = [
        tide ? t(tide.rising ? "battle.tideIn" : "battle.tideOut", { turn: tide.turn }) : "",
        storm ? t(storm.blowing ? "battle.stormOn" : "battle.calmOn", { turn: storm.turn }) : "",
        daylight ? t(daylight.night ? "battle.nightOn" : "battle.dayOn", { turn: daylight.turn }) : "",
        this.state.fire ? t("battle.fireNote") : "",
      ]
        .filter(Boolean)
        .join(", ");
      const title = this.callbacks.heading ? `${this.callbacks.heading.over}: ${this.callbacks.heading.title}` : this.skirmish ? t("battle.skirmishTitle", { title: this.chapter.title }) : this.chapter.title;
      hud.objectivePanel.show(title, describeObjective(this.state), this.state.turn, note, this.par);
    }
    hud.logPanel.visible = mode.kind === "log";
    if (mode.kind === "log") hud.logPanel.show(this.log, mode.scroll);
    hud.statScreen.visible = mode.kind === "stats";
    if (mode.kind === "stats") hud.statScreen.show(this.data, getUnit(this.state, mode.unitIds[mode.index]!)!);
    hud.forecastWindow.visible = mode.kind === "target-select";
    if (mode.kind === "target-select") hud.showForecast(this.state, mode);
    hud.healPreview.visible = mode.kind === "staff-select";
    if (mode.kind === "staff-select") hud.showHealPreview(mode);
    if (mode.kind === "transfer") this.items.renderTransfer(mode);
    else hud.transferScreen.hide();

    const menu = this.menuOf(mode);
    if (menu) hud.placeMenu(menu, this.cursor.tile);

    this.redrawOverlay();
  }

  private menuOf(mode: Mode): Menu | null {
    switch (mode.kind) {
      case "action-menu":
      case "weapon-menu":
      case "staff-menu":
      case "item-menu":
      case "item-action":
      case "shop-menu":
      case "promote-menu":
      case "map-menu":
      case "rewind-menu":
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
        else if (button === "a") this.browseConfirm();
        else if (button === "b" && this.marked.length > 0) {
          this.marked = [];
          this.redrawOverlay();
        }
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
        else if (button === "a") this.actions.choose(mode.move, mode.actions[mode.menu.selectedIndex]!);
        else if (button === "b" && !mode.move.locked) {
          // Undo the tentative move.
          this.map.placeSprite(mode.move.unit.id, mode.move.unit.pos);
          this.cursor.setTile(destination(mode.move));
          this.enterMode({ kind: "move-select", move: mode.move });
        }
        return;

      case "weapon-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "a") this.actions.selectTarget(mode.move, mode.options[mode.menu.selectedIndex]!, true);
        else if (button === "b") this.actions.openActionMenu(mode.move);
        return;

      case "target-select":
        if (dir) {
          const n = mode.option.targets.length;
          mode.index = (mode.index + (dir.x + dir.y > 0 ? 1 : -1) + n) % n;
          this.cursor.setTile(mode.option.targets[mode.index]!.pos);
          this.hud.showForecast(this.state, mode);
        } else if (button === "a") {
          const target = mode.option.targets[mode.index]!;
          const { unit, path } = mode.move;
          this.cursor.setTile(destination(mode.move));
          this.actions.attacked(target.id);
          this.perform(
            { type: "attack", unitId: unit.id, path, weaponSlot: mode.option.slot, targetId: target.id },
            unit.id,
            () => this.afterPlayerAction(),
          );
        } else if (button === "b") {
          this.cursor.setTile(destination(mode.move));
          if (mode.viaWeaponMenu) this.actions.openWeaponMenu(mode.move);
          else this.actions.openActionMenu(mode.move);
        }
        return;

      case "staff-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "a") this.actions.selectStaffTarget(mode.move, mode.options[mode.menu.selectedIndex]!, true);
        else if (button === "b") this.actions.openActionMenu(mode.move);
        return;

      case "staff-select":
        if (dir) {
          const n = mode.option.targets.length;
          mode.index = (mode.index + (dir.x + dir.y > 0 ? 1 : -1) + n) % n;
          this.cursor.setTile(mode.option.targets[mode.index]!.pos);
          this.hud.showHealPreview(mode);
        } else if (button === "a") {
          const target = mode.option.targets[mode.index]!;
          const { unit, path } = mode.move;
          this.cursor.setTile(destination(mode.move));
          this.perform({ type: "staff", unitId: unit.id, path, slot: mode.option.slot, targetId: target.id }, unit.id, () =>
            this.afterPlayerAction(),
          );
        } else if (button === "b") {
          this.cursor.setTile(destination(mode.move));
          if (mode.viaStaffMenu) this.actions.openStaffMenu(mode.move);
          else this.actions.openActionMenu(mode.move);
        }
        return;

      case "item-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "a") this.items.openItemActions(mode.move, mode.menu.selectedIndex);
        else if (button === "b") this.actions.openActionMenu(mode.move);
        return;

      case "item-action":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "a" && mode.enabled[mode.menu.selectedIndex]) this.items.chooseItemAction(mode);
        else if (button === "b") this.items.openItemMenu(mode.move);
        return;

      case "promote-menu":
        this.items.handlePromoteMenu(mode, button);
        return;

      case "shop-menu":
        this.items.handleShop(mode, button);
        return;

      case "trade-select":
        if (dir) {
          const n = mode.partners.length;
          mode.index = (mode.index + (dir.x + dir.y > 0 ? 1 : -1) + n) % n;
          this.cursor.setTile(mode.partners[mode.index]!.pos);
        } else if (button === "a") this.items.openTrade(mode.move, mode.partners[mode.index]!);
        else if (button === "b") {
          this.cursor.setTile(destination(mode.move));
          this.actions.openActionMenu(mode.move);
        }
        return;

      case "transfer":
        this.items.handleTransfer(mode, button);
        return;

      case "pick":
        if (dir) {
          const n = mode.tiles.length;
          mode.index = (mode.index + (dir.x + dir.y > 0 ? 1 : -1) + n) % n;
          this.cursor.setTile(mode.tiles[mode.index]!);
          this.redrawOverlay();
        } else if (button === "a") {
          const tile = mode.tiles[mode.index]!;
          this.cursor.setTile(destination(mode.move));
          mode.onPick(tile);
        } else if (button === "b") {
          this.cursor.setTile(destination(mode.move));
          this.actions.openActionMenu(mode.move);
        }
        return;

      case "map-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "b") this.enterMode(BROWSE);
        else if (button === "a") {
          const choice = mode.choices[mode.menu.selectedIndex];
          if (choice === "end-turn") this.perform({ type: "end-phase" }, null, () => {});
          else if (choice === "objective") this.enterMode({ kind: "objective" });
          else if (choice === "log") this.enterMode({ kind: "log", scroll: 0 });
          else if (choice === "advice") this.openAdvice(null);
          else if (choice === "restart") this.callbacks.puzzle?.onRestart();
          else if (choice === "quit") this.callbacks.puzzle?.onQuit();
          else if (choice === "suspend") this.callbacks.onSuspend?.(this.state);
          else if (choice === "options") this.callbacks.onOptions();
          else if (choice === "rewind") this.openRewindMenu();
        }
        return;

      case "advice":
        if (button === "a") this.perform(mode.advice.action, null, () => this.afterPlayerAction());
        else if (button === "b") this.enterMode(BROWSE);
        else if (button === "l") this.openAdvice(mode.unitId);
        return;

      case "rewind-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "b") this.openMapMenu();
        else if (button === "a") this.rewindTo(mode.targets[mode.menu.selectedIndex]!);
        return;

      case "objective":
        if (button === "a" || button === "b") this.openMapMenu();
        return;

      case "log":
        if (button === "up" || button === "down") {
          const scroll = Math.max(0, Math.min(LogPanel.maxScroll(this.log), mode.scroll + (button === "up" ? 1 : -1)));
          this.enterMode({ kind: "log", scroll });
        } else if (button === "a" || button === "b") this.openMapMenu();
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
        } else if (button === "b" && mode.outcome === "defeat") this.callbacks.puzzle?.onQuit();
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
        tickEnemyTurn(this.host, mode, dtMs);
        return;

      default:
        return;
    }
  }

  private browseConfirm(): void {
    const unit = this.visibleUnitAt(this.cursor.tile);
    if (!unit) {
      this.openMapMenu();
    } else if (unit.faction === "player" && this.state.phase === "player" && !unit.hasActed) {
      const range = computeMoveRange(this.data, this.state, unit, unit.hasMoved ? 0 : undefined);
      const threat = unitThreat(this.data, this.state, unit, range);
      this.enterMode({ kind: "move-select", move: { unit, range, threat, path: [unit.pos], locked: unit.hasMoved } });
    } else {
      // Mark (or unmark) any other unit's movement and attack range; several can be marked.
      this.marked = this.marked.includes(unit.id) ? this.marked.filter((id) => id !== unit.id) : [...this.marked, unit.id];
      this.redrawOverlay();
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
    if (path.length === 1 || !sprite) this.actions.openActionMenu(move);
    else this.enterMode({ kind: "playback", anims: [new MoveAlong(sprite, path)], then: () => this.actions.openActionMenu(move) });
  }


  private openMapMenu(): void {
    const rewind: MapMenuChoice[] = this.rewindTargets().length > 0 ? ["rewind"] : [];
    const suspend: MapMenuChoice[] = this.callbacks.onSuspend ? ["suspend"] : [];
    const advice: MapMenuChoice[] = this.readyUnits().length > 0 && !this.callbacks.puzzle ? ["advice"] : [];
    const restart: MapMenuChoice[] = this.callbacks.puzzle ? ["restart", "quit"] : [];
    const choices: MapMenuChoice[] = ["objective", "log", ...advice, ...restart, ...rewind, ...suspend, "options", "end-turn"];
    this.enterMode({ kind: "map-menu", menu: new Menu(choices.map((c) => t(MAP_MENU_NAMES[c]))), choices });
  }

  /** Player units that can still act this phase. */
  private readyUnits(): UnitState[] {
    return this.state.phase === "player" && this.state.outcome === "ongoing" ? this.state.units.filter((u) => u.faction === "player" && !u.hasActed) : [];
  }

  /**
   * The tactician's advice: for the ready unit under the cursor, or (with `after`, from the
   * advice for that unit) the next ready unit.
   */
  private openAdvice(after: string | null): void {
    const ready = this.readyUnits();
    if (ready.length === 0) return this.enterMode(BROWSE);
    const under = unitAt(this.state, this.cursor.tile);
    const i = after ? ready.findIndex((u) => u.id === after) : -1;
    const unit = after ? ready[(i + 1) % ready.length]! : ready.find((u) => u.id === under?.id) ?? ready.find((u) => u.isLord) ?? ready[0]!;
    const advice = adviceFor(this.data, this.state, this.map.seen, unit.id, this.tactician);
    this.cursor.setTile(unit.pos);
    this.enterMode({ kind: "advice", unitId: unit.id, advice, text: adviceText(this.state, unit.id, advice) });
  }

  // -------------------------------------------------------------------------
  // Rewind (Casual mode)
  // -------------------------------------------------------------------------

  /** Casual mode: remembers the battle as this player phase starts (or as a battle is resumed). */
  private rememberTurnStart(): void {
    if (!this.state.casual || this.state.phase !== "player") return;
    this.turnStarts = [...this.turnStarts.slice(-(REWIND_TURNS - 1)), this.state];
  }

  /** Player-phase starts the battle can go back to, the latest first; not the moment it is in now. */
  private rewindTargets(): GameState[] {
    if (!this.state.casual || this.callbacks.ironman || this.state.phase !== "player" || this.state.outcome !== "ongoing") return [];
    return this.turnStarts.filter((s) => s !== this.state).reverse();
  }

  private openRewindMenu(): void {
    const targets = this.rewindTargets();
    const latest = this.turnStarts.at(-1);
    const labels = targets.map((s) => t(s === latest ? "battle.startOfTurn" : "battle.turn", { turn: s.turn }));
    this.enterMode({ kind: "rewind-menu", menu: new Menu(labels), targets });
  }

  /** Puts the battle back as it was at `target` (a remembered player-phase start). */
  private rewindTo(target: GameState): void {
    this.turnStarts = this.turnStarts.slice(0, this.turnStarts.indexOf(target) + 1);
    this.state = target;
    this.showThreat = false;
    this.map.reset(this.state, this.callbacks.weather ?? null);
    this.focusFirstReadyUnit(true);
    audio.play("phase");
    this.enterMode(BROWSE);
  }

  /** Opens the stat screen for the unit under the cursor, cycling through its faction. */
  private openStats(returnTo: Mode): void {
    const unit = this.visibleUnitAt(this.cursor.tile);
    if (!unit) return;
    const unitIds = this.state.units.filter((u) => u.faction === unit.faction).map((u) => u.id);
    this.enterMode({ kind: "stats", unitIds, index: unitIds.indexOf(unit.id), returnTo });
  }

  private endHint(outcome: "victory" | "defeat"): string {
    if (this.callbacks.puzzle) return t(outcome === "victory" ? "battle.victoryHint" : "battle.puzzleLostHint");
    if (outcome === "victory") return t("battle.victoryHint");
    return t(this.skirmish ? "battle.skirmishLostHint" : this.callbacks.ironman ? "battle.ironmanLostHint" : "battle.retryHint");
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
    this.log = appendLog(this.log, logLines(this.data, before, this.state, result.events));

    const finish = () => {
      this.map.syncUnits(this.state);
      this.updateAmbience();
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
        combatPanel: this.hud.combatPanel,
        expPanel: this.hud.expPanel,
        levelUpWindow: this.hud.levelUpWindow,
        toast: this.hud.toast,
        screenY: (p) => this.camera.screenY(p),
        moveCursor: (p) => this.cursor.setTile(p),
        setTerrain: (at, id) => this.map.setTile(this.state, at, id),
        battleScenes: this.callbacks.speed() === "instant" ? "off" : this.callbacks.battleScenes(),
      },
      result.events,
      alreadyMoved,
    );
    if (anims.length === 0) finish();
    else this.enterMode({ kind: "playback", anims, then: finish });
  }

  /** The weather sound for the battle as it stands (a storm comes and goes). */
  private updateAmbience(): void {
    audio.ambience(this.state.outcome === "ongoing" ? ambienceFor(this.state, this.callbacks.weather ?? null, this.callbacks.ambience ?? null) : null);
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
    if (phase === "player") {
      this.rememberTurnStart();
      this.focusFirstReadyUnit(false);
    }
    this.enterMode({ kind: "banner", remaining: BANNER_MS, phase });
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  /** The unit on `p`, unless it is an enemy hidden by fog. */
  private visibleUnitAt(p: Pos): UnitState | undefined {
    return this.map.visibleUnitAt(this.state, p);
  }

  /**
   * Everything the marked units can reach (move) and further attack, together; null when
   * none is marked. Units gone from the map, or hidden in the fog, drop out.
   */
  private markedThreat(): Threat | null {
    this.marked = this.marked.filter((id) => getUnit(this.state, id));
    const units = this.marked.map((id) => getUnit(this.state, id)!).filter((u) => canSee(this.map.seen, u.pos));
    if (units.length === 0) return null;
    const move = new Set<string>();
    const attack = new Set<string>();
    for (const u of units) {
      const threat = unitThreat(this.data, this.state, u);
      for (const key of threat.move) move.add(key);
      for (const key of threat.attack) attack.add(key);
    }
    for (const key of move) attack.delete(key);
    return { move, attack };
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
    const marked = this.markedThreat();
    if (mode.kind === "browse") h.threat = marked;
    if (mode.kind === "move-select") {
      if (marked) h.danger = new Set([...(h.danger ?? []), ...marked.move, ...marked.attack]);
      h.threat = mode.move.threat;
      h.path = mode.move.path;
    }
    if (mode.kind === "target-select") {
      const item = weaponFor(this.data, this.state, mode.move.unit, destination(mode.move), mode.option.slot);
      h.tiles = { at: tilesInRange(this.state.map, destination(mode.move), item.range), color: PALETTE.attackRange };
    }
    if (mode.kind === "pick") h.tiles = { at: mode.tiles, color: PALETTE.crit };
    this.updateForesight();
    if (mode.kind === "advice") {
      const a = mode.advice.action;
      if ("path" in a) h.path = [...a.path];
      const target = a.type === "attack" || a.type === "staff" ? getUnit(this.state, a.targetId) : undefined;
      if (target) h.tiles = { at: [target.pos], color: a.type === "staff" ? PALETTE.staffRange : PALETTE.attackRange };
    }
    if (mode.kind === "staff-select") {
      const staff = getItem(this.data, mode.move.unit.inventory[mode.option.slot]!.itemId) as StaffDef;
      h.tiles = { at: tilesInRange(this.state.map, destination(mode.move), staff.range), color: PALETTE.staffRange };
    }
    this.map.highlight(h);
  }

  /**
   * Foresight (puzzles): what the enemy phase will bring after what the player is about to do
   * (the move being planned, or the attack being aimed), or as things stand.
   */
  private updateForesight(): void {
    if (!this.callbacks.puzzle) return;
    const mode = this.mode;
    const shown = this.state.phase === "player" && this.state.outcome === "ongoing" && !WATCHING.has(mode.kind) && mode.kind !== "ended";
    if (!shown) return this.map.showForesight(null, this.state);
    let action: Action | null = null;
    if (mode.kind === "move-select" || mode.kind === "action-menu" || mode.kind === "weapon-menu") {
      action = { type: "wait", unitId: mode.move.unit.id, path: [...mode.move.path] };
    } else if (mode.kind === "target-select") {
      const target = mode.option.targets[mode.index];
      if (target) action = { type: "attack", unitId: mode.move.unit.id, path: [...mode.move.path], weaponSlot: mode.option.slot, targetId: target.id };
    }
    const tried = action ? apply(this.data, this.state, action) : null;
    const state = tried?.ok ? tried.state : this.state;
    // Worked out again only when the battle or the planned action changes.
    const key = JSON.stringify(action);
    if (key !== this.foresightKey || this.foresightBase !== this.state) {
      this.foresightKey = key;
      this.foresightBase = this.state;
      this.foresightState = state;
      this.foresight = state.outcome === "ongoing" ? foresee(this.data, state) : null;
    }
    this.map.showForesight(this.foresight, this.foresightState ?? this.state);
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
      menu: this.menuOf(this.mode)?.options ?? null,
      battleScreen: this.hud.showsBattleScreen,
      phase: this.state.phase,
      turn: this.state.turn,
      outcome: this.state.outcome,
      gold: this.state.gold ?? 0,
      effects: { ...this.map.mapFx.debugInfo(), movingTiles: this.map.movingTiles },
      hint: this.hud.hint.current,
      log: [...this.log],
      ambience: audio.currentAmbience,
      marked: [...this.marked],
      fire: (this.state.fire?.burning ?? []).map((f) => ({ ...f.at })),
      night: this.state.daylight?.night === true,
      foresight: this.callbacks.puzzle ? (this.foresight?.moves ?? []).map((m) => ({ ...m })) : [],
      cursor: { ...this.cursor.tile },
      camera: { x: Math.round(this.camera.pos.x), y: Math.round(this.camera.pos.y) },
      units: this.state.units.map((u) => ({ id: u.id, name: u.name, classId: u.classId, faction: u.faction, pos: { ...u.pos }, hp: u.hp, hasActed: u.hasActed, items: u.inventory.map((s) => s.itemId) })),
    };
  }

  /** The battle as the ":" console sees it (see commands.ts). */
  consoleHandle(): BattleHandle {
    const idle = ["browse", "move-select", "map-menu", "rewind-menu", "objective", "log", "stats"].includes(this.mode.kind);
    return {
      state: this.state,
      cursorUnitId: unitAt(this.state, this.cursor.tile)?.id ?? null,
      cursor: { ...this.cursor.tile },
      busy: idle ? null : this.state.phase !== "player" ? "Not now: wait for the player phase" : "Not now: finish the current action first",
      update: (state) => {
        // Changed terrain (a fire lit from the console) is redrawn tile by tile.
        const { width, terrain } = state.map;
        terrain.forEach((id, i) => {
          if (id !== this.state.map.terrain[i]) this.map.setTile(state, { x: i % width, y: Math.floor(i / width) }, id);
        });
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
    this.hud.hint.hide();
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
        if (mode.kind === "target-select") this.hud.showForecast(this.state, mode);
        else if (mode.kind === "staff-select") this.hud.showHealPreview(mode);
        else if (mode.kind === "pick") this.redrawOverlay();
        return;
      }
      case "stats":
        return press("b");
      case "advice": {
        // A tap on the unit, its path or its target does it; anywhere else goes back.
        const a = mode.advice.action;
        const spots = [...("path" in a ? a.path : []), ...(a.type === "attack" || a.type === "staff" ? [getUnit(this.state, a.targetId)!.pos] : [])];
        return press(tile && spots.some((p) => samePos(p, tile)) ? "a" : "b");
      }
      case "transfer": {
        const hit = this.hud.transferScreen.rowAt(x, y);
        audio.play(inputSound(hit ? "a" : "b"));
        return hit ? this.items.handleTransfer(mode, "a", hit) : this.items.handleTransfer(mode, "b");
      }
      case "objective":
      case "log":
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

