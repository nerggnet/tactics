// Living terrain (4.2): fire that spreads through forests, old bridges and cracked walls that
// can be broken, and day and night. Everything is deterministic and shown on the map: no
// hidden rolls decide where a fire goes.
//
// - Fire: on maps where it is on (`state.fire`), a hit with an igniting weapon (Fire) sets
//   the target's tile alight if it burns (its terrain's `ignitesTo`). At the start of every
//   turn each fire lit the turn before spreads to the burnable tiles next to it, and each
//   older fire burns out (`burnsOutTo`: ash). A unit in the fire at the start of its phase
//   loses FIRE_DAMAGE HP, never its last.
// - Break: a unit with an axe breaks a tile next to it whose terrain has `breaksTo` (an old
//   bridge into the river, a cracked wall into rubble). It costs a use of the axe.
// - Day and night: `every` turns of day, then as many of night, and so on (or night first).
//   At night the map is fogged, and dark magic is NIGHT_MIGHT stronger.

import { actingUnit, done, fail, replaceUnits, setTerrain, type ApplyResult } from "./act";
import type { Action, GameEvent } from "./actions";
import { neighbors, posKey, samePos, terrainAt, unitAt } from "./grid";
import { canWield, getItem, isWeapon, spendUse } from "./items";
import type { GameData, GameState, Pos, UnitState } from "./types";

/** HP a unit standing in fire loses at the start of its phase (never its last). */
export const FIRE_DAMAGE = 5;
/** Extra might for dark magic at night. */
export const NIGHT_MIGHT = 2;

/** Tides, storms and nights: whether `turn` falls in the second half of its 2×`every`-turn cycle. */
const secondHalf = (turn: number, every: number): boolean => Math.floor((turn - 1) / every) % 2 === 1;

// ---------------------------------------------------------------------------
// Day and night
// ---------------------------------------------------------------------------

/** Whether it is night on `turn` for this map's cycle. */
export function nightOn(daylight: NonNullable<GameState["daylight"]>, turn: number): boolean {
  return secondHalf(turn, daylight.every) !== (daylight.from === "night");
}

export const isNight = (state: GameState): boolean => state.daylight?.night === true;

/** When night falls or day breaks next; null on maps without a day and night. */
export function daylightTurn(state: GameState): { turn: number; night: boolean } | null {
  const d = state.daylight;
  if (!d) return null;
  let turn = state.turn + 1;
  while (nightOn(d, turn) === d.night) turn++;
  return { turn, night: !d.night };
}

// ---------------------------------------------------------------------------
// Break
// ---------------------------------------------------------------------------

/** The inventory slot of the axe `unit` would break things with (the first it can wield), or -1. */
export function breakingSlot(data: GameData, unit: UnitState): number {
  return unit.inventory.findIndex((s) => {
    const item = getItem(data, s.itemId);
    return isWeapon(item) && item.kind === "axe" && canWield(data, unit, s);
  });
}

/** Tiles next to `from` that `unit` could break: breakable terrain, nobody on it. */
export function breakableFrom(data: GameData, state: GameState, unit: UnitState, from: Pos): Pos[] {
  if (breakingSlot(data, unit) < 0) return [];
  return neighbors(state.map, from).filter((p) => terrainAt(data, state.map, p).breaksTo !== undefined && !unitAt(state, p));
}

export function applyBreak(data: GameData, state: GameState, action: Extract<Action, { type: "break" }>): ApplyResult {
  const acting = actingUnit(data, state, action.unitId, action.path);
  if ("error" in acting) return fail(acting.error);
  const { unit, end, moved } = acting;
  if (!breakableFrom(data, state, { ...unit, pos: end }, end).some((p) => samePos(p, action.at))) return fail("Nothing to break there");
  const slot = breakingSlot(data, unit);
  const to = terrainAt(data, state.map, action.at).breaksTo!;
  const spent = spendUse(unit.inventory, slot);
  const events: GameEvent[] = [...moved, { type: "broke", unitId: unit.id, at: action.at }, { type: "terrain-changed", at: action.at, terrain: to }];
  if (spent.broke) events.push({ type: "item-broke", unitId: unit.id, itemId: unit.inventory[slot]!.itemId });
  const next = setTerrain(state, action.at, to);
  return done({ ...next, units: replaceUnits(next, [{ ...unit, pos: end, inventory: spent.inventory, hasActed: true }]) }, events);
}

// ---------------------------------------------------------------------------
// Fire
// ---------------------------------------------------------------------------

