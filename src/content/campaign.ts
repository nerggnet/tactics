// Campaign state: the persistent army between chapters. Pure functions over plain
// data, so a campaign can be saved, loaded and tested like everything else.
//
// Flow per chapter:
//   prepared = prepareChapter(content, campaign)   // recruits join, chapter convoy items added
//   battle   = createBattle(content, prepared)
//   …play…
//   next     = finishChapter(content, prepared, finalBattleState)   // on victory
// A defeat simply retries from the unprepared `campaign` again.

import type { DialogueLine, GameState, ItemStack, RankType, Stats, Tally, UnitState } from "../engine/types";
import { getItem, isStaff, isWeapon, MAX_INVENTORY, meetsRank } from "../engine/items";
import type { GameContent } from "./load";
import { bondsAfterBattle, pairedEndings, type Bond } from "./supports";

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
  /** What the unit has done in the campaign (absent until its first chapter). */
  readonly records?: UnitRecords;
};

/** A unit's campaign records: chapters fought, and its tally over all of them. */
export type UnitRecords = Tally & { readonly chapters: number };

/** How a won chapter went, for its rank. */
export type ChapterResult = {
  readonly chapterId: string;
  /** The turn on which it was won. */
  readonly turns: number;
  /** Deployed units who fell (in Casual mode they came back). */
  readonly fallen: number;
};

export type CampaignState = {
  /** The chapter to play next; null once the campaign is complete. */
  readonly chapterId: string | null;
  readonly roster: readonly RosterUnit[];
  readonly convoy: readonly ItemStack[];
  /** Chapters won, in order. */
  readonly completed: readonly string[];
  /**
   * Casual mode: units who fall rejoin after the chapter (with the stats they had before
   * it and the items they had when they fell). Hard: as Classic, against stronger enemies. Absent means Classic:
   * fallen units are gone for good.
   */
  readonly mode?: "casual" | "hard";
  /** True once a battle in this campaign was changed with the developer console. */
  readonly cheated?: boolean;
  /** Cheat (console `instantlevel`): every action that gives EXP gives a level, in every battle. */
  readonly instantLevel?: boolean;
  /** Units chosen in the preparations screen, in deploy order (only while preparing a chapter). */
  readonly deployment?: readonly string[];
  /** Every chapter won, in order (absent in campaigns from before 1.1 until their next victory). */
  readonly history?: readonly ChapterResult[];
  /** Support pairs' points and ranks, by pair key (content/supports.ts); absent until the first points. */
  readonly bonds?: Readonly<Record<string, Bond>>;
  /** The army's gold (absent in campaigns from before 1.3, which get START_GOLD at their next chapter). */
  readonly gold?: number;
};

const stack = (content: GameContent, itemId: string): ItemStack => ({ itemId, uses: content.data.items[itemId]!.uses });

export type CampaignMode = "classic" | "casual" | "hard";

/** Gold a new campaign starts with: enough to stock the first chapter's healing. */
export const START_GOLD = 1200;

