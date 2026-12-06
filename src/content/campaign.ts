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
import { CONVOY_SIZE } from "../engine/act";
import type { GameContent } from "./load";
import { newSkirmishes, skirmishReward, type Skirmish } from "./skirmish";
import { chapterRank, RANKS, type ChapterRank } from "./records";
import { GROUND_SLOTS } from "./mapgen";
import { bondsAfterBattle, pairedEndings, type Bond } from "./supports";
import type { Trials, TrialsRun } from "./trials";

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
  /** Villages burned by raiders (absent in results from before 1.7). */
  readonly razed?: number;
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
  /** Skirmishes open on the world map (from the last victory). */
  readonly skirmishes?: readonly Skirmish[];
  /** The skirmish being fought (only while preparing or fighting one). */
  readonly skirmish?: Skirmish;
  /** New Game+: how many times this campaign has been started over from a finished one. */
  readonly plus?: number;
  /** A finished campaign's best rank in each chapter replayed (chapter select). */
  readonly bestRanks?: Readonly<Record<string, ChapterRank>>;
  /** Set on a finished campaign prepared to replay one of its chapters (`chapterId`). */
  readonly replay?: boolean;
  /** Challenge rules chosen at New Game (absent: none). */
  readonly rules?: CampaignRules;
  /** Ironman: the chapter where the campaign was lost (it is then over, `chapterId` null). */
  readonly lost?: string;
  /** The Regent's Shadow (3.0): this campaign went on into the follow-up (act 2). */
  readonly sequel?: boolean;
  /** Before the Throne (4.0): this campaign is the prequel (act 0), with its own army. */
  readonly prequel?: boolean;
  /** The Serpent Seal (5.0): this campaign is Varnhold's side of the war (act 3), with its own army. */
  readonly seal?: boolean;
  /** The Trials (3.5) of a finished campaign: the run in progress and the best floors. */
  readonly trials?: Trials;
  /** Only while choosing a new Trials run's squad: the run's seed, first level and day. */
  readonly trialsStart?: Pick<TrialsRun, "seed" | "level" | "daily">;
};

/** Challenge rules: Ironman (a chapter lost is the campaign lost; no Rewind), Frugal (no shop, no free Armory). */
export type CampaignRules = { readonly ironman?: boolean; readonly frugal?: boolean };

const stack = (content: GameContent, itemId: string): ItemStack => ({ itemId, uses: content.data.items[itemId]!.uses });

export type CampaignMode = "classic" | "casual" | "hard";

/** Gold a new campaign starts with: enough to stock the first chapter's healing. */
export const START_GOLD = 1200;

export function newCampaign(content: GameContent, mode: CampaignMode = "classic", rules: CampaignRules = {}): CampaignState {
  const chosen = rules.ironman || rules.frugal ? { rules } : {};
  return { chapterId: content.firstChapter, roster: [], convoy: [], completed: [], gold: START_GOLD, ...(mode !== "classic" ? { mode } : {}), ...chosen };
}

/**
 * Before the Throne (4.0): a new campaign of the prequel, twenty years before the first. Its
 * own army joins in its chapters; modes and challenge rules work as for the first campaign.
 */
export function newPrequel(content: GameContent, mode: CampaignMode = "classic", rules: CampaignRules = {}): CampaignState {
  if (!content.prequel) throw new Error("No prequel in this content");
  return { ...newCampaign(content, mode, rules), chapterId: content.prequel.first, prequel: true };
}

/**
 * The Serpent Seal (5.0): a new campaign of Varnhold's side of the war, led by Prince Caius.
 * Like the prequel, its army is its own; modes and challenge rules work as usual.
 */
export function newSeal(content: GameContent, mode: CampaignMode = "classic", rules: CampaignRules = {}): CampaignState {
  if (!content.seal) throw new Error("No Serpent Seal in this content");
  return { ...newCampaign(content, mode, rules), chapterId: content.seal.first, seal: true };
}

/** Which campaign this is: the first (perhaps gone on into the Shadow), the prequel, or the Seal. */
export const storyOf = (campaign: CampaignState): "main" | "prequel" | "seal" => (campaign.seal ? "seal" : campaign.prequel ? "prequel" : "main");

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

/**
 * New Game+: a new campaign from a finished one. Support ranks (and points) carry over, the
 * purse starts twice as full, and `plus` counts up (enemies grow with it). Units start fresh.
 */
export function newGamePlus(content: GameContent, finished: CampaignState, mode: CampaignMode, rules: CampaignRules = {}): CampaignState {
  const plus = (finished.plus ?? 0) + 1;
  return { ...newCampaign(content, mode, rules), gold: START_GOLD * 2, plus, ...(finished.bonds ? { bonds: finished.bonds } : {}) };
}

