// Campaign state: the persistent army between chapters. Pure functions over plain
// data, so a campaign can be saved, loaded and tested like everything else.
//
// Flow per chapter:
//   prepared = prepareChapter(content, campaign)   // recruits join, chapter convoy items added
//   battle   = createBattle(content, prepared)
//   …play…
//   next     = finishChapter(content, prepared, finalBattleState)   // on victory
// A defeat simply retries from the unprepared `campaign` again.

import type { ItemStack, RankType, Stats, UnitState } from "../engine/types";
import type { GameContent } from "./load";

export type RosterUnit = {
  readonly id: string;
  readonly name: string;
  readonly classId: string;
  readonly level: number;
  readonly exp: number;
  readonly stats: Stats;
  readonly growths: Stats;
  readonly inventory: readonly ItemStack[];
  readonly weaponRanks: Readonly<Partial<Record<RankType, number>>>;
  readonly isLord: boolean;
  readonly status: "alive" | "dead";
  /** Chapter in which the unit fell. */
  readonly diedIn?: string;
};

export type CampaignState = {
  /** The chapter to play next; null once the campaign is complete. */
  readonly chapterId: string | null;
  readonly roster: readonly RosterUnit[];
  readonly convoy: readonly ItemStack[];
  /** Chapters won, in order. */
  readonly completed: readonly string[];
};

const stack = (content: GameContent, itemId: string): ItemStack => ({ itemId, uses: content.data.items[itemId]!.uses });

export function newCampaign(content: GameContent): CampaignState {
  return { chapterId: content.firstChapter, roster: [], convoy: [], completed: [] };
}

function recruit(content: GameContent, unitId: string): RosterUnit {
  const def = content.units[unitId];
  if (!def) throw new Error(`Unknown unit '${unitId}'`);
  return {
    id: def.id,
    name: def.name,
    classId: def.classId,
    level: def.level,
    exp: 0,
    stats: def.stats,
    growths: def.growths,
    inventory: def.items.map((id) => stack(content, id)),
    weaponRanks: def.weaponRanks,
    isLord: def.isLord,
    status: "alive",
  };
}

/** Adds the chapter's recruits (once) and its starting convoy items. */
export function prepareChapter(content: GameContent, campaign: CampaignState): CampaignState {
  if (!campaign.chapterId) throw new Error("The campaign is complete");
  const chapter = content.chapters[campaign.chapterId];
  if (!chapter) throw new Error(`Unknown chapter '${campaign.chapterId}'`);
  const known = new Set(campaign.roster.map((u) => u.id));
  return {
    ...campaign,
    roster: [...campaign.roster, ...chapter.recruits.filter((id) => !known.has(id)).map((id) => recruit(content, id))],
    convoy: [...campaign.convoy, ...chapter.convoy.map((id) => stack(content, id))],
  };
}

/** Living units that take the field: lords first, then roster order, up to `slots`. */
export function deployedUnits(campaign: CampaignState, slots: number): RosterUnit[] {
  const alive = campaign.roster.filter((u) => u.status === "alive");
  return [...alive.filter((u) => u.isLord), ...alive.filter((u) => !u.isLord)].slice(0, slots);
}

export function deploySlotCount(content: GameContent, chapterId: string): number {
  const chapter = content.chapters[chapterId]!;
  return content.maps[chapter.map]!.deploySlots.length;
}

/**
 * After a victory: survivors keep their growth and items, deployed units that are
 * no longer on the field have fallen for good (their items are lost), and the
 * convoy is taken from the battle.
 */
export function finishChapter(content: GameContent, prepared: CampaignState, final: { readonly units: readonly UnitState[]; readonly convoy: readonly ItemStack[] }): CampaignState {
  const chapterId = prepared.chapterId!;
  const deployed = new Set(deployedUnits(prepared, deploySlotCount(content, chapterId)).map((u) => u.id));
  const survivors = new Map(final.units.filter((u) => u.faction === "player").map((u) => [u.id, u]));

  const roster = prepared.roster.map((u): RosterUnit => {
    if (!deployed.has(u.id)) return u;
    const s = survivors.get(u.id);
    if (!s) return { ...u, status: "dead", diedIn: chapterId, inventory: [] };
    return { ...u, level: s.level, exp: s.exp, stats: s.stats, inventory: s.inventory, weaponRanks: s.weaponRanks };
  });

  return {
    chapterId: content.chapters[chapterId]!.next ?? null,
    roster,
    convoy: final.convoy,
    completed: [...prepared.completed, chapterId],
  };
}

/**
 * A campaign positioned at `chapterId` with everyone recruited so far and no
 * battles fought (for ?chapter= in development and for tests).
 */
export function campaignAt(content: GameContent, chapterId: string): CampaignState {
  let c = newCampaign(content);
  while (c.chapterId && c.chapterId !== chapterId) {
    const prepared = prepareChapter(content, c);
    c = { ...prepared, chapterId: content.chapters[prepared.chapterId!]!.next ?? null, completed: [...c.completed, prepared.chapterId!] };
  }
  if (c.chapterId !== chapterId) throw new Error(`Chapter '${chapterId}' is not part of the campaign`);
  return c;
}

/** 1-based position of a chapter in the campaign chain. */
export function chapterNumber(content: GameContent, chapterId: string): number {
  let n = 1;
  for (let id: string | undefined = content.firstChapter; id && id !== chapterId; n++) id = content.chapters[id]?.next;
  return n;
}
