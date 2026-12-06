// Combat forecast and resolution (classic GBA-era tactics formulas, see docs/DESIGN.md §5.4).
// The forecast and the resolution use the same numbers, so the forecast never lies.

import { bondBonus } from "./bonds";
import { NIGHT_MIGHT } from "./terrainFx";
import { alwaysMods, combatMods, type SkillMods } from "./skills";
import { getClass, manhattan, terrainAt } from "./grid";
import { equippedWeapon, inWeaponRange, spendUse } from "./items";
import { rollPercent, rollTrueHit } from "./rng";
import type { GameData, GameState, UnitState, WeaponDef, WeaponType } from "./types";

/** Key beats value. */
const TRIANGLE: Partial<Record<WeaponType, WeaponType>> = {
  sword: "axe",
  axe: "lance",
  lance: "sword",
  anima: "light",
  light: "dark",
  dark: "anima",
};

const MAGIC: ReadonlySet<WeaponType> = new Set(["anima", "light", "dark"]);

export const DOUBLING_THRESHOLD = 4;
export const CRIT_MULTIPLIER = 3;
/**
 * Might multiplier for effective weapons (bows vs. fliers, the Hammer vs. armour). Lowered
 * from 3 after the campaign simulation: one archer could one-shot a pegasus knight.
 */
export const EFFECTIVE_MULTIPLIER = 2;

/** +1 advantage, -1 disadvantage, 0 neutral. */
export function triangleBonus(mine: WeaponType | undefined, theirs: WeaponType | undefined): -1 | 0 | 1 {
  if (!mine || !theirs) return 0;
  if (TRIANGLE[mine] === theirs) return 1;
  if (TRIANGLE[theirs] === mine) return -1;
  return 0;
}

/** Combat view of a unit: carrying a rescued ally halves Skl and Spd (GBA). */
export function effective(unit: UnitState): UnitState {
  if (!unit.carrying) return unit;
  return { ...unit, stats: { ...unit.stats, skl: Math.floor(unit.stats.skl / 2), spd: Math.floor(unit.stats.spd / 2) } };
}

export function attackSpeed(unit: UnitState, weapon: WeaponDef | null): number {
  return unit.stats.spd - Math.max(0, (weapon?.weight ?? 0) - unit.stats.con);
}

/** Terrain bonuses for the tile a unit stands on. Fliers get none (GBA rule). */
function terrainBonus(data: GameData, state: GameState, unit: UnitState): { def: number; avoid: number } {
  if (getClass(data, unit.classId).moveType === "flier") return { def: 0, avoid: 0 };
  const t = terrainAt(data, state.map, unit.pos);
  return { def: t.def, avoid: t.avoid };
}

const clampRate = (n: number) => Math.max(0, Math.min(100, n));

export type CombatantStats = {
  readonly unitId: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly weapon: WeaponDef | null;
  /** Whether this side can attack at all at this distance. */
  readonly canStrike: boolean;
  readonly damage: number;
  /** Displayed hit rate, 0–100. */
  readonly hit: number;
  /** Displayed crit rate, 0–100. */
  readonly crit: number;
  /** Total strikes this side gets: 0–4 (doubling × brave). */
  readonly strikes: number;
  /** Strikes again after the opponent's counter (attack speed lead of 4+). */
  readonly doubles: boolean;
  /** Each of this side's turns is two consecutive strikes (brave weapon, when initiating). */
  readonly brave: boolean;
  readonly triangle: -1 | 0 | 1;
  readonly effective: boolean;
  /** Hit and avoid this side gets from bonded partners nearby (included in the rates). */
  readonly bond: number;
  /** Skills that took effect for this side (included in the numbers). */
  readonly skills: readonly string[];
};

export type Forecast = { readonly attacker: CombatantStats; readonly defender: CombatantStats };

/**
 * Combat numbers for `attacker` (at its current pos, with its equipped weapon)
 * initiating against `defender`. To forecast a hypothetical move, pass an
 * attacker with the new pos / equipped weapon already applied.
 */