/** Gold the new kings send with their letter, for The Regent's Shadow. */
export const SEQUEL_GOLD = 5000;

/** Whether a finished campaign can go on into The Regent's Shadow (not yet started, not lost). */
export function canStartSequel(content: GameContent, campaign: CampaignState): boolean {
  return content.sequel !== null && campaign.chapterId === null && !campaign.sequel && !campaign.prequel && !campaign.seal && !campaign.lost && !campaign.replay;
}

/** Whether a campaign has finished The Regent's Shadow too. */
export function sequelFinished(content: GameContent, campaign: CampaignState): boolean {
  return campaign.sequel === true && campaign.chapterId === null && content.sequel !== null;
}

/**
 * The Regent's Shadow (3.0): a finished campaign goes on, a year later, with the army as it
 * ended (levels, items, supports; whoever fell stays fallen). Open skirmishes close; the kings'
 * gold fills the purse.
 */
export function startSequel(content: GameContent, finished: CampaignState): CampaignState {
  if (!content.sequel) throw new Error("No sequel in this content");
  const { skirmishes: _s, skirmish: _k, deployment: _d, replay: _r, trials, ...rest } = finished;
  // A Trials run doesn't go on into the Shadow; its best floors do.
  const { run: _run, ...kept } = trials ?? {};
  return { ...rest, ...(trials ? { trials: kept } : {}), chapterId: content.sequel.first, sequel: true, gold: (finished.gold ?? 0) + SEQUEL_GOLD };
}

/** Ironman: the campaign once a chapter is lost — over, remembering where. */
export function loseCampaign(campaign: CampaignState, chapterId: string): CampaignState {
  const { deployment: _d, skirmishes: _s, ...rest } = campaign;
  return { ...rest, chapterId: null, lost: chapterId };
}

/** The chapters a finished campaign can replay (chapter select): every one it won, in order. */
export function replayable(content: GameContent, campaign: CampaignState): string[] {
  if (campaign.chapterId !== null || campaign.lost) return [];
  return campaign.completed.filter((id, i, all) => content.chapters[id] && all.indexOf(id) === i);
}

/** A finished campaign prepared to replay `chapterId` with its army as it ended (no recruits, no convoy items). */
export function prepareReplay(campaign: CampaignState, chapterId: string): CampaignState {
  const { deployment: _d, skirmish: _s, ...rest } = campaign;
  return { ...rest, chapterId, replay: true };
}

/**
 * After a replay is won: the finished campaign as it was, with the chapter's best rank kept.
 * Nothing else changes (deaths, experience and items in a replay don't count).
 */
export function finishReplay(
  content: GameContent,
  campaign: CampaignState,
  chapterId: string,
  result: { turns: number; fallen: number },
): { campaign: CampaignState; rank: ChapterRank; best: ChapterRank } {
  const rank = chapterRank(content.chapters[chapterId]!.par, result);
  const old = campaign.bestRanks?.[chapterId];
  const best = old && RANKS.indexOf(old) <= RANKS.indexOf(rank) ? old : rank;
  return { campaign: { ...campaign, bestRanks: { ...campaign.bestRanks, [chapterId]: best } }, rank, best };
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
    // A chapter's `lord` leads this campaign, even if they're no lord elsewhere (Caius).
    roster: [...campaign.roster, ...chapter.recruits.filter((id) => !known.has(id)).map((id) => ({ ...recruit(content, id), ...(chapter.lord === id ? { isLord: true } : {}) }))],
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

/** What a finished battle leaves for the campaign. */
export type BattleEnd = Pick<GameState, "units" | "convoy" | "cheated" | "fallenItems" | "instantLevel" | "turn" | "tally" | "bonds" | "gold" | "rng" | "escaped"> &
  Partial<Pick<GameState, "villages">>;

/** Deploy slots of the battle `prepared` is for: a skirmish's place, or the chapter. */
export function battleSlots(content: GameContent, prepared: CampaignState): number {
  if (prepared.skirmish?.ground) return GROUND_SLOTS;
  return deploySlotCount(content, prepared.skirmish?.at ?? prepared.chapterId!);
}

/**
 * The roster after a won battle at `where`: survivors keep their growth and items, deployed
 * units that are no longer on the field have fallen for good (in Casual mode they return with
 * the stats they had before it and their items), and everyone deployed adds the battle to
 * their records (a chapter only for chapters). Characters recruited in it join.
 */
export function rosterAfterBattle(
  content: GameContent,
  prepared: CampaignState,
  final: BattleEnd,
  where: string,
  chapter: boolean,
): { roster: RosterUnit[]; fallen: number } {
  const deployed = new Set(deployedUnits(prepared, battleSlots(content, prepared)).map((u) => u.id));
  // Units being carried when the battle ends are survivors too, and so are those who escaped.
  const onField = [...final.units, ...(final.escaped ?? [])].flatMap((u) => (u.carrying ? [u, u.carrying] : [u]));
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
    const u = withRecords(unit, final.tally?.[unit.id], chapter);
    const s = survivors.get(u.id);
    // A fallen unit's items went to the convoy when it fell (see the engine's attack); in
    // Casual mode they stayed with the unit (saves from before that have none here).
    if (!s && prepared.mode === "casual") return { ...u, inventory: final.fallenItems?.find((f) => f.unitId === u.id)?.items ?? [] };
    if (!s) return { ...u, status: "dead", diedIn: where, inventory: [] };
    return grown(u, s);
  });
  // Characters recruited during the battle (e.g. by talking) join the roster.
  const known = new Set(roster.map((u) => u.id));
  const joined = [...survivors.values()]
    .filter((s) => !known.has(s.id) && content.units[s.id])
    .map((s) => grown(withRecords(recruit(content, s.id), final.tally?.[s.id], chapter), s));
  return { roster: [...roster, ...joined], fallen: [...deployed].filter((id) => !survivors.has(id)).length };
}

