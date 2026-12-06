// What the title screen's Extras show: the support conversations the player has seen and
// the characters they have met, in any campaign. A record of them is kept apart from the save
// slots (platform/extras.ts), so deleting or overwriting a campaign doesn't take them away;
// the slots in use count too, so campaigns from before the record existed show up at once.

import type { CampaignState } from "./campaign";
import type { GameContent } from "./load";
import { BOND_RANKS, type BondRank } from "./supports";

/**
 * What has been unlocked: support conversations as "<pair key>:<rank>", characters by unit
 * id, and (4.3) the puzzles solved, by puzzle id.
 */
export type Unlocked = { readonly supports: ReadonlySet<string>; readonly met: ReadonlySet<string>; readonly puzzles?: ReadonlySet<string> };

export const conversationKey = (pairKey: string, rank: BondRank): string => `${pairKey}:${rank}`;

/** Every conversation a campaign has watched (a pair at B has seen C and B) and everyone in its army. */
export function unlockedIn(campaign: CampaignState): Unlocked {
  const supports = new Set<string>();
  for (const [key, bond] of Object.entries(campaign.bonds ?? {})) {
    if (!bond.rank) continue;
    for (const rank of BOND_RANKS.slice(0, BOND_RANKS.indexOf(bond.rank) + 1)) supports.add(conversationKey(key, rank));
  }
  return { supports, met: new Set(campaign.roster.map((u) => u.id)) };
}

/** Everything unlocked by any of `sources`, keeping only what the content still has. */
export function mergeUnlocked(content: GameContent, sources: readonly Unlocked[]): Unlocked {
  const pairs = new Set(content.supports.map((s) => s.key));
  const supports = new Set(sources.flatMap((s) => [...s.supports]).filter((k) => pairs.has(k.split(":")[0]!)));
  const met = new Set(sources.flatMap((s) => [...s.met]).filter((id) => content.units[id]));
  const puzzles = new Set(sources.flatMap((s) => [...(s.puzzles ?? [])]));
  return { supports, met, puzzles };
}

/** The playable characters in the order they can join (the first route, then any others), for the gallery. */
export function galleryOrder(content: GameContent): string[] {
  const order: string[] = [];
  const chapters = [...content.routes.flat(), ...Object.keys(content.chapters)];
  for (const id of chapters) {
    const ch = content.chapters[id]!;
    const talked = ch.talks.flatMap((t) => (t.recruit ? [ch.enemies.find((e) => e.spawn === t.to)?.unit ?? ""] : []));
    for (const u of [...ch.recruits, ...talked]) if (u && !order.includes(u)) order.push(u);
  }
  return order;
}
