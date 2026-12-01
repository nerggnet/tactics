// The map screen: renders the battle and turns player input into engine actions.
//
// Moves are tentative until an action is chosen from the action menu: the sprite
// moves on screen, but the engine only sees a single `wait` action (path included),
// so cancelling never needs to undo engine state.

import { Container, Graphics } from "pixi.js";
import type { Action, GameEvent } from "../engine/actions";
import { getClass, posKey, samePos, terrainAt, unitAt } from "../engine/grid";
import { computeMoveRange, extendPath, shortestPath, type MoveRange } from "../engine/movement";
import { apply, isPhaseComplete } from "../engine/reducer";
import type { Faction, GameData, GameState, Pos, UnitState } from "../engine/types";
import { Cursor } from "./cursor";
import { PhaseBanner, TerrainInfoWindow, UnitInfoWindow } from "./hud";
import type { Button, Input } from "./input";
import { drawTerrainTile, UnitSprite } from "./sprites";
import { PALETTE, SCREEN_H, SCREEN_W, TILE } from "./theme";
import { Menu } from "./ui";

type Mode =
  | { kind: "banner"; remaining: number; phase: Faction }
  | { kind: "browse"; inspect: MoveRange | null }
  | { kind: "move-select"; unit: UnitState; range: MoveRange; path: Pos[] }
  | { kind: "moving"; unit: UnitState; range: MoveRange; path: Pos[]; elapsed: number }
  | { kind: "action-menu"; unit: UnitState; range: MoveRange; path: Pos[]; menu: Menu }
  | { kind: "map-menu"; menu: Menu }
  | { kind: "ai"; remaining: number };

const BANNER_MS = 1100;
const AI_THINK_MS = 400;
const MOVE_MS_PER_TILE = 70;
const CAMERA_MARGIN_TILES = 2;
const CAMERA_PX_PER_MS = 0.4;
const SIDE_MARGIN = 3;

