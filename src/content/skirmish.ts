// Skirmishes: optional battles at places the army has already fought, for EXP and a little
// gold. Winning a chapter opens a few (fewer on Hard); each is fixed when it opens (place,
// seed, enemy level), so it is the same fight however often it is looked at.

import { nextFloat } from "../engine/rng";
import type { BossTrait } from "../engine/types";
import type { CampaignState } from "./campaign";
import type { GameContent } from "./load";
import { GROUND_RECIPES, type GroundRecipe } from "./mapgen";

export type Skirmish = {
  /** The chapter whose map it is fought on. */
  readonly at: string;
  /** Seeds which enemies come, and the battle's rolls. */
  readonly seed: number;
  /** The enemies' level. */
  readonly level: number;
  /** A Proving Ground: fought on a map generated from this recipe (and the seed), not the chapter's. */
  readonly ground?: GroundRecipe;
  /** The Trials (3.5): which floor this is (more enemies every few floors). */
  readonly floor?: number;
  /** The Trials: what the preparations' shop sells on this floor. */
  readonly shop?: readonly string[];
  /** The Trials: the floor's first enemy is a boss with this trait. */
  readonly boss?: BossTrait;
};

/** A Proving Ground opens with every victory from this many chapters won on. */
export const GROUND_FROM = 3;

/** Skirmishes a victory opens (Hard mode: fewer). */
export const SKIRMISHES = 2;
export const HARD_SKIRMISHES = 1;
/**
 * Enemies in a skirmish: at most this many more than the army deploys. (With 3 more, and a
 * level below the army, the simulated careful player lost 2–4 units per campaign to them.)
 */
export const EXTRA_ENEMIES = 1;
/** Levels the enemies are below the army's level (Hard: one fewer). */
export const LEVELS_BELOW = 2;
/** A promoted unit counts this many levels more when the army's level is measured. */
const PROMOTED_LEVELS = 15;
const MAX_LEVEL = 30;

/** The army's level for skirmishes: the average of its living units, promoted ones counting more. */
export function armyLevel(content: GameContent, campaign: CampaignState): number {
  const alive = campaign.roster.filter((u) => u.status === "alive");
  if (alive.length === 0) return 1;
  const sum = alive.reduce((n, u) => n + u.level + (content.data.classes[u.classId]?.tier === 2 ? PROMOTED_LEVELS : 0), 0);
  return Math.round(sum / alive.length);
}

/**
 * The skirmishes opened after a victory, at different places the army has won: enemies
 * LEVELS_BELOW the army (one fewer on Hard). None once the campaign is over.
 */
export function newSkirmishes(content: GameContent, campaign: CampaignState, seed: number): Skirmish[] {
  if (!campaign.chapterId) return [];
  const hard = campaign.mode === "hard";
  const places = campaign.completed.filter((id, i, all) => content.chapters[id] && all.indexOf(id) === i);
  const level = Math.max(1, Math.min(MAX_LEVEL, armyLevel(content, campaign) - LEVELS_BELOW + (hard ? 1 : 0)));
  const out: Skirmish[] = [];
  let rng = seed >>> 0;
  for (let n = hard ? HARD_SKIRMISHES : SKIRMISHES; n > 0 && places.length > 0; n--) {
    const [f, next] = nextFloat(rng);
    const [g, after] = nextFloat(next);
    rng = after;
    const [at] = places.splice(Math.floor(f * places.length), 1);
    out.push({ at: at!, seed: Math.floor(g * 2 ** 32) >>> 0, level });
  }
  // And a Proving Ground, by the chapter just won: a new map every time (Hard too).
  const last = campaign.completed.at(-1);
  if (last && content.chapters[last] && new Set(campaign.completed).size >= GROUND_FROM) {
    const [f, next] = nextFloat(rng);
    const [g] = nextFloat(next);
    out.push({ at: last, seed: Math.floor(g * 2 ** 32) >>> 0, level, ground: GROUND_RECIPES[Math.floor(f * GROUND_RECIPES.length)]! });
  }
  return out;
}

/** Gold for winning a skirmish: more at places further into the campaign. */
export function skirmishReward(campaign: Pick<CampaignState, "completed">, s: Skirmish): number {
  return 200 + 100 * (campaign.completed.indexOf(s.at) + 1);
}

/** The campaign as prepared for skirmish `s`: no recruits or chapter convoy, just the army. */
export function prepareSkirmish(campaign: CampaignState, s: Skirmish, startGold: number): CampaignState {
  return { ...campaign, gold: campaign.gold ?? startGold, skirmish: s };
}

/** Which of the chapter's enemies (indexes into `count` candidates) a skirmish fields, in a seeded order. */
export function pickEnemies(count: number, max: number, seed: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  let rng = seed >>> 0;
  for (let i = order.length - 1; i > 0; i--) {
    const [f, next] = nextFloat(rng);
    rng = next;
    const j = Math.floor(f * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order.slice(0, max);
}
