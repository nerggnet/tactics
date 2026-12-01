// The map screen: renders the battle and turns player input into engine actions.
//
// Moves are tentative until an action is chosen: the sprite moves on screen, but
// the engine only sees one action (wait/attack, path included), so cancelling
// never needs to undo engine state. Engine events are then played back as
// animations before the scene syncs to the new state.

import { Container, Graphics } from "pixi.js";
import type { Action, GameEvent } from "../engine/actions";
import { decideAction } from "../engine/ai";
import { canSeize, describeObjective } from "../engine/objectives";
import { forecast } from "../engine/combat";
import { areAllied, getClass, getUnit, posKey, samePos, terrainAt, unitAt } from "../engine/grid";
import { equip, getItem, tilesInRange, usableWeaponSlots, weaponReaches } from "../engine/items";
import { computeMoveRange, extendPath, shortestPath, type MoveRange } from "../engine/movement";
import { apply, isPhaseComplete } from "../engine/reducer";
import { unitThreat, type Threat } from "../engine/threat";
import type { Faction, GameData, GameState, Pos, UnitState } from "../engine/types";
import { createBattle } from "../content/battle";
import type { GameContent } from "../content/load";
import { Call, Delay, FadeOut, MoveAlong, StrikeAnim, type Anim } from "./animations";
import { Cursor } from "./cursor";
import { CombatPanel, EndScreen, ForecastWindow, ObjectivePanel, PhaseBanner, TerrainInfoWindow, UnitInfoWindow } from "./hud";
import type { Button, Input } from "./input";
import { drawTerrainTile, UnitSprite } from "./sprites";
import { StatScreen } from "./statScreen";
import { PALETTE, SCREEN_H, SCREEN_W, TILE } from "./theme";
import { Menu } from "./ui";

/** A unit's tentative move, carried through the action, weapon and target menus. */
type PendingMove = { readonly unit: UnitState; readonly range: MoveRange; readonly threat: Threat; path: Pos[] };

type AttackOption = { readonly slot: number; readonly targets: readonly UnitState[] };

type Mode =
  | { kind: "title"; remaining: number }
  | { kind: "banner"; remaining: number; phase: Faction }
  | { kind: "browse"; inspect: Threat | null; inspectId: string | null }
  | { kind: "move-select"; move: PendingMove }
  | { kind: "action-menu"; move: PendingMove; menu: Menu }
  | { kind: "weapon-menu"; move: PendingMove; menu: Menu; options: readonly AttackOption[] }
  | { kind: "target-select"; move: PendingMove; option: AttackOption; index: number; viaWeaponMenu: boolean }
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

export class BattleScene {
  readonly root = new Container();

  private readonly world = new Container();
  private readonly terrainLayer = new Graphics();
  private readonly markerLayer = new Graphics();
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

  private readonly sprites = new Map<string, UnitSprite>();
  private readonly data: GameData;
  private chapterId: string;
  private state: GameState;
  private mode: Mode = BROWSE;
  private showThreat = false;
  private camera = { x: 0, y: 0 };
  private cameraTarget = { x: 0, y: 0 };

  constructor(
    private readonly content: GameContent,
    chapterId: string,
    /** Fixed RNG seed for reproducible battles; random when undefined. */
    private readonly seed: number | undefined,
    private readonly input: Input,
  ) {
    this.data = content.data;
    this.chapterId = chapterId;
    this.state = createBattle(content, chapterId, seed);
    this.world.addChild(this.terrainLayer, this.markerLayer, this.overlay, this.pathLayer, this.unitLayer, this.cursor, this.fxLayer);
    this.hud.addChild(
      this.unitWindow,
      this.terrainWindow,
      this.forecastWindow,
      this.combatPanel,
      this.banner,
      this.objectivePanel,
      this.statScreen,
      this.endScreen,
    );
    this.root.addChild(this.world, this.hud);
    this.startBattle();
  }

  private get chapter() {
    return this.content.chapters[this.chapterId]!;
  }

  /** 1-based position of the current chapter in the campaign chain. */
  private chapterNumber(): number {
    let n = 1;
    for (let id: string | undefined = this.content.firstChapter; id && id !== this.chapterId; n++) {
      id = this.content.chapters[id]?.next;
    }
    return n;
  }

  private loadChapter(chapterId: string): void {
    this.chapterId = chapterId;
    this.state = createBattle(this.content, chapterId, this.seed);
    this.startBattle();
  }

  update(dtMs: number): void {
    this.input.update(dtMs);
    for (const button of this.input.drain()) this.handleButton(button);
    this.tick(dtMs);

    this.cursor.update(dtMs);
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
  }

  // -------------------------------------------------------------------------
  // Mode handling
  // -------------------------------------------------------------------------

