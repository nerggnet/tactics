// The Trials (3.5): an endless climb for a finished campaign. Up to TRIALS_SQUAD units from
// the army as it ended go in (copies: nothing comes back) and fight floor after floor of
// generated maps (Proving Grounds). Enemies are a level higher every floor and one more every
// TRIALS_CROWD floors; every TRIALS_SHOP_EVERY-th floor has a shop in its preparations, and
// every TRIALS_BOSS_EVERY-th a boss with a trait. The run ends when Aren (the lord, always in
// the squad) falls or the player gives up; the best floor cleared is kept. Today's Trial seeds
// the maps and enemies from the date, so the climb is the same for everyone that day.

import { nextFloat } from "../engine/rng";
import type { BossTrait, ItemStack } from "../engine/types";
import { rosterAfterBattle, type BattleEnd, type CampaignState, type RosterUnit } from "./campaign";
import type { GameContent } from "./load";
import { GROUND_RECIPES } from "./mapgen";
import { armyLevel, LEVELS_BELOW, type Skirmish } from "./skirmish";

export const TRIALS_SQUAD = 6;
/** The purse a run starts with. */
export const TRIALS_GOLD = 500;
/** One more enemy every this many floors. */
export const TRIALS_CROWD = 5;
export const TRIALS_SHOP_EVERY = 5;
export const TRIALS_BOSS_EVERY = 10;
/** What the shop on every fifth floor sells. */
export const TRIALS_SHOP: readonly string[] = ["vulnerary", "elixir", "steel_sword", "steel_lance", "steel_axe", "silver_sword", "silver_lance", "silver_bow", "umbra", "mend"];
const MAX_LEVEL = 30;
const TRAITS: readonly BossTrait[] = ["rally", "regenerate"];

/** A run in progress: the squad as it stands, its items and purse, and the next floor. */
export type TrialsRun = {
  readonly seed: number;
  /** The next floor to fight (1 is the first). */
  readonly floor: number;
  /** The enemies' level on floor 1 (a level more on each floor after it). */
  readonly level: number;
  /** Today's Trial: the date it was started for (YYYY-MM-DD). */
  readonly daily?: string;
  readonly roster: readonly RosterUnit[];
  readonly convoy: readonly ItemStack[];
  readonly gold: number;
};

/** A finished campaign's Trials: the run in progress, and the best floors cleared. */
export type Trials = {
  readonly run?: TrialsRun;
  /** The highest floor ever cleared in this slot's runs. */
  readonly best?: number;
  /** Today's Trial: the latest day played and the best floor cleared that day. */
  readonly daily?: { readonly date: string; readonly best: number };
};

/** Today's date as Today's Trial knows it (local time, YYYY-MM-DD). */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The seed of Today's Trial for `date`: the same for everyone (FNV-1a over the date). */
export function dailySeed(date: string): number {
  let h = 0x811c9dc5;
  for (const c of date) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return h >>> 0;
}

/** Floor `floor`'s own seed, from the run's. */
function floorSeed(seed: number, floor: number): number {
  const [f] = nextFloat((seed ^ Math.imul(floor, 0x9e3779b1)) >>> 0);
  return Math.floor(f * 2 ** 32) >>> 0;
}

/** The skirmish for floor `floor` of a run: map, enemies' level, shop and boss. */
export function floorSkirmish(campaign: CampaignState, run: Pick<TrialsRun, "seed" | "level">, floor: number): Skirmish {
  const seed = floorSeed(run.seed, floor);
  const at = campaign.completed.at(-1)!;
  return {
    at,
    seed,
    level: Math.max(1, Math.min(MAX_LEVEL, run.level + floor - 1)),
    ground: GROUND_RECIPES[seed % GROUND_RECIPES.length]!,
    floor,
    ...(floor % TRIALS_SHOP_EVERY === 0 ? { shop: TRIALS_SHOP } : {}),
    ...(floor % TRIALS_BOSS_EVERY === 0 ? { boss: TRAITS[(seed >>> 8) % TRAITS.length]! } : {}),
  };
}

/** How many more enemies than the squad a floor fields. */
export const floorCrowd = (floor: number): number => 1 + Math.floor(floor / TRIALS_CROWD);

/**
 * A finished campaign prepared for choosing a new run's squad: its living army (Aren always
 * goes), facing floor 1. `daily`: Today's Trial, for that date.
 */
export function prepareTrials(content: GameContent, campaign: CampaignState, seed: number, daily?: string): CampaignState {
  const s = daily ? dailySeed(daily) : seed >>> 0;
  const level = Math.max(1, armyLevel(content, campaign) - LEVELS_BELOW);
  return { ...campaign, gold: TRIALS_GOLD, skirmish: floorSkirmish(campaign, { seed: s, level }, 1), trialsStart: { seed: s, level, ...(daily ? { daily } : {}) } };
}

/** Starts the run with the squad chosen in `prepared` (its deployment): copies of those units. */
export function startTrials(campaign: CampaignState, prepared: CampaignState): CampaignState {
  const start = prepared.trialsStart!;
  const chosen = new Set(prepared.deployment ?? []);
  const roster = prepared.roster.filter((u) => u.status === "alive" && (chosen.has(u.id) || u.isLord));
  const run: TrialsRun = { ...start, floor: 1, roster, convoy: [], gold: prepared.gold ?? TRIALS_GOLD };
  return { ...campaign, trials: { ...campaign.trials, run } };
}

/** The campaign as prepared for the run's next floor (preparations, then its battle). */
export function trialsFloor(campaign: CampaignState): CampaignState {
  const run = campaign.trials!.run!;
  const alive = run.roster.filter((u) => u.status === "alive");
  const { trialsStart: _, ...rest } = campaign;
  return {
    ...rest,
    roster: run.roster,
    convoy: run.convoy,
    gold: run.gold,
    deployment: alive.map((u) => u.id),
    skirmish: floorSkirmish(campaign, run, run.floor),
  };
}

/** Gold for clearing a floor. */
export const floorReward = (floor: number): number => 200 + 50 * floor;

/** After a floor is cleared: the squad as the battle left it, the reward, and on to the next floor. */
export function trialsFloorWon(content: GameContent, campaign: CampaignState, prepared: CampaignState, final: BattleEnd): CampaignState {
  const trials = campaign.trials!;
  const run = trials.run!;
  const { roster } = rosterAfterBattle(content, prepared, final, "trials", false);
  const next: TrialsRun = { ...run, floor: run.floor + 1, roster, convoy: final.convoy, gold: (final.gold ?? run.gold) + floorReward(run.floor) };
  return { ...campaign, trials: { ...trials, run: next, ...recordBest(trials, run, run.floor) } };
}

/** The best floors with `cleared` (in `run`) counted. */
function recordBest(trials: Trials, run: TrialsRun, cleared: number): Pick<Trials, "best" | "daily"> {
  const best = Math.max(trials.best ?? 0, cleared);
  if (!run.daily) return { best, ...(trials.daily ? { daily: trials.daily } : {}) };
  const sameDay = trials.daily?.date === run.daily;
  return { best, daily: { date: run.daily, best: Math.max(sameDay ? trials.daily!.best : 0, cleared) } };
}

/** The run is over (Aren fell, or the player gave up): only the best floors stay. */
export function endTrials(campaign: CampaignState): CampaignState {
  const trials = campaign.trials;
  if (!trials?.run) return campaign;
  const { run, ...rest } = trials;
  return { ...campaign, trials: { ...rest, ...recordBest(trials, run, run.floor - 1) } };
}