export function forecast(data: GameData, state: GameState, attackerUnit: UnitState, defenderUnit: UnitState): Forecast {
  const attacker = effective(attackerUnit);
  const defender = effective(defenderUnit);
  const distance = manhattan(attacker.pos, defender.pos);
  const aw = equippedWeapon(data, attacker)?.item ?? null;
  const dw = equippedWeapon(data, defender)?.item ?? null;
  const aCan = aw !== null && inWeaponRange(aw, distance);
  // A sleeping defender cannot counter-attack.
  const dCan = dw !== null && inWeaponRange(dw, distance) && !(defender.sleep && defender.sleep > 0);
  const aAS = attackSpeed(attacker, aw);
  const dAS = attackSpeed(defender, dw);
  const aMods = combatMods(data, state, attacker, true);
  const dMods = combatMods(data, state, defender, false);

  const side = (
    me: UnitState,
    weapon: WeaponDef | null,
    can: boolean,
    myAS: number,
    opp: UnitState,
    oppWeapon: WeaponDef | null,
    oppAS: number,
    initiator: boolean,
    mine: SkillMods,
    theirs: SkillMods,
  ): CombatantStats => {
    const tri = triangleBonus(weapon?.kind, oppWeapon?.kind);
    const oppTerrain = terrainBonus(data, state, opp);
    const oppMoveType = getClass(data, opp.classId).moveType;
    const effective = !theirs.noEffective && (weapon?.effective?.includes(oppMoveType) ?? false);
    const magic = weapon !== null && MAGIC.has(weapon.kind);
    const brave = initiator && weapon?.brave === true;

    const might = (weapon?.might ?? 0) * (effective ? EFFECTIVE_MULTIPLIER : 1);
    const night = weapon?.kind === "dark" && state.daylight?.night === true ? NIGHT_MIGHT : 0;
    const atk = (magic ? me.stats.mag : me.stats.str) + might + night + tri + mine.damage;
    const defense = (magic ? opp.stats.res + theirs.res : opp.stats.def + theirs.def) + oppTerrain.def;
    const bond = bondBonus(state, me);
    const hitRate = (weapon?.hit ?? 0) + me.stats.skl * 2 + Math.floor(me.stats.lck / 2) + tri * 15 + bond + mine.hit;
    const avoid = oppAS * 2 + opp.stats.lck + oppTerrain.avoid + bondBonus(state, opp) + theirs.avoid;
    const critRate = (weapon?.crit ?? 0) + Math.floor(me.stats.skl / 2) + mine.crit;
    const doubles = can && myAS - oppAS >= DOUBLING_THRESHOLD && !theirs.noDouble;

    return {
      unitId: me.id,
      hp: me.hp,
      maxHp: me.stats.hp,
      weapon,
      canStrike: can,
      damage: can ? Math.max(0, atk - defense) : 0,
      // No luck (puzzles): every strike lands, none is critical.
      hit: can ? (state.sure ? 100 : clampRate(hitRate - avoid)) : 0,
      crit: can && !theirs.noCrit && !state.sure ? clampRate(critRate - opp.stats.lck) : 0,
      strikes: can ? (doubles ? 2 : 1) * (brave ? 2 : 1) : 0,
      doubles,
      brave: can && brave,
      triangle: tri,
      effective,
      bond,
      skills: night ? [...mine.names, "Night"] : mine.names,
    };
  };

  return {
    attacker: side(attacker, aw, aCan, aAS, defender, dw, dAS, true, aMods, dMods),
    defender: side(defender, dw, dCan, dAS, attacker, aw, aAS, false, dMods, aMods),
  };
}

export type BattleStats = {
  readonly weapon: WeaponDef | null;
  /** Null when the unit has no usable weapon. */
  readonly atk: number | null;
  readonly hit: number | null;
  readonly crit: number | null;
  readonly avoid: number;
  readonly attackSpeed: number;
};