export function newCampaign(content: GameContent, mode: CampaignMode = "classic"): CampaignState {
  return { chapterId: content.firstChapter, roster: [], convoy: [], completed: [], gold: START_GOLD, ...(mode !== "classic" ? { mode } : {}) };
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
    // A campaign from before gold (1.3) gets the starting purse once; from then on it always has `gold`.
    gold: campaign.gold ?? START_GOLD,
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
 * no longer on the field have fallen for good (in Casual mode they return with the stats
 * they had before the chapter and their items), and the convoy is taken from the battle —
 * in Classic and Hard it holds the fallen units' items.
 */
export function finishChapter(
  content: GameContent,
  prepared: CampaignState,
  final: Pick<GameState, "units" | "convoy" | "cheated" | "fallenItems" | "instantLevel" | "turn" | "tally" | "bonds" | "gold">,
): CampaignState {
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

  const roster = prepared.roster.map((unit): RosterUnit => {
    if (!deployed.has(unit.id)) return unit;
    const u = withRecords(unit, final.tally?.[unit.id]);
    const s = survivors.get(u.id);
    // A fallen unit's items went to the convoy when it fell (see the engine's attack); in
    // Casual mode they stayed with the unit (saves from before that have none here).
    if (!s && prepared.mode === "casual") return { ...u, inventory: final.fallenItems?.find((f) => f.unitId === u.id)?.items ?? [] };
    if (!s) return { ...u, status: "dead", diedIn: chapterId, inventory: [] };
    return grown(u, s);
  });
  // Characters recruited during the battle (e.g. by talking) join the roster.
  const known = new Set(roster.map((u) => u.id));
  const joined = [...survivors.values()]
    .filter((s) => !known.has(s.id) && content.units[s.id])
    .map((s) => grown(withRecords(recruit(content, s.id), final.tally?.[s.id]), s));
  const fallen = [...deployed].filter((id) => !survivors.has(id)).length;
  const bonds = bondsAfterBattle(prepared, final.bonds);
  // The battle carries the purse (villages add to it); winning adds the chapter's reward.
  const gold = (final.gold ?? prepared.gold ?? 0) + content.chapters[chapterId]!.gold;

  return {
    chapterId: content.chapters[chapterId]!.next ?? null,
    roster: [...roster, ...joined],
    convoy: final.convoy,
    completed: [...prepared.completed, chapterId],
    history: [...(prepared.history ?? []), { chapterId, turns: final.turn, fallen }],
    ...(bonds ? { bonds } : {}),
    gold,
    ...(prepared.cheated || final.cheated ? { cheated: true } : {}),
    ...(prepared.mode ? { mode: prepared.mode } : {}),
    ...(final.instantLevel ? { instantLevel: true } : {}),
  };
}

/** A unit's records with one more chapter, and what it did in it. */
function withRecords(u: RosterUnit, tally: Tally | undefined): RosterUnit {
  const r = u.records ?? { chapters: 0, combats: 0, kills: 0 };
  return { ...u, records: { chapters: r.chapters + 1, combats: r.combats + (tally?.combats ?? 0), kills: r.kills + (tally?.kills ?? 0) } };
}

/**
 * The campaign with the campaign-wide cheats as the battle left them (the console switches
 * them in a battle): for replaying a chapter after a defeat or a restart.
 */
export function withBattleCheats(campaign: CampaignState, battle: Pick<GameState, "instantLevel">): CampaignState {
  const { instantLevel: _, ...rest } = campaign;
  return battle.instantLevel ? { ...rest, instantLevel: true } : rest;
}

/** Deployed units who fell in the battle (in Casual mode they return after the chapter). */
export function fallenInBattle(content: GameContent, prepared: CampaignState, final: { readonly units: readonly UnitState[] }): RosterUnit[] {
  const onField = new Set(final.units.flatMap((u) => (u.carrying ? [u.id, u.carrying.id] : [u.id])));
  return deployedUnits(prepared, deploySlotCount(content, prepared.chapterId!)).filter((u) => !onField.has(u.id));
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

/** The chapters in campaign order. */
export function chapterOrder(content: GameContent): string[] {
  const order: string[] = [];
  for (let id: string | undefined = content.firstChapter; id && !order.includes(id); id = content.chapters[id]?.next) order.push(id);
  return order;
}

/** For each playable character, the index (in campaign order) of the chapter where they can join. */
function joinIndex(content: GameContent): Map<string, number> {
  const joins = new Map<string, number>();
  chapterOrder(content).forEach((id, i) => {
    const ch = content.chapters[id]!;
    const talked = ch.talks.flatMap((t) => (t.recruit ? [ch.enemies.find((e) => e.spawn === t.to)?.unit] : []));
    for (const u of [...ch.recruits, ...talked]) if (u && !joins.has(u)) joins.set(u, i);
  });
  return joins;
}

/**
 * A chapter's intro or outro as it plays for the army in `campaign`: `if` / `unless`
 * conditions are applied, and a line spoken by a character who could be in the army by
 * now but isn't (fallen, or never recruited) goes to its first `fallback` still in the
 * army, or is skipped. Characters not met yet speak freely (as non-player characters).
 */
export function chapterLines(content: GameContent, chapterId: string, part: "intro" | "outro", campaign: CampaignState): DialogueLine[] {
  const at = chapterOrder(content).indexOf(chapterId);
  const joins = joinIndex(content);
  const alive = new Set(campaign.roster.filter((u) => u.status === "alive").map((u) => u.id));
  const idByName = new Map(Object.values(content.units).map((u) => [u.name, u.id]));
  const missing = (id: string): boolean => {
    const j = joins.get(id);
    const met = j !== undefined && (at > j || (at === j && part === "outro"));
    return met && !alive.has(id);
  };
  const shown = content.chapters[chapterId]![part].filter((l) => !(l.if && !alive.has(l.if)) && !(l.unless && alive.has(l.unless)));
  const out: DialogueLine[] = [];
  shown.forEach((l, i) => {
    const id = idByName.get(l.speaker);
    if (!id || !missing(id)) return void out.push(l);
    // A stand-in shouldn't answer themselves: skip whoever speaks right before or after.
    const neighbours = new Set([out.at(-1)?.speaker, shown[i + 1]?.speaker]);
    const stand = l.fallback?.map((f) => content.units[f]!).find((u) => alive.has(u.id) && !neighbours.has(u.name));
    if (stand) out.push({ ...l, speaker: stand.name });
  });
  return out;
}

/**
 * The epilogue: an ending for every survivor who has one (a pair at support rank A shares
 * one, in place of their own), and the names of the fallen. `unitIds` are whose ending it is.
 */
export function epilogue(
  content: GameContent,
  campaign: CampaignState,
): { endings: Array<{ name: string; text: string; unitIds: string[] }>; fallen: string[] } {
  const paired = pairedEndings(content, campaign);
  const inPair = new Set(paired.flatMap((s) => [...s.units]));
  const name = (id: string) => campaign.roster.find((u) => u.id === id)?.name ?? id;
  const endings = campaign.roster.flatMap((u) => {
    if (u.status !== "alive") return [];
    const pair = paired.find((s) => s.units[0] === u.id);
    if (pair) return [{ name: `${name(pair.units[0])} and ${name(pair.units[1])}`, text: pair.ending, unitIds: [...pair.units] }];
    const text = inPair.has(u.id) ? undefined : content.units[u.id]?.ending;
    return text ? [{ name: u.name, text, unitIds: [u.id] }] : [];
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

/**
 * The armoury in preparations: basic weapons and the Heal staff, free and unlimited, so weapon
 * wear never leaves the army empty-handed. Anything better, and healing items, cost gold in
 * the shop (content/shop.ts).
 */
export const ARMORY: readonly string[] = ["iron_sword", "iron_lance", "iron_axe", "iron_bow", "fire", "shade", "spark", "heal"];

/** Armoury items `unit` can use (its class and weapon rank allow them). */
export function armoryFor(content: GameContent, unit: RosterUnit): string[] {
  return ARMORY.filter((id) => {
    const item = getItem(content.data, id);
    if (isWeapon(item)) return meetsRank(content.data, unit as unknown as UnitState, item.kind, item.rank);
    if (isStaff(item)) return meetsRank(content.data, unit as unknown as UnitState, "staff", item.rank);
    return true;
  });
}

/** Takes an armoury item for a unit; an error message if it can't. */
export function takeFromArmory(content: GameContent, campaign: CampaignState, unitId: string, itemId: string): CampaignState | string {
  const unit = campaign.roster.find((u) => u.id === unitId && u.status === "alive");
  if (!unit) return "No such unit";
  if (!armoryFor(content, unit).includes(itemId)) return `${unit.name} can't use that`;
  if (unit.inventory.length >= MAX_INVENTORY) return `${unit.name} can't carry more`;
  const roster = campaign.roster.map((u) => (u.id === unitId ? { ...u, inventory: [...u.inventory, stack(content, itemId)] } : u));
  return { ...campaign, roster };
}
