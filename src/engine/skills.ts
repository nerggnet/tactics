// Class skills in combat: each class has at most one (content/skills.json). They are always
// on and never random, so the forecast can show exactly what they do; the fight uses the
// same numbers (combat.ts). Skills belong to the player's army: enemies and green allies of
// the same class don't have them (the chapters are balanced without them), except those
// marked `skilled` (on Hard, 2.5). Bosses may also have a trait: Rally works like an aura.

import { getClass, manhattan, terrainAt } from "./grid";
import type { GameData, GameState, SkillDef, StaffDef, UnitState } from "./types";

/** Tiles a unit must move before attacking for a "charge" skill to count. */
export const CHARGE_TILES = 4;

/** What skills add to one side of a fight. `names` are the skills that took effect. */
export type SkillMods = {
  readonly hit: number;
  readonly avoid: number;
  readonly crit: number;
  readonly damage: number;
  readonly def: number;
  readonly res: number;
  readonly noDouble: boolean;
  readonly noCrit: boolean;
  readonly noEffective: boolean;
  readonly names: readonly string[];
};

export const NO_MODS: SkillMods = { hit: 0, avoid: 0, crit: 0, damage: 0, def: 0, res: 0, noDouble: false, noCrit: false, noEffective: false, names: [] };

/** The skill of `unit`'s class, if it has one and the unit is the player's (or a skilled enemy). */
export function skillOf(data: GameData, unit: Pick<UnitState, "classId" | "faction" | "skilled">): SkillDef | undefined {
  if (unit.faction !== "player" && !unit.skilled) return undefined;
  return classSkill(data, unit.classId);
}

/** A boss's Rally, as an aura skill: allies within 3 tiles get +10 hit and avoid. */
export const RALLY: SkillDef = { id: "rally", name: "Rally", text: "Allies within 3 tiles: +10 hit and avoid", hit: 10, avoid: 10, aura: 3 };
/** A boss's Regenerate: the share of its max HP it heals at the start of its phase. */
export const REGENERATE_PERCENT = 20;

/** The skill a class gives the player's units. */
export function classSkill(data: GameData, classId: string): SkillDef | undefined {
  const id = getClass(data, classId).skill;
  return id ? data.skills[id] : undefined;
}

/**
 * Whether `skill` applies to `me` in this fight. `initiator`: `me` started it. `state` has
 * every unit where it stood before the fight (so a charge counts from there).
 */
function applies(data: GameData, state: GameState, skill: SkillDef, me: UnitState, initiator: boolean): boolean {
  if (skill.terrain && !skill.terrain.includes(terrainAt(data, state.map, me.pos).id)) return false;
  if (skill.when === "attacking") return initiator;
  if (skill.when === "attacked") return !initiator;
  if (skill.when === "wounded") return me.hp * 2 < me.stats.hp;
  if (skill.when === "charge") {
    const start = state.units.find((u) => u.id === me.id)?.pos ?? me.pos;
    return initiator && manhattan(start, me.pos) >= CHARGE_TILES;
  }
  return true;
}

/**
 * What skills give `me` in a fight against `opp`: its own skill (if it applies), and auras
 * of allies within their range (not its own aura). `me.pos` may be where it is only thinking
 * of attacking from (forecasts).
 */
export function combatMods(data: GameData, state: GameState, me: UnitState, initiator: boolean): SkillMods {
  let m = { ...NO_MODS, names: [] as string[] };
  const add = (s: SkillDef, auraOnly: boolean) => {
    m = {
      hit: m.hit + (s.hit ?? 0),
      avoid: m.avoid + (s.avoid ?? 0),
      crit: m.crit + (auraOnly ? 0 : (s.crit ?? 0)),
      damage: m.damage + (auraOnly ? 0 : (s.damage ?? 0)),
      def: m.def + (auraOnly ? 0 : (s.def ?? 0)),
      res: m.res + (auraOnly ? 0 : (s.res ?? 0)),
      noDouble: m.noDouble || (!auraOnly && s.noDouble === true),
      noCrit: m.noCrit || (!auraOnly && s.noCrit === true),
      noEffective: m.noEffective || (!auraOnly && s.noEffective === true),
      names: m.names.includes(s.name) ? m.names : [...m.names, s.name],
    };
  };
  const own = skillOf(data, me);
  if (own && !own.aura && applies(data, state, own, me, initiator)) add(own, false);
  for (const ally of state.units) {
    if (ally.id === me.id || ally.faction !== me.faction) continue;
    for (const aura of [skillOf(data, ally), ally.trait === "rally" ? RALLY : undefined]) {
      if (aura?.aura && manhattan(ally.pos, me.pos) <= aura.aura) add(aura, true);
    }
  }
  return m;
}

/**
 * The bonuses a unit always has, whatever the fight (for the stat screen): its own skill if
 * it has no condition and isn't an aura.
 */
export function alwaysMods(data: GameData, unit: UnitState): Pick<SkillMods, "hit" | "avoid" | "crit"> {
  const s = skillOf(data, unit);
  if (!s || s.aura || s.when || s.terrain) return { hit: 0, avoid: 0, crit: 0 };
  return { hit: s.hit ?? 0, avoid: s.avoid ?? 0, crit: s.crit ?? 0 };
}

/** HP a healing staff restores when `healer` uses it (before the target's missing HP limits it). */
export const staffHeal = (data: GameData, healer: UnitState, staff: Pick<StaffDef, "heal">): number =>
  healer.stats.mag + (staff.heal ?? 0) + (skillOf(data, healer)?.heal ?? 0);