const DIRS: Partial<Record<Button, Pos>> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export class BattleScene {
  readonly root = new Container();

  private readonly world = new Container();
  private readonly terrainLayer = new Graphics();
  private readonly overlay = new Graphics();
  private readonly pathLayer = new Graphics();
  private readonly unitLayer = new Container();
  private readonly cursor = new Cursor();

  private readonly hud = new Container();
  private readonly unitWindow = new UnitInfoWindow();
  private readonly terrainWindow = new TerrainInfoWindow();
  private readonly banner = new PhaseBanner();

  private readonly sprites = new Map<string, UnitSprite>();
  private state: GameState;
  private mode: Mode;
  private showThreat = false;
  private camera = { x: 0, y: 0 };
  private cameraTarget = { x: 0, y: 0 };

  constructor(
    private readonly data: GameData,
    initial: GameState,
    private readonly input: Input,
  ) {
    this.state = initial;
    this.world.addChild(this.terrainLayer, this.overlay, this.pathLayer, this.unitLayer, this.cursor);
    this.hud.addChild(this.unitWindow, this.terrainWindow, this.banner);
    this.root.addChild(this.world, this.hud);

    this.drawTerrain();
    this.syncUnits();
    this.focusFirstReadyUnit(true);
    this.mode = { kind: "banner", remaining: BANNER_MS, phase: this.state.phase };
    this.enterMode(this.mode);
  }

  update(dtMs: number): void {
    this.input.update(dtMs);
    for (const button of this.input.drain()) this.handleButton(button);
    this.tick(dtMs);

    this.cursor.update(dtMs);
    this.updateCamera(dtMs);
    this.updateHud();
  }

  // -------------------------------------------------------------------------
  // Mode handling
  // -------------------------------------------------------------------------

  private enterMode(mode: Mode): void {
    const previous = this.mode;
    if ((previous.kind === "action-menu" || previous.kind === "map-menu") && previous.menu !== this.menuOf(mode)) {
      previous.menu.destroy({ children: true });
    }
    this.mode = mode;

    this.cursor.visible = mode.kind === "browse" || mode.kind === "move-select";
    this.banner.hide();
    if (mode.kind === "banner") this.banner.show(mode.phase, this.state.turn);

    const menu = this.menuOf(mode);
    if (menu) {
      this.hud.addChild(menu);
      const onLeft = this.cursorScreenX() < SCREEN_W / 2;
      menu.position.set(onLeft ? SCREEN_W - menu.panelWidth - SIDE_MARGIN : SIDE_MARGIN, SIDE_MARGIN);
    }

    this.redrawOverlay();
  }

  private menuOf(mode: Mode): Menu | null {
    return mode.kind === "action-menu" || mode.kind === "map-menu" ? mode.menu : null;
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
        else if (button === "b" && mode.inspect) this.enterMode({ kind: "browse", inspect: null });
        else if (button === "start") this.openMapMenu();
        else if (button === "l") this.cycleReadyUnit();
        return;

      case "move-select":
        if (dir) {
          this.moveCursor(dir);
          mode.path = extendPath(this.data, this.state, mode.unit, mode.range, mode.path, this.cursor.tile);
          this.redrawOverlay();
        } else if (button === "a") this.confirmDestination(mode);
        else if (button === "b") {
          this.cursor.setTile(mode.unit.pos);
          this.enterMode({ kind: "browse", inspect: null });
        }
        return;

      case "action-menu":
        if (button === "up") mode.menu.move(-1);
        else if (button === "down") mode.menu.move(1);
        else if (button === "a") this.chooseUnitAction(mode);
        else if (button === "b") {
          // Undo the tentative move.
          this.placeSprite(mode.unit.id, mode.unit.pos);
          this.enterMode({ kind: "move-select", unit: mode.unit, range: mode.range, path: mode.path });
        }
        return;

      case "map-menu":
        if (button === "up") mode.menu.move(-1);
        else if (button === "down") mode.menu.move(1);
        else if (button === "b") this.enterMode({ kind: "browse", inspect: null });
        else if (button === "a" && mode.menu.selected === "End Turn") this.dispatch({ type: "end-phase" });
        return;

      case "banner":
      case "moving":
      case "ai":
        return; // input is blocked
    }
  }

  private tick(dtMs: number): void {
    const mode = this.mode;
    switch (mode.kind) {
      case "banner":
        mode.remaining -= dtMs;
        if (mode.remaining <= 0) {
          if (mode.phase === "player") this.enterMode({ kind: "browse", inspect: null });
          else this.enterMode({ kind: "ai", remaining: AI_THINK_MS });
        }
        return;

      case "moving": {
        mode.elapsed += dtMs;
        const steps = mode.path.length - 1;
        const t = Math.min(mode.elapsed / MOVE_MS_PER_TILE, steps);
        const i = Math.floor(t);
        const from = mode.path[i]!;
        const to = mode.path[Math.min(i + 1, steps)]!;
        const f = t - i;
        this.sprites.get(mode.unit.id)?.position.set(
          Math.round((from.x + (to.x - from.x) * f) * TILE),
          Math.round((from.y + (to.y - from.y) * f) * TILE),
        );
        if (t >= steps) this.openActionMenu(mode.unit, mode.range, mode.path);
        return;
      }

      case "ai":
        // No enemy AI until Milestone 2: enemies simply pass.
        mode.remaining -= dtMs;
        if (mode.remaining <= 0) this.dispatch({ type: "end-phase" });
        return;

      default:
        return;
    }
  }

  private browseConfirm(mode: Extract<Mode, { kind: "browse" }>): void {
    const unit = unitAt(this.state, this.cursor.tile);
    if (!unit) {
      this.openMapMenu();
    } else if (unit.faction === "player" && this.state.phase === "player" && !unit.hasActed) {
      const range = computeMoveRange(this.data, this.state, unit);
      this.enterMode({ kind: "move-select", unit, range, path: [unit.pos] });
    } else {
      // Inspect any other unit's movement range; pressing A again on it hides it.
      const same = mode.inspect?.unitId === unit.id;
      this.enterMode({ kind: "browse", inspect: same ? null : computeMoveRange(this.data, this.state, unit) });
    }
  }

  private confirmDestination(mode: Extract<Mode, { kind: "move-select" }>): void {
    const target = this.cursor.tile;
    if (!mode.range.stoppable.has(posKey(target))) return;

    const last = mode.path[mode.path.length - 1];
    const path = last && samePos(last, target) ? mode.path : shortestPath(mode.range, target);
    if (!path) return;

    if (path.length === 1) this.openActionMenu(mode.unit, mode.range, path);
    else this.enterMode({ kind: "moving", unit: mode.unit, range: mode.range, path, elapsed: 0 });
  }

  private openActionMenu(unit: UnitState, range: MoveRange, path: Pos[]): void {
    this.placeSprite(unit.id, path[path.length - 1]!);
    this.enterMode({ kind: "action-menu", unit, range, path, menu: new Menu(["Wait"]) });
  }

  private openMapMenu(): void {
    this.enterMode({ kind: "map-menu", menu: new Menu(["End Turn"]) });
  }

  private chooseUnitAction(mode: Extract<Mode, { kind: "action-menu" }>): void {
    if (mode.menu.selected !== "Wait") return;
    this.dispatch({ type: "wait", unitId: mode.unit.id, path: mode.path });
    if (isPhaseComplete(this.state)) this.dispatch({ type: "end-phase" });
    else this.enterMode({ kind: "browse", inspect: null });
  }

  // -------------------------------------------------------------------------
  // Engine bridge
  // -------------------------------------------------------------------------

  private dispatch(action: Action): void {
    const result = apply(this.data, this.state, action);
    if (!result.ok) throw new Error(`Illegal action ${action.type}: ${result.error}`);
    this.state = result.state;
    this.syncUnits();
    for (const event of result.events) this.onEvent(event);
  }

  private onEvent(event: GameEvent): void {
    if (event.type === "phase-started") {
      this.showThreat = false;
      if (event.phase === "player") this.focusFirstReadyUnit(false);
      this.enterMode({ kind: "banner", remaining: BANNER_MS, phase: event.phase });
    }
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
      sprite.position.set(unit.pos.x * TILE, unit.pos.y * TILE);
    }
  }

  private placeSprite(unitId: string, p: Pos): void {
    this.sprites.get(unitId)?.position.set(p.x * TILE, p.y * TILE);
  }

  private redrawOverlay(): void {
    const g = this.overlay.clear();
    const mode = this.mode;

    if (this.showThreat && (mode.kind === "browse" || mode.kind === "move-select")) {
      const threatened = new Set<string>();
      for (const enemy of this.state.units.filter((u) => u.faction === "enemy")) {
        for (const key of computeMoveRange(this.data, this.state, enemy).nodes.keys()) threatened.add(key);
      }
      for (const key of threatened) {
        const [x, y] = key.split(",").map(Number) as [number, number];
        g.rect(x * TILE, y * TILE, TILE, TILE).fill({ color: PALETTE.threat, alpha: 0.25 });
      }
    }

    const range = mode.kind === "move-select" ? mode.range : mode.kind === "browse" ? mode.inspect : null;
    if (range) {
      for (const node of range.nodes.values()) {
        g.rect(node.pos.x * TILE, node.pos.y * TILE, TILE - 1, TILE - 1).fill({ color: PALETTE.moveRange, alpha: 0.5 });
      }
    }

    this.drawPath(mode.kind === "move-select" ? mode.path : []);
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
    const unit = this.state.units.find((u) => u.faction === "player" && !u.hasActed);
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
