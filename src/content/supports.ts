// Supports: pairs of characters who grow closer over the campaign. Points come from battles
// (engine/bonds.ts); once a pair has enough for the next rank, its conversation can be
// watched in preparations, which raises the rank. A unit can reach A with one partner only.

import type { BattleBond, DialogueLine } from "../engine/types";
import type { CampaignState } from "./campaign";
import type { GameContent } from "./load";

export const BOND_RANKS = ["C", "B", "A"] as const;
export type BondRank = (typeof BOND_RANKS)[number];

/** Points a pair needs, in all, for each rank. */
export const BOND_POINTS: Readonly<Record<BondRank, number>> = { C: 8, B: 20, A: 36 };

/** A pair's standing in the campaign. */
export type Bond = { readonly points: number; readonly rank?: BondRank };

/** A support pair from content/supports.json. */
export type SupportDef = {
  /** "<a>+<b>", the key of its bond in the campaign. */
  readonly key: string;
  readonly units: readonly [string, string];
  readonly conversations: Readonly<Record<BondRank, readonly DialogueLine[]>>;
  readonly ending: string;
};

export const pairKey = (a: string, b: string): string => `${a}+${b}`;

const level = (rank: BondRank | undefined): number => (rank ? BOND_RANKS.indexOf(rank) + 1 : 0);

/** The rank after `rank` (C after none); null at A. */
export const nextRank = (rank: BondRank | undefined): BondRank | null => BOND_RANKS[level(rank)] ?? null;

/** The pairs with both units in `deployed`, for a battle. */
export function battleBonds(content: GameContent, campaign: CampaignState, deployed: readonly string[]): BattleBond[] {
  return content.supports
    .filter((s) => deployed.includes(s.units[0]) && deployed.includes(s.units[1]))
    .map((s) => ({ a: s.units[0], b: s.units[1], level: level(campaign.bonds?.[s.key]?.rank), points: 0 }));
}

/**
 * The campaign's bonds after a battle: each pair keeps what it earned, up to what its next
 * rank needs (so a pair rises at most one rank per chapter).
 */
export function bondsAfterBattle(campaign: CampaignState, earned: readonly BattleBond[] | undefined): CampaignState["bonds"] {
  const bonds: Record<string, Bond> = { ...campaign.bonds };
  for (const b of earned ?? []) {
    if (b.points === 0) continue;
    const key = pairKey(b.a, b.b);
    const bond = bonds[key] ?? { points: 0 };
    const next = nextRank(bond.rank);
    const cap = next ? BOND_POINTS[next] : BOND_POINTS.A;
    bonds[key] = { ...bond, points: Math.min(cap, bond.points + b.points) };
  }
  return Object.keys(bonds).length > 0 ? bonds : campaign.bonds;
}

/** A pair as the preparations screen lists it. */
export type SupportStatus = {
  readonly support: SupportDef;
  readonly rank: BondRank | undefined;
  readonly points: number;
  /** The conversation that can be watched now, if any. */
  readonly ready: BondRank | null;
  /** Enough points for A, but one of the two has an A with someone else already. */
  readonly blocked: boolean;
};

/** Units (by id) with an A rank. */
function withA(campaign: CampaignState, content: GameContent): Set<string> {
  return new Set(content.supports.filter((s) => campaign.bonds?.[s.key]?.rank === "A").flatMap((s) => [...s.units]));
}

/** Every pair whose two units are both in the army, alive. */
export function supportList(content: GameContent, campaign: CampaignState): SupportStatus[] {
  const alive = new Set(campaign.roster.filter((u) => u.status === "alive").map((u) => u.id));
  const taken = withA(campaign, content);
  return content.supports
    .filter((s) => alive.has(s.units[0]) && alive.has(s.units[1]))
    .map((support) => {
      const bond = campaign.bonds?.[support.key] ?? { points: 0 };
      const next = nextRank(bond.rank);
      const blocked = next === "A" && support.units.some((u) => taken.has(u));
      const ready = next && !blocked && bond.points >= BOND_POINTS[next] ? next : null;
      return { support, rank: bond.rank, points: bond.points, ready, blocked: blocked && bond.points >= BOND_POINTS.A };
    });
}

/** The campaign once the pair `key` has had its next conversation. */
export function raiseBond(content: GameContent, campaign: CampaignState, key: string): CampaignState {
  const status = supportList(content, campaign).find((s) => s.support.key === key);
  if (!status?.ready) throw new Error(`No support conversation ready for '${key}'`);
  return { ...campaign, bonds: { ...campaign.bonds, [key]: { points: status.points, rank: status.ready } } };
}

/** Pairs at rank A with both units alive: they share an ending. */
export function pairedEndings(content: GameContent, campaign: CampaignState): SupportDef[] {
  const alive = new Set(campaign.roster.filter((u) => u.status === "alive").map((u) => u.id));
  return content.supports.filter((s) => campaign.bonds?.[s.key]?.rank === "A" && s.units.every((u) => alive.has(u)));
}
