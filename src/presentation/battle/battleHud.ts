// The battle scene's windows on top of the map: unit and terrain info, the combat forecast
// and heal preview, banners, the stat screen, EXP and level-ups, and the end screen. Each
// window is placed on the side of the screen away from the cursor (or the target).

import { staffHeal } from "../../engine/skills";
import { Container } from "pixi.js";
import { forecast, statusHitRate } from "../../engine/combat";
import { getClass, terrainAt } from "../../engine/grid";
import { getItem } from "../../engine/items";
import { armedAt } from "../../engine/siege";
import type { GameData, GameState, Pos, StaffDef, UnitState } from "../../engine/types";
import { CombatPanel, EndScreen, ForecastWindow, ObjectivePanel, PhaseBanner, TerrainInfoWindow, UnitInfoWindow } from "../hud";
import { ExpPanel, HealPreview, LevelUpWindow, Toast } from "../progressUi";
import { StatScreen } from "../statScreen";
import { t } from "../strings";
import { SCREEN_H, SCREEN_W } from "../theme";
import { TransferScreen } from "../transferScreen";
import { BATTLE_SCREEN } from "./battleView";
import type { Camera } from "./camera";
import { HintPanel } from "./hint";
import { LogPanel } from "./battleLog";
import { destination, SIDE_MARGIN, type Mode } from "./modes";

export class BattleHud extends Container {
  readonly unitWindow = new UnitInfoWindow();
  readonly terrainWindow = new TerrainInfoWindow();
  readonly forecastWindow = new ForecastWindow();
  readonly combatPanel = new CombatPanel();
  readonly banner = new PhaseBanner();
  readonly endScreen = new EndScreen();
  readonly objectivePanel = new ObjectivePanel();
  readonly statScreen = new StatScreen();
  readonly expPanel = new ExpPanel();
  readonly levelUpWindow = new LevelUpWindow();
  readonly healPreview = new HealPreview();
  readonly transferScreen = new TransferScreen();
  readonly toast = new Toast();
  readonly hint = new HintPanel();
  readonly logPanel = new LogPanel();

  constructor(
    private readonly data: GameData,
    private readonly camera: Camera,
  ) {
    super();
    // Back to front.
    this.addChild(
      this.unitWindow,
      this.terrainWindow,
      this.forecastWindow,
      this.combatPanel,
      this.banner,
      this.healPreview,
      this.expPanel,
      this.levelUpWindow,
      this.objectivePanel,
      this.logPanel,
      this.statScreen,
      this.transferScreen,
      this.toast,
      this.hint,
      this.endScreen,
    );
  }

  /** Whether a fight is showing on the battle screen. */
  get showsBattleScreen(): boolean {
    return this.children.some((c) => c.label === BATTLE_SCREEN);
  }

  /** Puts a window at the top: on the right if what it must not cover is on the left (`onLeft`), else on the left. */
  private placeTop(window: Container & { panelWidth: number }, onLeft: boolean): void {
    window.position.set(onLeft ? SCREEN_W - window.panelWidth - SIDE_MARGIN : SIDE_MARGIN, SIDE_MARGIN);
  }

  /** Places a menu at the top, away from the tile `p`. */
  placeMenu(menu: Container & { panelWidth: number }, p: Pos): void {
    this.addChild(menu);
    this.placeTop(menu, this.camera.onLeft(p));
  }

  showForecast(state: GameState, mode: Extract<Mode, { kind: "target-select" }>): void {
    const target = mode.option.targets[mode.index]!;
    const attacker = armedAt(this.data, state.map, mode.move.unit, destination(mode.move), mode.option.slot);
    this.forecastWindow.show(forecast(this.data, state, attacker, target), attacker, target);
    this.placeTop(this.forecastWindow, this.camera.onLeft(target.pos, true));
  }

  showHealPreview(mode: Extract<Mode, { kind: "staff-select" }>): void {
    const target = mode.option.targets[mode.index]!;
    const staff = getItem(this.data, mode.move.unit.inventory[mode.option.slot]!.itemId) as StaffDef;
    if (staff.sleep !== undefined) {
      this.healPreview.showStatus(staff.name, target, t("battle.sleepHit", { n: statusHitRate(mode.move.unit, target) }));
    } else {
      const amount = Math.min(target.stats.hp - target.hp, staffHeal(this.data, mode.move.unit, staff));
      this.healPreview.show(staff.name, target, amount);
    }
    this.placeTop(this.healPreview, this.camera.onLeft(target.pos, true));
  }

  /** Unit and terrain info for the tile under the cursor, while looking around the map. */
  showCursorInfo(state: GameState, mode: Mode, cursor: Pos, hovered: UnitState | undefined, par: number | null): void {
    const mapHud = mode.kind === "browse" || mode.kind === "move-select";
    const onLeft = this.camera.onLeft(cursor);
    const unit = mapHud ? hovered : undefined;
    this.unitWindow.visible = unit !== undefined;
    if (unit) {
      this.unitWindow.show(unit, getClass(this.data, unit.classId).name);
      this.placeTop(this.unitWindow, onLeft);
    }
    this.terrainWindow.visible = mapHud;
    if (mapHud) {
      this.terrainWindow.show(terrainAt(this.data, state.map, cursor), state.turn, par);
      const { panelWidth: w, panelHeight: h } = this.terrainWindow;
      this.terrainWindow.position.set(onLeft ? SCREEN_W - w - SIDE_MARGIN : SIDE_MARGIN, SCREEN_H - h - SIDE_MARGIN);
    }
  }
}