  private enterMode(mode: Mode): void {
    const previousMenu = this.menuOf(this.mode);
    if (previousMenu && previousMenu !== this.menuOf(mode)) previousMenu.destroy({ children: true });
    this.mode = mode;

    this.cursor.visible = mode.kind === "browse" || mode.kind === "move-select" || mode.kind === "target-select";
    this.banner.hide();
    if (mode.kind === "banner") this.banner.show(mode.phase, this.state.turn);
    if (mode.kind === "title") this.banner.showText(this.chapter.title, `Chapter ${this.chapterNumber()}`, PALETTE.panelFill);
    this.endScreen.visible = mode.kind === "ended";
    if (mode.kind === "ended") this.endScreen.show(mode.outcome, this.endHint(mode.outcome));
    this.objectivePanel.visible = mode.kind === "objective";
    if (mode.kind === "objective") {
      this.objectivePanel.show(this.chapter.title, describeObjective(this.state.objective, this.state.turn), this.state.turn);
    }
    this.statScreen.visible = mode.kind === "stats";
    if (mode.kind === "stats") this.statScreen.show(this.data, getUnit(this.state, mode.unitIds[mode.index]!)!);
    this.forecastWindow.visible = mode.kind === "target-select";
    if (mode.kind === "target-select") this.showForecast(mode);

    const menu = this.menuOf(mode);
    if (menu) {
      this.hud.addChild(menu);
      const onLeft = this.cursorScreenX() < SCREEN_W / 2;
      menu.position.set(onLeft ? SCREEN_W - menu.panelWidth - SIDE_MARGIN : SIDE_MARGIN, SIDE_MARGIN);
    }

    this.redrawOverlay();
  }

  private menuOf(mode: Mode): Menu | null {
    return mode.kind === "action-menu" || mode.kind === "weapon-menu" || mode.kind === "map-menu" ? mode.menu : null;
  }

  private handleButton(button: Button): void {
    const mode = this.mode;
    const dir = DIRS[button];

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
        else if (button === "b") {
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

      case "map-menu":
        if (button === "up" || button === "down") mode.menu.move(button === "up" ? -1 : 1);
        else if (button === "b") this.enterMode(BROWSE);
        else if (button === "a" && mode.menu.selected === "End Turn") this.perform({ type: "end-phase" }, null, () => {});
        else if (button === "a" && mode.menu.selected === "Objective") this.enterMode({ kind: "objective" });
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
          const next = mode.outcome === "victory" ? (this.chapter.next ?? this.content.firstChapter) : this.chapterId;
          this.loadChapter(next);
        }
        return;

      case "title":
      case "banner":
      case "playback":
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
    if (!unit) return; // died earlier this phase; next tick continues

    const action = decideAction(this.data, this.state, id);
    if (action.type === "wait" && action.path.length === 1) {
      this.perform(action, null, resume(0)); // standing still: no need to look at it
      return;
    }
    // Pan to the unit first, then act.
    this.cursor.setTile(unit.pos);
    mode.queued = action;
    mode.delay = AI_FOCUS_MS;
  }

  private browseConfirm(mode: Extract<Mode, { kind: "browse" }>): void {
    const unit = unitAt(this.state, this.cursor.tile);
    if (!unit) {
      this.openMapMenu();
    } else if (unit.faction === "player" && this.state.phase === "player" && !unit.hasActed) {
      const range = computeMoveRange(this.data, this.state, unit);
      const threat = unitThreat(this.data, this.state, unit, range);
      this.enterMode({ kind: "move-select", move: { unit, range, threat, path: [unit.pos] } });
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
  private attackOptions(move: PendingMove): AttackOption[] {
    const from = this.destination(move);
    const hostiles = this.state.units.filter((u) => !areAllied(u.faction, move.unit.faction));
    return usableWeaponSlots(this.data, move.unit).flatMap((slot) => {
      const item = getItem(this.data, move.unit.inventory[slot]!.itemId);
      const targets = hostiles.filter((h) => weaponReaches(item, from, h.pos));
      return targets.length > 0 ? [{ slot, targets }] : [];
    });
  }

  private openActionMenu(move: PendingMove): void {
    this.placeSprite(move.unit.id, this.destination(move));
    const options = [
      ...(canSeize(this.state.objective, move.unit, this.destination(move)) ? ["Seize"] : []),
      ...(this.attackOptions(move).length > 0 ? ["Attack"] : []),
      "Wait",
    ];
    this.enterMode({ kind: "action-menu", move, menu: new Menu(options) });
  }

  private openWeaponMenu(move: PendingMove): void {
    const options = this.attackOptions(move);
    const labels = options.map(({ slot }) => {
      const stack = move.unit.inventory[slot]!;
      return `${getItem(this.data, stack.itemId).name.padEnd(11)} ${String(stack.uses).padStart(2)}`;
    });
    this.enterMode({ kind: "weapon-menu", move, menu: new Menu(labels), options });
  }

  private selectTarget(move: PendingMove, option: AttackOption, viaWeaponMenu: boolean): void {
    this.cursor.setTile(option.targets[0]!.pos);
    this.enterMode({ kind: "target-select", move, option, index: 0, viaWeaponMenu });
  }

  private openMapMenu(): void {
    this.enterMode({ kind: "map-menu", menu: new Menu(["Objective", "End Turn"]) });
  }

  private chooseUnitAction(move: PendingMove, choice: string): void {
    if (choice === "Attack") {
      const options = this.attackOptions(move);
      if (options.length === 1) this.selectTarget(move, options[0]!, false);
      else this.openWeaponMenu(move);
    } else if (choice === "Seize") {
      this.perform({ type: "seize", unitId: move.unit.id, path: move.path }, move.unit.id, () => this.afterPlayerAction());
    } else if (choice === "Wait") {
      this.perform({ type: "wait", unitId: move.unit.id, path: move.path }, move.unit.id, () => this.afterPlayerAction());
    }
  }

  /** Opens the stat screen for the unit under the cursor, cycling through its faction. */
  private openStats(returnTo: Mode): void {
    const unit = unitAt(this.state, this.cursor.tile);
    if (!unit) return;
    const unitIds = this.state.units.filter((u) => u.faction === unit.faction).map((u) => u.id);
    this.enterMode({ kind: "stats", unitIds, index: unitIds.indexOf(unit.id), returnTo });
  }

  private endHint(outcome: "victory" | "defeat"): string {
    if (outcome === "defeat") return "Press A to retry the chapter";
    return this.chapter.next ? "Press A to continue" : "The end! Press A to play again";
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

  private startPhase(phase: Faction): void {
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
          if (sprite && ev.unitId !== alreadyMoved) {
            anims.push(new Call(() => this.cursor.setTile(ev.path[ev.path.length - 1]!)), new MoveAlong(sprite, ev.path));
          }
          break;
        }
        case "combat":
          anims.push(...this.combatAnimations(ev, before));
          break;
        case "unit-died": {
          const sprite = this.sprites.get(ev.unitId);
          if (sprite) anims.push(new FadeOut(sprite));
          break;
        }
        default:
          break;
      }
    }
    return anims;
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
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        drawTerrainTile(g, terrainAt(this.data, map, { x, y }).id, x * TILE, y * TILE);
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
    if (o.type !== "seize") return;
    const x = o.at.x * TILE;
    const y = o.at.y * TILE;
    for (const [dx, dy, w, h] of [
      [0, 0, TILE, 2],
      [0, TILE - 2, TILE, 2],
      [0, 0, 2, TILE],
      [TILE - 2, 0, 2, TILE],
    ] as const) {
      g.rect(x + dx, y + dy, w, h).fill(PALETTE.crit);
    }
  }