/**
 * After a chapter is won: the roster (see rosterAfterBattle), the convoy as the battle left it
 * (in Classic and Hard it holds the fallen units' items), the chapter's reward, its result for
 * the rank, and new skirmishes in place of any not fought.
 */
export function finishChapter(content: GameContent, prepared: CampaignState, final: BattleEnd): CampaignState {
  const chapterId = prepared.chapterId!;
  const { roster, fallen } = rosterAfterBattle(content, prepared, final, chapterId, true);
  const bonds = bondsAfterBattle(prepared, final.bonds);
  // The battle carries the purse (villages add to it); winning adds the chapter's reward.
  const gold = (final.gold ?? prepared.gold ?? 0) + content.chapters[chapterId]!.gold;

  // A chapter's reward item goes to the convoy, or to the lord if the convoy is full.
  const reward = content.chapters[chapterId]!.reward;
  const prize = reward ? stack(content, reward) : null;
  const toConvoy = prize !== null && final.convoy.length < CONVOY_SIZE;
  const toLord = prize !== null && !toConvoy;
  const next: CampaignState = {
    chapterId: content.chapters[chapterId]!.next ?? null,
    roster: toLord ? roster.map((u) => (u.isLord && u.status === "alive" && u.inventory.length < MAX_INVENTORY ? { ...u, inventory: [...u.inventory, prize] } : u)) : roster,
    convoy: toConvoy ? [...final.convoy, prize] : final.convoy,
    completed: [...prepared.completed, chapterId],
    history: [...(prepared.history ?? []), { chapterId, turns: final.turn, fallen, razed: (final.villages ?? []).filter((v) => v.razed).length }],
    ...(bonds ? { bonds } : {}),
    gold,
    ...(prepared.cheated || final.cheated ? { cheated: true } : {}),
    ...(prepared.mode ? { mode: prepared.mode } : {}),
    // New Game+ and the challenge rules hold for the whole campaign.
    ...(prepared.plus ? { plus: prepared.plus } : {}),
    ...(prepared.rules ? { rules: prepared.rules } : {}),
    ...(prepared.sequel ? { sequel: true } : {}),
    ...(prepared.prequel ? { prequel: true } : {}),
    ...(prepared.seal ? { seal: true } : {}),
    ...(prepared.bestRanks ? { bestRanks: prepared.bestRanks } : {}),
    // The Trials' best floors outlast The Regent's Shadow, played after them.
    ...(prepared.trials ? { trials: prepared.trials } : {}),
    ...(final.instantLevel ? { instantLevel: true } : {}),
  };
  const skirmishes = newSkirmishes(content, next, final.rng);
  return skirmishes.length > 0 ? { ...next, skirmishes } : next;
}

/**
 * After a skirmish is won: the roster (deaths count as in chapters), the convoy, the reward,
 * and the skirmish closed. The next chapter stays the same.
 */
