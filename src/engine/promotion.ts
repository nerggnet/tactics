// Promotion with a Mentor Crest: level 10+, into the class's `promotesTo`.

import { getClass } from "./grid";
import { getItem } from "./items";
import { STAT_KEYS } from "./progression";
import { RANK_THRESHOLDS, type ConsumableDef, type GameData, type Stats, type UnitState } from "./types";

export const PROMOTION_LEVEL = 10;

export function canPromote(data: GameData, unit: UnitState): boolean {
  return unit.faction === "player" && unit.level >= PROMOTION_LEVEL && getClass(data, unit.classId).promotesTo !== undefined;
}

export const isPromotionItem = (data: GameData, itemId: string): boolean => {
  const item = getItem(data, itemId);
  return item.kind === "consumable" && (item as ConsumableDef).promotes === true;
};

/**
 * The promoted unit: new class, level 1, EXP 0, the new class's promotion gains
 * (capped by its caps), current HP raised by the HP gain, and rank E in any weapon
 * type the new class adds.
 */
export function promote(data: GameData, unit: UnitState): { unit: UnitState; gains: Stats } {
  const from = getClass(data, unit.classId);
  const to = getClass(data, from.promotesTo!);
  const gains = {} as Record<keyof Stats, number>;
  const stats = {} as Record<keyof Stats, number>;
  for (const k of STAT_KEYS) {
    const g = Math.max(0, Math.min(to.promotionGains?.[k] ?? 0, to.caps[k] - unit.stats[k]));
    gains[k] = g;
    stats[k] = unit.stats[k] + g;
  }
  const weaponRanks = { ...unit.weaponRanks };
  for (const t of to.weaponTypes) if (!weaponRanks[t]) weaponRanks[t] = RANK_THRESHOLDS.E;
  return {
    unit: { ...unit, classId: to.id, level: 1, exp: 0, stats, hp: unit.hp + gains.hp, weaponRanks },
    gains,
  };
}