  private syncUnits(): void {
    const alive = new Set(this.state.units.map((u) => u.id));
    for (const [id, sprite] of this.sprites) {
      if (!alive.has(id)) {
        sprite.destroy({ children: true });
        this.sprites.delete(id);
      }
    }
    for (const unit of this.state.units) {
      let sprite = this.sprites.get(unit.id);
      if (!sprite) {
        sprite = new UnitSprite(getClass(this.data, unit.classId).letter);
        this.sprites.set(unit.id, sprite);
        this.unitLayer.addChild(sprite);
      }
      sprite.update(unit);
      sprite.alpha = 1;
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
      for (const enemy of this.state.units.filter((u) => u.faction === "enemy")) {
        const t = unitThreat(this.data, this.state, enemy);
        for (const key of [...t.move, ...t.attack]) danger.add(key);
      }
      for (const key of danger) tile(key, PALETTE.threat, 0.22);
    }

    if (mode.kind === "browse" && mode.inspect) drawThreat(mode.inspect);
    if (mode.kind === "move-select") drawThreat(mode.move.threat);
    if (mode.kind === "target-select") {
      const item = getItem(this.data, mode.move.unit.inventory[mode.option.slot]!.itemId);
      for (const p of tilesInRange(this.state.map, this.destination(mode.move), item.range)) {
        tile(posKey(p), PALETTE.attackRange, 0.45);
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
    const attacker = equip({ ...mode.move.unit, pos: this.destination(mode.move) }, mode.option.slot);
    this.forecastWindow.show(forecast(this.data, this.state, attacker, target), attacker, target);
    const targetOnLeft = target.pos.x * TILE - this.cameraTarget.x < SCREEN_W / 2;
    const w = this.forecastWindow.panelWidth;
    this.forecastWindow.position.set(targetOnLeft ? SCREEN_W - w - SIDE_MARGIN : SIDE_MARGIN, SIDE_MARGIN);
  }

  private updateHud(): void {
    const mode = this.mode;
    const mapHud = mode.kind === "browse" || mode.kind === "move-select";
    const onLeft = this.cursorScreenX() < SCREEN_W / 2;

    const hovered = mapHud ? unitAt(this.state, this.cursor.tile) : undefined;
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
    this.cameraTarget = this.computeCameraTarget(this.cameraTarget);
    const step = CAMERA_PX_PER_MS * dtMs;
    const approach = (c: number, t: number) => (Math.abs(t - c) <= step ? t : c + Math.sign(t - c) * step);
    this.camera = { x: approach(this.camera.x, this.cameraTarget.x), y: approach(this.camera.y, this.cameraTarget.y) };
    this.world.position.set(-Math.round(this.camera.x), -Math.round(this.camera.y));
  }
}