/** Whether `p` would catch fire: fire is on, its terrain burns and it isn't burning already. */
export function burnable(data: GameData, state: GameState, p: Pos): boolean {
  return state.fire !== undefined && terrainAt(data, state.map, p).ignitesTo !== undefined;
}

/** Sets `tiles` alight (those that burn); returns the new state and its events. */
export function ignite(data: GameData, state: GameState, tiles: readonly Pos[]): { state: GameState; events: GameEvent[] } {
  let next = state;
  const events: GameEvent[] = [];
  for (const p of tiles) {
    if (!burnable(data, next, p)) continue;
    const to = terrainAt(data, next.map, p).ignitesTo!;
    next = setTerrain(next, p, to);
    next = { ...next, fire: { burning: [...next.fire!.burning, { at: p, age: 0 }] } };
    events.push({ type: "ignited", at: p }, { type: "terrain-changed", at: p, terrain: to });
  }
  return { state: next, events };
}

/**
 * After a fight: a hit with an igniting weapon sets the struck unit's tile alight. `strikes`
 * are the fight's strikes; `positions` where each side stood.
 */
export function igniteAfterFight(
  data: GameData,
  state: GameState,
  fight: { readonly strikes: readonly { readonly strikerId: string; readonly hit: boolean }[]; readonly sides: readonly { readonly unit: UnitState; readonly weaponId: string | null; readonly pos: Pos; readonly opponentPos: Pos }[] },
): { state: GameState; events: GameEvent[] } {
  if (!state.fire) return { state, events: [] };
  const tiles = fight.sides
    .filter((s) => {
      const w = s.weaponId ? getItem(data, s.weaponId) : null;
      return w !== null && isWeapon(w) && w.ignites === true && fight.strikes.some((k) => k.strikerId === s.unit.id && k.hit);
    })
    .map((s) => s.opponentPos);
  return ignite(data, state, tiles);
}

/**
 * The start of a turn: fires lit last turn spread to the burnable tiles next to them, older
 * ones burn out. Returns the map and fire as they are now, and what changed.
 */
export function spreadFire(data: GameData, state: GameState): { state: GameState; events: GameEvent[] } {
  const fire = state.fire;
  if (!fire || fire.burning.length === 0) return { state, events: [] };
  let next = state;
  const events: GameEvent[] = [];
  const young = fire.burning.filter((f) => f.age === 0);
  for (const f of fire.burning.filter((b) => b.age > 0)) {
    const to = terrainAt(data, next.map, f.at).burnsOutTo ?? "plains";
    next = setTerrain(next, f.at, to);
    events.push({ type: "terrain-changed", at: f.at, terrain: to });
  }
  next = { ...next, fire: { burning: young.map((f) => ({ ...f, age: 1 })) } };
  const seen = new Set<string>();
  const spreadTo = young
    .flatMap((f) => neighbors(next.map, f.at))
    .filter((p) => {
      const k = posKey(p);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  const lit = ignite(data, next, spreadTo);
  return { state: lit.state, events: [...events, ...lit.events] };
}

/** Units of `faction` standing in fire lose FIRE_DAMAGE HP (never the last). */
export function burnUnits(data: GameData, state: GameState, units: readonly UnitState[], faction: UnitState["faction"]): { units: UnitState[]; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const out = units.map((u) => {
    if (u.faction !== faction || terrainAt(data, state.map, u.pos).burnsOutTo === undefined) return u;
    const amount = Math.min(FIRE_DAMAGE, u.hp - 1);
    if (amount <= 0) return u;
    events.push({ type: "burned", unitId: u.id, amount, hpAfter: u.hp - amount });
    return { ...u, hp: u.hp - amount };
  });
  return { units: out, events };
}

/** Tiles that will burn at the start of the next turn (next to a fire lit this turn). */
export function fireFront(data: GameData, state: GameState): Pos[] {
  const fire = state.fire;
  if (!fire) return [];
  const out = new Map<string, Pos>();
  for (const f of fire.burning.filter((b) => b.age === 0)) {
    for (const p of neighbors(state.map, f.at)) if (burnable(data, state, p)) out.set(posKey(p), p);
  }
  return [...out.values()];
}

/** Whether a weapon would set a tile alight on this map. */
export const ignitesHere = (data: GameData, state: GameState, weaponId: string | undefined): boolean => {
  if (!state.fire || !weaponId) return false;
  const w = getItem(data, weaponId);
  return isWeapon(w) && w.ignites === true;
};
