// The battle log (map menu → Log): what happened, one short line each, so a fast enemy
// phase can be read back. `logLines` turns an action's events into lines; `LogPanel` shows
// the latest of them.

import type { GameEvent } from "../../engine/actions";
import { getClass, getTerrain, terrainIdAt } from "../../engine/grid";
import { getItem } from "../../engine/items";
import type { GameData, GameState } from "../../engine/types";
import { t } from "../strings";
import { PALETTE, SCREEN_H, SCREEN_W } from "../theme";
import { label, Panel } from "../ui";
import type { Text } from "pixi.js";

/** How many lines the log keeps. */
export const LOG_SIZE = 30;

/**
 * The log lines for one action's `events`; `before` and `after` are the battle around it
 * (units that fell are only in `before`, recruits and new arrivals only in `after`).
 */
export function logLines(data: GameData, before: GameState, after: GameState, events: readonly GameEvent[]): string[] {
  const name = (id: string) => after.units.find((u) => u.id === id)?.name ?? before.units.find((u) => u.id === id)?.name ?? id;
  const item = (id: string) => getItem(data, id).name;
  const lines: string[] = [];
  let spawned = 0;
  let lit = 0;
  let phaseLine = -1;
  for (const e of events) {
    switch (e.type) {
      case "phase-started": {
        const phase = t(({ player: "battle.playerPhase", enemy: "battle.enemyPhase", ally: "battle.allyPhase" } as const)[e.phase]);
        phaseLine = lines.push(t("log.phase", { turn: e.turn, phase })) - 1;
        break;
      }
      case "combat":
        for (const s of e.strikes) {
          const who = { a: name(s.strikerId), b: name(s.targetId), n: s.damage };
          lines.push(t(!s.hit ? "log.miss" : s.crit ? "log.crit" : "log.hit", who));
          if (s.weaponBroke) lines.push(t("log.broke", { a: name(s.strikerId) }));
        }
        break;
      case "unit-died":
        lines.push(t("log.fell", { a: name(e.unitId) }));
        break;
      case "healed":
        lines.push(t("log.healed", { a: name(e.byId), b: name(e.unitId), n: e.amount }));
        break;
      case "status":
        lines.push(t(e.hit ? "log.slept" : "log.sleepMissed", { a: name(e.byId), b: name(e.unitId) }));
        break;
      case "level-up":
        lines.push(t("log.levelUp", { a: name(e.unitId), n: e.level }));
        break;
      case "promoted":
        lines.push(t("log.promoted", { a: name(e.unitId), c: getClass(data, e.classTo).name }));
        break;
      case "item-broke":
        lines.push(t("log.itemBroke", { a: name(e.unitId), i: item(e.itemId) }));
        break;
      case "item-gained":
        lines.push(t("log.got", { a: name(e.unitId), i: item(e.itemId) }));
        break;
      case "gold-gained":
        lines.push(t("log.gold", { a: name(e.unitId), n: e.amount }));
        break;
      case "item-bought":
        lines.push(t("log.bought", { a: name(e.unitId), i: item(e.itemId), n: e.price }));
        break;
      case "village-razed":
        lines.push(t("log.razed"));
        break;
      case "recruited":
        lines.push(t("log.joined", { a: name(e.unitId) }));
        break;
      case "unit-spawned":
        spawned++;
        break;
      case "unit-escaped":
        lines.push(t("log.escaped", { a: name(e.unitId) }));
        break;
      case "item-stolen":
        lines.push(t("log.stole", { a: name(e.unitId), i: item(e.itemId) }));
        break;
      case "tide":
        lines.push(t(e.rising ? "log.tideIn" : "log.tideOut"));
        break;
      case "storm":
        lines.push(t(e.blowing ? "log.stormOn" : "log.stormOff"));
        break;
      case "daylight":
        lines.push(t(e.night ? "log.nightFalls" : "log.dayBreaks"));
        break;
      case "ignited":
        lit++;
        break;
      case "broke":
        lines.push(t("log.breakTile", { a: name(e.unitId), t: getTerrain(data, terrainIdAt(before.map, e.at)).name.toLowerCase() }));
        break;
      case "burned":
        lines.push(t("log.burned", { a: name(e.unitId), n: e.amount }));
        break;
      default:
        break;
    }
  }
  // Arrivals are announced once, right after the phase they came with.
  if (spawned > 0) lines.splice(phaseLine + 1, 0, t("log.arrived", { n: spawned }));
  // Fire lit by a fight starts; at the start of a turn it spreads.
  if (lit > 0) lines.push(t(phaseLine >= 0 ? "log.fireSpread" : "log.fireStarted"));
  return lines;
}

/** Adds `lines` to `log`, keeping the latest LOG_SIZE. */
export function appendLog(log: readonly string[], lines: readonly string[]): string[] {
  return [...log, ...lines].slice(-LOG_SIZE);
}

const ROWS = 12;
const ROW_H = 10;
const WIDTH = SCREEN_W - 16;
const HEIGHT = ROWS * ROW_H + 24;

/** The log window: the latest lines at the bottom; ↑/↓ scroll back. */
export class LogPanel extends Panel {
  private readonly title = label(t("log.title"), { bold: true });
  private readonly rows: Text[] = [];
  private readonly more = label("", { color: PALETTE.textDim, size: 7 });

  constructor() {
    super(WIDTH, HEIGHT);
    this.position.set((SCREEN_W - WIDTH) / 2, (SCREEN_H - HEIGHT) / 2);
    this.title.position.set(6, 4);
    this.more.anchor.set(1, 0);
    this.more.position.set(WIDTH - 6, 5);
    this.addChild(this.title, this.more);
    for (let i = 0; i < ROWS; i++) {
      const row = label("", { size: 7 });
      row.position.set(6, 18 + i * ROW_H);
      this.rows.push(row);
      this.addChild(row);
    }
    this.visible = false;
  }

  /** How far back the log can scroll. */
  static maxScroll(log: readonly string[]): number {
    return Math.max(0, log.length - ROWS);
  }

  /** Shows `log`, `scroll` lines back from the latest. */
  show(log: readonly string[], scroll: number): void {
    const end = log.length - scroll;
    const shown = log.slice(Math.max(0, end - ROWS), end);
    this.rows.forEach((row, i) => (row.text = shown[i] ?? (i === 0 && log.length === 0 ? t("log.empty") : "")));
    this.more.text = scroll < LogPanel.maxScroll(log) ? "▲" : "";
    this.visible = true;
  }
}