export function finishSkirmish(content: GameContent, prepared: CampaignState, final: BattleEnd): CampaignState {
  const s = prepared.skirmish!;
  const { roster } = rosterAfterBattle(content, prepared, final, s.at, false);
  const bonds = bondsAfterBattle(prepared, final.bonds);
  const { skirmish: _s, deployment: _d, skirmishes: open, ...rest } = prepared;
  const left = (open ?? []).filter((x) => !(x.at === s.at && x.seed === s.seed));
  return {
    ...rest,
    roster,
    convoy: final.convoy,
    gold: (final.gold ?? prepared.gold ?? 0) + skirmishReward(prepared, s),
    ...(bonds ? { bonds } : {}),
    ...(left.length > 0 ? { skirmishes: left } : {}),
    ...(prepared.cheated || final.cheated ? { cheated: true } : {}),
    ...(final.instantLevel ? { instantLevel: true } : {}),
  };
}

/** A unit's records with what it did in a battle (and one more chapter, for chapters). */
function withRecords(u: RosterUnit, tally: Tally | undefined, chapter: boolean): RosterUnit {
  const r = u.records ?? { chapters: 0, combats: 0, kills: 0 };
  return { ...u, records: { chapters: r.chapters + (chapter ? 1 : 0), combats: r.combats + (tally?.combats ?? 0), kills: r.kills + (tally?.kills ?? 0) } };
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
export function fallenInBattle(content: GameContent, prepared: CampaignState, final: Pick<GameState, "units" | "escaped">): RosterUnit[] {
  const onField = new Set([...final.units, ...(final.escaped ?? [])].flatMap((u) => (u.carrying ? [u.id, u.carrying.id] : [u.id])));
  return deployedUnits(prepared, battleSlots(content, prepared)).filter((u) => !onField.has(u.id));
}

/**
 * A campaign positioned at `chapterId` with everyone recruited so far and no battles fought,
 * along the first route through it (for ?chapter= in development and for tests). A side
 * chapter is reached from the chapter it follows.
 */
export function campaignAt(content: GameContent, chapterId: string): CampaignState {
  const via = content.chapters[chapterId]?.side?.after;
  const inSequel = content.sequel?.routes.find((r) => r.includes(via ?? chapterId));
  const inPrequel = content.prequel?.routes.find((r) => r.includes(via ?? chapterId));
  const inSeal = content.seal?.routes.find((r) => r.includes(via ?? chapterId));
  const route = inSequel ?? inPrequel ?? inSeal ?? content.routes.find((r) => r.includes(via ?? chapterId));
  if (!route) throw new Error(`Chapter '${chapterId}' is not part of the campaign`);
  // The sequel starts from a finished campaign (everyone recruited on the first road).
  let c = inSequel ? startSequel(content, finishedCampaign(content)) : inPrequel ? newPrequel(content) : inSeal ? newSeal(content) : newCampaign(content);
  for (const id of route.slice(0, route.indexOf(via ?? chapterId) + (via ? 1 : 0))) {
    const prepared = prepareChapter(content, { ...c, chapterId: id });
    c = { ...prepared, completed: [...c.completed, id] };
  }
  return { ...c, chapterId };
}

/**
 * 1-based position of a chapter in the campaign (the same on every route through it); a side
 * chapter has the number of the chapter it follows.
 */
export function chapterNumber(content: GameContent, chapterId: string): number {
  const id = content.chapters[chapterId]?.side?.after ?? chapterId;
  for (const route of content.routes) if (route.includes(id)) return route.indexOf(id) + 1;
  // The Regent's Shadow numbers on from the first campaign's last chapter.
  for (const route of content.sequel?.routes ?? []) if (route.includes(id)) return content.routes[0]!.length + route.indexOf(id) + 1;
  // Before the Throne and the Serpent Seal number their own chapters from 1.
  for (const route of [...(content.prequel?.routes ?? []), ...(content.seal?.routes ?? [])]) if (route.includes(id)) return route.indexOf(id) + 1;
  return 1;
}

/** How a chapter is numbered on screen: "7", or "7x" for the side chapter after chapter 7. */
export function chapterTag(content: GameContent, chapterId: string): string {
  return `${chapterNumber(content, chapterId)}${content.chapters[chapterId]?.side ? "x" : ""}`;
}

/** The chapters in campaign order, following `next` (the first route). */
export function chapterOrder(content: GameContent): string[] {
  return [...content.routes[0]!];
}

/** Whether side chapter `chapterId`'s condition holds for the army in `campaign`. */
export function sideUnlocked(content: GameContent, campaign: CampaignState, chapterId: string): boolean {
  const unlock = content.chapters[chapterId]?.side?.unlock;
  if (!unlock) return true;
  if ("alive" in unlock) return campaign.roster.some((u) => u.id === unlock.alive && u.status === "alive");
  return campaign.history?.find((h) => h.chapterId === unlock.villagesSaved)?.razed === 0;
}

/**
 * The chapters the army may march to next, from the world map: where the last chapter won
 * leads (more than one at a fork), and any side chapter that opened with it. The campaign's
 * own `chapterId` is always among them.
 */
export function marchOptions(content: GameContent, campaign: CampaignState): string[] {
  const here = campaign.chapterId;
  if (!here) return [];
  const last = content.chapters[campaign.completed.at(-1) ?? ""];
  const sides = last
    ? Object.values(content.chapters)
        .filter((c) => c.side?.after === last.id && !campaign.completed.includes(c.id) && sideUnlocked(content, campaign, c.id))
        .map((c) => c.id)
    : [];
  const options = last ? [...(last.next ? [last.next] : []), ...last.branches, ...sides] : [];
  return options.includes(here) ? options : [here];
}

/** Where a chapter falls in the campaign: its number, and half a step more for a side chapter (after the one it follows). */
const placeOf = (content: GameContent, chapterId: string): number => chapterNumber(content, chapterId) + (content.chapters[chapterId]?.side ? 0.5 : 0);

/** For each playable character, where they can first join (on any route; see placeOf). */
function joinNumber(content: GameContent): Map<string, number> {
  const joins = new Map<string, number>();
  for (const ch of Object.values(content.chapters)) {
    const talked = ch.talks.flatMap((t) => (t.recruit ? [ch.enemies.find((e) => e.spawn === t.to)?.unit] : []));
    const n = placeOf(content, ch.id);
    for (const u of [...ch.recruits, ...talked]) if (u && n < (joins.get(u) ?? Infinity)) joins.set(u, n);
  }
  return joins;
}

/**
 * A chapter's intro or outro as it plays for the army in `campaign`: `if` / `unless` / `after`
 * conditions are applied, and a line spoken by a character who could be in the army by
 * now but isn't (fallen, never recruited, or met only on another route) goes to its first
 * `fallback` still in the army, or is skipped. Characters not met yet speak freely (as
 * non-player characters).
 */
export function chapterLines(content: GameContent, chapterId: string, part: "intro" | "outro", campaign: CampaignState): DialogueLine[] {
  const at = placeOf(content, chapterId);
  const joins = joinNumber(content);
  const alive = new Set(campaign.roster.filter((u) => u.status === "alive").map((u) => u.id));
  const won = new Set(campaign.completed);
  const idByName = new Map(Object.values(content.units).map((u) => [u.name, u.id]));
  const missing = (id: string): boolean => {
    const j = joins.get(id);
    const met = j !== undefined && (at > j || (at === j && part === "outro"));
    return met && !alive.has(id);
  };
  const shown = content.chapters[chapterId]![part].filter(
    (l) => !(l.if && !alive.has(l.if)) && !(l.unless && alive.has(l.unless)) && !(l.after && !won.has(l.after)),
  );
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
    // After The Regent's Shadow, everyone who saw it through gets that ending instead.
    const def = content.units[u.id];
    // A side chapter of the Shadow that this campaign won may tell this character's ending.
    const side = Object.values(content.chapters).find((c) => c.sideEnding?.unit === u.id && campaign.completed.includes(c.id))?.sideEnding?.text;
    const own = campaign.seal ? (def?.sealEnding ?? def?.ending) : sequelFinished(content, campaign) ? (side ?? def?.sequelEnding ?? def?.ending) : def?.ending;
    const text = inPair.has(u.id) ? undefined : own;
    return text ? [{ name: u.name, text, unitIds: [u.id] }] : [];
  });
  return { endings, fallen: campaign.roster.filter((u) => u.status === "dead").map((u) => u.name) };
}

/**
 * A finished campaign for testing the ending (development): every playable character
 * recruited on the route (the first by default), side chapters included, those in `fallen`
 * (unit ids) dead, every chapter of it completed.
 */
export function finishedCampaign(content: GameContent, fallen: readonly string[] = [], route = 0): CampaignState {
  // The route's chapters, each followed by any side chapter after it (all played).
  const chapters = (content.routes[route] ?? content.routes[0]!).flatMap((id) => [
    id,
    ...Object.values(content.chapters).filter((c) => c.side?.after === id).map((c) => c.id),
  ]);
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

/** The last chapter of the campaign (of The Regent's Shadow, for a campaign that went on into it). */
export function lastChapter(content: GameContent, campaign?: CampaignState): string {
  if (campaign?.sequel && content.sequel) return content.sequel.routes[0]!.at(-1)!;
  if (campaign?.prequel && content.prequel) return content.prequel.routes[0]!.at(-1)!;
  if (campaign?.seal && content.seal) return content.seal.routes[0]!.at(-1)!;
  return content.routes[0]!.at(-1)!;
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
