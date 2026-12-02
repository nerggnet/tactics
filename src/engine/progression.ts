// Experience, level-ups and weapon ranks (classic GBA-era rules, simplified).

import type { GameEvent } from "./actions";
import { getClass } from "./grid";
import { rollPercent } from "./rng";
import { RANK_THRESHOLDS, type GameData, type RankType, type Stats, type UnitState } from "./types";

export const EXP_PER_LEVEL = 100;
/**
 * Base EXP for a kill. Tuned with the full-campaign simulation (`npm run sim`) so a unit
 * gains about a level per chapter, enough to keep up with the enemies.
 */
export const KILL_EXP = 35;
/** The highest level, in either class tier. Class caps still bound the stats. */
export const MAX_LEVEL = 30;
const MAX_WEAPON_EXP = RANK_THRESHOLDS.S;
export const STAT_KEYS = ["hp", "str", "mag", "skl", "spd", "lck", "def", "res", "con"] as const;

/** Only player units with personal growths gain experience, until MAX_LEVEL. */
export const gainsExp = (u: UnitState): boolean => u.faction === "player" && u.growths !== undefined && u.level < MAX_LEVEL;

const clampExp = (n: number) => Math.max(1, Math.min(EXP_PER_LEVEL, n));

/**
 * Experience for one combat against `opponent`:
 * - no hit landed: 1
 * - hit landed: (31 + level difference) / 3, at least 1
 * - kill: hit experience + 35 + 3 × level difference (+40 for a boss)
 */
export function combatExp(unit: UnitState, opponent: UnitState, landedHit: boolean, killed: boolean): number {
  if (!landedHit) return 1;
  const diff = opponent.level - unit.level;
  const hitExp = Math.max(1, Math.floor((31 + diff) / 3));
  if (!killed) return clampExp(hitExp);
  return clampExp(hitExp + Math.max(0, KILL_EXP + diff * 3) + (opponent.isBoss ? 40 : 0));
}

const zeroStats = (): Record<keyof Stats, number> => ({ hp: 0, str: 0, mag: 0, skl: 0, spd: 0, lck: 0, def: 0, res: 0, con: 0 });

/**
 * Adds experience, levelling up (possibly more than once) with one growth roll
 * per stat: a growth of 140% means +1 guaranteed and a 40% chance of another.
 * Stats never exceed the class caps. Returns events describing what happened.
 */
export function gainExp(
  data: GameData,
  unit: UnitState,
  amount: number,
  rngState: number,
): { unit: UnitState; rng: number; events: GameEvent[] } {
  if (!gainsExp(unit) || amount <= 0) return { unit, rng: rngState, events: [] };
  const growths = unit.growths!;
  const caps = getClass(data, unit.classId).caps;
  let rng = rngState;
  let { level, hp } = unit;
  let exp = unit.exp + amount;
  const stats: Record<keyof Stats, number> = { ...unit.stats };
  const events: GameEvent[] = [
    { type: "exp-gained", unitId: unit.id, amount, expBefore: unit.exp, levelBefore: unit.level },
  ];

  while (exp >= EXP_PER_LEVEL && level < MAX_LEVEL) {
    exp -= EXP_PER_LEVEL;
    level++;
    const gains = zeroStats();
    for (const k of STAT_KEYS) {
      let g = Math.floor(growths[k] / 100);
      let hit: boolean;
      [hit, rng] = rollPercent(rng, growths[k] % 100);
      if (hit) g++;
      const gained = Math.max(0, Math.min(g, caps[k] - stats[k]));
      gains[k] = gained;
      stats[k] += gained;
    }
    hp += gains.hp; // max HP gains also heal by the same amount
    events.push({ type: "level-up", unitId: unit.id, level, gains, stats: { ...stats } });
  }
  if (level >= MAX_LEVEL) exp = 0;

  return { unit: { ...unit, level, exp, hp, stats }, rng, events };
}

/** Adds weapon experience for player units, capped at S rank. */
export function gainWeaponExp(unit: UnitState, kind: RankType, amount: number): UnitState {
  if (unit.faction !== "player" || amount <= 0) return unit;
  const current = unit.weaponRanks[kind] ?? 0;
  if (current <= 0) return unit; // never learn a weapon type from scratch
  return { ...unit, weaponRanks: { ...unit.weaponRanks, [kind]: Math.min(MAX_WEAPON_EXP, current + amount) } };
}