/** Combat numbers before any opponent or terrain is considered (for the stat screen). */
export function battleStats(data: GameData, unitState: UnitState): BattleStats {
  const unit = effective(unitState);
  const weapon = equippedWeapon(data, unit)?.item ?? null;
  const as = attackSpeed(unit, weapon);
  const always = alwaysMods(data, unit);
  const avoid = as * 2 + unit.stats.lck + always.avoid;
  if (!weapon) return { weapon, atk: null, hit: null, crit: null, avoid, attackSpeed: as };
  const magic = MAGIC.has(weapon.kind);
  return {
    weapon,
    atk: (magic ? unit.stats.mag : unit.stats.str) + weapon.might,
    hit: weapon.hit + unit.stats.skl * 2 + Math.floor(unit.stats.lck / 2) + always.hit,
    crit: weapon.crit + Math.floor(unit.stats.skl / 2) + always.crit,
    avoid,
    attackSpeed: as,
  };
}

export type Strike = {
  readonly strikerId: string;
  readonly targetId: string;
  readonly hit: boolean;
  readonly crit: boolean;
  readonly damage: number;
  readonly targetHpAfter: number;
  readonly weaponBroke: boolean;
};

export type CombatResult = {
  /** The numbers the fight was resolved with (shown on the battle screen). */
  readonly forecast: Forecast;
  readonly strikes: readonly Strike[];
  readonly attacker: UnitState;
  readonly defender: UnitState;
  readonly rng: number;
};

/**
 * Chance (0–100) that a status staff takes effect:
 * 30 + (user Mag − target Res) × 5 + user Skl.
 */
export function statusHitRate(user: UnitState, target: UnitState): number {
  return clampRate(30 + (user.stats.mag - target.stats.res) * 5 + user.stats.skl);
}

/** Strike order: attacker, defender, then whoever doubles. */
export function strikeOrder(f: Forecast): Array<"attacker" | "defender"> {
  const attackerTurn: Array<"attacker"> = f.attacker.brave ? ["attacker", "attacker"] : ["attacker"];
  const order: Array<"attacker" | "defender"> = [...attackerTurn];
  if (f.defender.canStrike) order.push("defender");
  if (f.attacker.doubles) order.push(...attackerTurn);
  else if (f.defender.doubles) order.push("defender");
  return order;
}

/** Resolves a full exchange. Each strike attempt costs one weapon use; a weapon at 0 uses breaks. */
export function resolveCombat(
  data: GameData,
  state: GameState,
  attacker: UnitState,
  defender: UnitState,
  rngState: number,
): CombatResult {
  const f = forecast(data, state, attacker, defender);
  let rng = rngState;
  const units = { attacker, defender };
  const broken = { attacker: false, defender: false };
  const strikes: Strike[] = [];

  for (const who of strikeOrder(f)) {
    const target = who === "attacker" ? "defender" : "attacker";
    if (units.attacker.hp <= 0 || units.defender.hp <= 0) break;
    if (broken[who]) continue;

    const stats = f[who];
    let hit: boolean;
    let crit = false;
    [hit, rng] = rollTrueHit(rng, stats.hit);
    if (hit) [crit, rng] = rollPercent(rng, stats.crit);
    const damage = hit ? stats.damage * (crit ? CRIT_MULTIPLIER : 1) : 0;

    const targetHpAfter = Math.max(0, units[target].hp - damage);
    units[target] = { ...units[target], hp: targetHpAfter };

    const used = useWeapon(data, units[who]);
    units[who] = used.unit;
    broken[who] = used.broke;

    strikes.push({
      strikerId: units[who].id,
      targetId: units[target].id,
      hit,
      crit,
      damage,
      targetHpAfter,
      weaponBroke: used.broke,
    });
  }

  return { forecast: f, strikes, attacker: units.attacker, defender: units.defender, rng };
}

/** Spends one use of the equipped weapon; removes it from the inventory when it breaks. */
function useWeapon(data: GameData, unit: UnitState): { unit: UnitState; broke: boolean } {
  const eq = equippedWeapon(data, unit);
  if (!eq) return { unit, broke: false };
  const spent = spendUse(unit.inventory, eq.slot);
  return { unit: { ...unit, inventory: spent.inventory }, broke: spent.broke };
}
