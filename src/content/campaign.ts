// Campaign state: the persistent army between chapters. Pure functions over plain
// data, so a campaign can be saved, loaded and tested like everything else.
//
// Flow per chapter:
//   prepared = prepareChapter(content, campaign)   // recruits join, chapter convoy items added
//   battle   = createBattle(content, prepared)
//   …play…
//   next     = finishChapter(content, prepared, finalBattleState)   // on victory
// A defeat simply retries from the unprepared `campaign` again.

import type { DialogueLine, ItemStack, RankType, Stats, UnitState } from "../engine/types";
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
  /** Units chosen in the preparations screen, in deploy order (only while preparing a chapter). */
  readonly deployment?: readonly string[];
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

/**
 * Living units that take the field, up to `slots`: the preparations screen's choice
 * if there is one, otherwise lords first, then roster order.
 */
export function deployedUnits(campaign: CampaignState, slots: number): RosterUnit[] {
  const alive = campaign.roster.filter((u) => u.status === "alive");
  if (campaign.deployment) {
    return campaign.deployment.flatMap((id) => alive.filter((u) => u.id === id)).slice(0, slots);
  }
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
  // Units being carried when the chapter ends are survivors too.
  const onField = final.units.flatMap((u) => (u.carrying ? [u, u.carrying] : [u]));
  const survivors = new Map(onField.filter((u) => u.faction === "player").map((u) => [u.id, u]));
  const grown = (u: RosterUnit, s: UnitState): RosterUnit => ({
    ...u,
    classId: s.classId,
    level: s.level,
    exp: s.exp,
    stats: s.stats,
    inventory: s.inventory,
    weaponRanks: s.weaponRanks,
  });

  const roster = prepared.roster.map((u): RosterUnit => {
    if (!deployed.has(u.id)) return u;
    const s = survivors.get(u.id);
    if (!s) return { ...u, status: "dead", diedIn: chapterId, inventory: [] };
    return grown(u, s);
  });
  // Characters recruited during the battle (e.g. by talking) join the roster.
  const known = new Set(roster.map((u) => u.id));
  const joined = [...survivors.values()].filter((s) => !known.has(s.id) && content.units[s.id]).map((s) => grown(recruit(content, s.id), s));

  return {
    chapterId: content.chapters[chapterId]!.next ?? null,
    roster: [...roster, ...joined],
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

/** Dialogue lines whose `if` / `unless` conditions hold for the army in `campaign`. */
export function linesFor(lines: readonly DialogueLine[], campaign: CampaignState): DialogueLine[] {
  const alive = new Set(campaign.roster.filter((u) => u.status === "alive").map((u) => u.id));
  return lines.filter((l) => (!l.if || alive.has(l.if)) && (!l.unless || !alive.has(l.unless)));
}

/** The epilogue: an ending for every survivor who has one, and the names of the fallen. */
export function epilogue(content: GameContent, campaign: CampaignState): { endings: Array<{ name: string; text: string }>; fallen: string[] } {
  const endings = campaign.roster.flatMap((u) => {
    const text = u.status === "alive" ? content.units[u.id]?.ending : undefined;
    return text ? [{ name: u.name, text }] : [];
  });
  return { endings, fallen: campaign.roster.filter((u) => u.status === "dead").map((u) => u.name) };
}

/**
 * A finished campaign for testing the ending (development): every playable character
 * recruited, those in `fallen` (unit ids) dead, every chapter completed.
 */
export function finishedCampaign(content: GameContent, fallen: readonly string[] = []): CampaignState {
  const chapters: string[] = [];
  for (let id: string | undefined = content.firstChapter; id; id = content.chapters[id]?.next) chapters.push(id);
  const ids = chapters.flatMap((id) => {
    const ch = content.chapters[id]!;
    const talked = ch.talks.flatMap((t) => (t.recruit ? [ch.enemies.find((e) => e.spawn === t.to)?.unit ?? ""] : []));
    return [...ch.recruits, ...talked].filter(Boolean);
  });
  const roster = [...new Set(ids)].map((id): RosterUnit => {
    const u = recruit(content, id);
    return fallen.includes(id) && !u.isLord ? { ...u, status: "dead", diedIn: chapters.at(-1)! } : u;
  });
  return { chapterId: null, roster, convoy: [], completed: chapters };
}

/** The last chapter of the campaign. */
export function lastChapter(content: GameContent): string {
  let id = content.firstChapter;
  while (content.chapters[id]!.next) id = content.chapters[id]!.next!;
  return id;
}
