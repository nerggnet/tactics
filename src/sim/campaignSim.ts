// Full-campaign simulation: plays every chapter in order with the AI on both sides,
// carrying the army over (levels, weapon wear, items, deaths) the way a real playthrough
// does. The player side follows a few "careful human" policies the AI lacks:
//
// - preparations: watch support conversations, promote with Mentor Crests, re-arm unarmed
//   units from the convoy, buy healing and better weapons, and deploy the strongest units;
// - optional recruits are talked into joining at the start of the battle;
// - the lord stays out of enemy reach, advances only onto safe tiles towards a seize or
//   arrive goal, and takes the goal as soon as it can;
// - a lost battle is retried (a new seed), like a player restarting the chapter.
//
// Deaths are permanent. Run it with `npm run sim`.

import { createBattle, skirmishBattle } from "../content/battle";
import { armoryFor, battleSlots, canStartSequel, deploySlotCount, marchOptions, finishChapter, finishSkirmish, newCampaign,
  newPrequel, newSeal, prepareChapter, START_GOLD, startSequel, type CampaignMode, type CampaignState, type RosterUnit } from "../content/campaign";
import type { GameContent } from "../content/load";
import { raiseBond, supportList } from "../content/supports";
import { buyItem, shopStock } from "../content/shop";
import { prepareSkirmish, type Skirmish } from "../content/skirmish";
import { decideAction } from "../engine/ai";
import { manhattan, posKey, samePos } from "../engine/grid";
import { forecast } from "../engine/combat";
import { canUseStaff, canWield, getItem, isConsumable, isWeapon, MAX_INVENTORY, weaponReaches } from "../engine/items";
import { armedAt, weaponChoices } from "../engine/siege";
import { computeMoveRange, shortestPath } from "../engine/movement";
import { canPromote, isPromotionItem, promote, promotionOptions } from "../engine/promotion";
import { apply } from "../engine/reducer";
import { advise, newTacticianMemory } from "../engine/tactician";
import type { Action } from "../engine/actions";
import type { GameState, ItemStack, Pos, UnitState } from "../engine/types";

/** An environment variable (the simulation runs under Node via Vitest). */
export const env = (name: string): string | undefined => (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env[name];

export type ChapterReport = {
  readonly chapterId: string;
  readonly attempts: number;
  readonly won: boolean;
  readonly turns: number;
  /** Units that died in the winning attempt (permanently). */
  readonly deaths: readonly string[];
  readonly deployed: number;
  readonly slots: number;
  readonly playerLevel: number;
  readonly enemyLevel: number;
  /** Alive units after the chapter. */
  readonly roster: number;
  /** Deployed units that had no usable weapon at the start (after re-arming). */
  readonly unarmed: readonly string[];
  /** Weapon uses carried by the army (inventories + convoy) after the chapter. */
  readonly weaponUses: number;
  readonly recruited: readonly string[];
  readonly promoted: readonly string[];
};

export type CampaignReport = {
  readonly chapters: readonly ChapterReport[];
  readonly finished: boolean;
  /** With `skirmishes`: how many were fought and won, and who fell in them. */
  readonly skirmishes?: { readonly fought: number; readonly won: number; readonly deaths: readonly string[] };
};

const TIER_BONUS = 20;

/** Effective level, counting a promotion as 20 levels. */
const effectiveLevel = (content: GameContent, u: { classId: string; level: number }) =>
  u.level + (content.data.classes[u.classId]?.tier === 2 ? TIER_BONUS : 0);

const usableWeapon = (content: GameContent, u: RosterUnit) =>
  u.inventory.some((s) => canWield(content.data, u as unknown as UnitState, s) || canUseStaff(content.data, u as unknown as UnitState, s));

/**
 * Which class a unit promotes into. Not a judgement of the better class: the choice is spread
 * over the army (by unit id), so the simulation exercises both branches of a promotion.
 */
function promotionChoice(content: GameContent, u: RosterUnit): string {
  const options = promotionOptions(content.data, u);
  const n = [...u.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return options[n % options.length]!;
}

/** Preparations (for the next chapter, or `skirmish`): promote, re-arm from the convoy, deploy the strongest. */
function prepare(content: GameContent, campaign: CampaignState, skirmish?: Skirmish): { prepared: CampaignState; promoted: string[] } {
  let c = skirmish ? prepareSkirmish(campaign, skirmish, START_GOLD) : prepareChapter(content, campaign);
  // Every support conversation that is ready gets watched (the first A for a unit wins).
  for (let ready = supportList(content, c).find((s) => s.ready); ready; ready = supportList(content, c).find((s) => s.ready)) {
    c = raiseBond(content, c, ready.support.key);
  }
  const data = content.data;
  const promoted: string[] = [];
  let convoy = [...c.convoy];
  let roster = [...c.roster];

  // Mentor Crests (in the convoy or an inventory) go to the highest-level eligible units.
  const seals = () => convoy.findIndex((s) => isPromotionItem(data, s.itemId));
  const eligible = roster
    .filter((u) => u.status === "alive" && canPromote(data, u as unknown as UnitState))
    .sort((a, b) => b.level - a.level);
  for (const u of eligible) {
    let i = seals();
    let fromInventory = -1;
    if (i < 0) fromInventory = u.inventory.findIndex((s) => isPromotionItem(data, s.itemId));
    if (i < 0 && fromInventory < 0) continue;
    const base = fromInventory >= 0 ? { ...u, inventory: u.inventory.filter((_, k) => k !== fromInventory) } : u;
    if (i >= 0) convoy = convoy.filter((_, k) => k !== i);
    const p = promote(data, { ...(base as unknown as UnitState), hp: base.stats.hp }, promotionChoice(content, u)).unit;
    roster = roster.map((r) => (r.id === u.id ? { ...base, classId: p.classId, level: p.level, exp: p.exp, stats: p.stats, weaponRanks: p.weaponRanks } : r));
    promoted.push(u.name);
  }

  // Re-arm: a unit without a usable weapon takes the strongest one it can wield.
  roster = roster.map((u) => {
    if (u.status !== "alive" || usableWeapon(content, u)) return u;
    const options = convoy
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => canWield(data, u as unknown as UnitState, s))
      .sort((a, b) => {
        const ia = getItem(data, a.s.itemId);
        const ib = getItem(data, b.s.itemId);
        return (isWeapon(ib) ? ib.might : 0) - (isWeapon(ia) ? ia.might : 0);
      });
    const pick = options[0];
    if (!pick) return u;
    convoy = convoy.filter((_, k) => k !== pick.i);
    const inventory = u.inventory.length < MAX_INVENTORY ? [pick.s, ...u.inventory] : [pick.s, ...u.inventory.slice(0, MAX_INVENTORY - 1)];
    return { ...u, inventory };
  });

  // Armoury: fresh basic weapons when worn down, and a Heal staff for healers.
  roster = roster.map((u) => {
    if (u.status !== "alive") return u;
    const asUnit = u as unknown as UnitState;
    const inv = [...u.inventory];
    const take = (id: string) => {
      if (inv.length < MAX_INVENTORY) inv.push({ itemId: id, uses: getItem(data, id).uses });
    };
    const offer = armoryFor(content, u);
    const weaponUses = inv.filter((st) => canWield(data, asUnit, st)).reduce((n, st) => n + st.uses, 0);
    const basicWeapon = offer.find((id) => isWeapon(getItem(data, id)));
    if (basicWeapon && weaponUses < 15) take(basicWeapon);
    if (offer.includes("heal") && !inv.some((st) => canUseStaff(data, asUnit, st))) take("heal");
    return { ...u, inventory: inv };
  });

  // Deploy the lords and then the strongest units; they shop first.
  const slots = battleSlots(content, c);
  const alive = roster.filter((u) => u.status === "alive");
  const order = [...alive.filter((u) => u.isLord), ...alive.filter((u) => !u.isLord).sort((a, b) => effectiveLevel(content, b) - effectiveLevel(content, a))];
  const deployment = order.slice(0, slots).map((u) => u.id);
  c = shop(content, { ...c, roster, convoy }, deployment);
  return { prepared: { ...c, deployment }, promoted };
}

/** Keeps this much gold back when buying weapons, for next chapter's healing. */
const RESERVE = 600;

/**
 * The shop: two healing items for each deployed unit (elixirs when the purse allows), then
 * for each in turn the strongest weapon on sale it can wield at full speed, if that beats
 * what it carries.
 */
function shop(content: GameContent, campaign: CampaignState, deployment: readonly string[]): CampaignState {
  const data = content.data;
  let c = campaign;
  const unit = (id: string) => c.roster.find((u) => u.id === id)!;
  const buy = (itemId: string, unitId: string) => {
    const r = buyItem(content, c, itemId, unitId);
    if (typeof r !== "string") c = r;
  };
  const stock = shopStock(content, c);
  const heals = (itemId: string) => {
    const item = getItem(data, itemId);
    return isConsumable(item) && item.heal !== undefined;
  };
  // Healing: up to two items each, elixirs once the purse is comfortable.
  for (const id of deployment) {
    for (let n = unit(id).inventory.filter((s) => heals(s.itemId)).length; n < 2; n++) {
      const rich = stock.includes("elixir") && (c.gold ?? 0) >= (getItem(data, "elixir").price ?? 0) + 2000;
      if (rich) buy("elixir", id);
      else if (stock.includes("vulnerary")) buy("vulnerary", id);
    }
  }
  const might = (itemId: string) => {
    const item = getItem(data, itemId);
    return isWeapon(item) ? item.might : 0;
  };
  // A heavier weapon than the unit can swing at full speed costs more than it gains.
  const light = (itemId: string, u: UnitState) => {
    const item = getItem(data, itemId);
    return isWeapon(item) && item.weight <= u.stats.con;
  };
  for (const id of deployment) {
    const u = unit(id) as unknown as UnitState;
    const best = Math.max(0, ...u.inventory.filter((s) => canWield(data, u, s)).map((s) => might(s.itemId)));
    const upgrade = stock
      .filter((itemId) => canWield(data, u, { itemId, uses: 1 }) && might(itemId) > best && light(itemId, u) && (getItem(data, itemId).price ?? Infinity) + RESERVE <= (c.gold ?? 0))
      .sort((a, b) => might(b) - might(a))[0];
    if (upgrade) buy(upgrade, id);
  }
  return c;
}

/** Talk-recruits join right away (as if the right unit walked over on turn 1). */
function recruitByTalk(state: GameState): { state: GameState; recruited: string[] } {
  const recruited: string[] = [];
  let units = state.units;
  for (const t of state.talks) {
    if (!t.recruitAs || !units.some((u) => u.id === t.fromId)) continue;
    const target = units.find((u) => u.id === t.toId);
    if (!target) continue;
    const { ai: _a, aiZone: _z, aiTriggered: _t, isBoss: _b, ...rest } = target;
    const joined: UnitState = { ...rest, id: t.recruitAs.id, faction: "player", growths: t.recruitAs.growths, weaponRanks: t.recruitAs.weaponRanks, exp: 0 };
    units = units.map((u) => (u.id === target.id ? joined : u));
    recruited.push(target.name);
  }
  return { state: { ...state, units, talks: [] }, recruited };
}

/** One battle played to the end by the simulation (the careful player against the AI). */
export function simulateBattle(content: GameContent, start: GameState, maxTurns = 40): GameState {
  return playBattle(content, start, maxTurns);
}

/** Plays one battle to the end with the AI on both sides (lord policy above). */
function playBattle(content: GameContent, start: GameState, maxTurns: number): GameState {
  let s: GameState = start;
  // Every battle starts from scratch: nothing the simulation remembers may carry over from
  // another battle (determinism.sim.ts).
  const memory = newTacticianMemory();
  const step = (a: Action) => {
    const before = s;
    const r = apply(content.data, s, a);
    if (!r.ok) throw new Error(`${a.type}: ${r.error}`);
    s = r.state;
    if (env("SIM_DEATHS")) {
      for (const u of before.units) {
        if (u.faction !== "player" || [...s.units, ...(s.escaped ?? [])].some((x) => x.id === u.id || x.carrying?.id === u.id)) continue;
        const by = before.units.find((x) => x.id === (a as { unitId?: string }).unitId);
        console.log(`DEATH ${u.name} by ${by?.classId ?? "?"} (${by?.name ?? "?"}) T${before.turn} hp${u.hp}/${u.stats.hp} def${u.stats.def}`);
      }
    }
    if (env("SIM_TRACE")) {
      const lord = before.units.find((u) => u.isLord);
      const after = lord && s.units.find((u) => u.id === lord.id);
      if (lord && (!after || after.hp < lord.hp)) {
        const by = before.units.find((u) => u.id === (a as { unitId?: string }).unitId);
        console.log(`T${before.turn} ${before.phase}: ${by?.name} ${a.type} → lord ${lord.hp}→${after?.hp ?? "DEAD"} at (${lord.pos.x},${lord.pos.y})`);
      }
    }
  };
  while (s.outcome === "ongoing" && s.turn <= maxTurns) {
    for (const id of s.units.filter((u) => u.faction === s.phase).map((u) => u.id)) {
      const u = s.units.find((x) => x.id === id);
      if (s.outcome !== "ongoing" || !u || u.hasActed) continue;
      step(u.faction !== "player" ? decideAction(content.data, s, id) : advise(content.data, s, id, memory).action);
    }
    if (s.outcome === "ongoing") step({ type: "end-phase" });
  }
  return s;
}

const weaponUses = (content: GameContent, stacks: readonly ItemStack[]) =>
  stacks.reduce((n, s) => n + (isWeapon(getItem(content.data, s.itemId)) ? s.uses : 0), 0);

/**
 * Plays the whole campaign. `resetOnDeath`: like many players, restart a chapter when anyone
 * dies (after `maxRetries` tries the losses are accepted); otherwise only a lost battle is
 * retried (ironman). `onChapter` sees each won chapter: as prepared, the battle's end, and
 * the campaign after it (used to make save fixtures).
 */
export function simulateCampaign(
  content: GameContent,
  seed: number,
  {
    maxRetries = 5,
    maxTurns = 40,
    resetOnDeath = false,
    mode = "classic" as CampaignMode,
    onChapter = undefined as ((prepared: CampaignState, final: GameState, next: CampaignState) => void) | undefined,
    /** Fight every skirmish that opens, once each (a lost one costs nothing). */
    skirmishes = false,
    /** Which of the campaign's routes to take at its forks (an index into `content.routes`). */
    route = 0,
    /** Play every side chapter that opens ("all": every one, whether its condition holds or not). */
    sides = false as boolean | "all",
    /** Go on into The Regent's Shadow (3.0) once the first campaign is won. */
    sequel = false,
    /** Play Before the Throne (4.0), the prequel, instead of the first campaign. */
    prequel = false,
    /** Play The Serpent Seal (5.0) instead of the first campaign. */
    seal = false,
  } = {},
): CampaignReport {
  let campaign = seal ? newSeal(content, mode) : prequel ? newPrequel(content, mode) : newCampaign(content, mode);
  const chapters: ChapterReport[] = [];
  const sk = { fought: 0, won: 0, deaths: [] as string[] };
  const road = seal && content.seal ? content.seal.routes[0]! : prequel && content.prequel ? content.prequel.routes[0]! : (content.routes[route] ?? content.routes[0]!);
  while (campaign.chapterId || (sequel && canStartSequel(content, campaign))) {
    if (!campaign.chapterId) campaign = startSequel(content, campaign);
    // At a fork, take the road this run follows (or first a side chapter, if they are played).
    const last = campaign.completed.at(-1);
    const forced = Object.values(content.chapters).filter((c) => c.side?.after === last && !campaign.completed.includes(c.id)).map((c) => c.id);
    const options = [...marchOptions(content, campaign), ...(sides === "all" ? forced : [])];
    const chapterId = (sides ? options.find((id) => content.chapters[id]!.side) : undefined) ?? options.find((id) => road.includes(id)) ?? campaign.chapterId!;
    campaign = { ...campaign, chapterId };
    const { prepared, promoted } = prepare(content, campaign);
    const deployed = prepared.roster.filter((u) => prepared.deployment!.includes(u.id));
    const unarmed = deployed.filter((u) => !usableWeapon(content, u)).map((u) => u.name);
    let final: GameState | null = null;
    let attempts = 0;
    let recruited: string[] = [];
    let enemyLevel = 0;
    let fallback: GameState | null = null;
    while (attempts < maxRetries && !final) {
      attempts++;
      const battle = recruitByTalk(createBattle(content, prepared, seed * 1000 + attempts * 7 + chapters.length));
      recruited = battle.recruited;
      const enemies = battle.state.units.filter((u) => u.faction === "enemy");
      enemyLevel = enemies.reduce((n, e) => n + effectiveLevel(content, e), 0) / Math.max(1, enemies.length);
      const end = playBattle(content, battle.state, maxTurns);
      if (env("SIM_DEBUG")) console.log(chapterId, attempts, end.outcome, end.turn, end.units.map((u) => `${u.faction[0]}:${u.name}:${u.hp}/${u.stats.hp}@${u.pos.x},${u.pos.y}`).join(" "));
      if (end.outcome !== "victory") continue;
      const out = [...end.units, ...(end.escaped ?? [])];
      const lost = deployed.some((u) => !out.some((e) => e.id === u.id || e.carrying?.id === u.id));
      if (!resetOnDeath || !lost) final = end;
      else fallback ??= end;
    }
    final ??= fallback;
    const slots = deploySlotCount(content, chapterId);
    const playerLevel = deployed.reduce((n, u) => n + effectiveLevel(content, u), 0) / Math.max(1, deployed.length);
    if (!final) {
      chapters.push({ chapterId, attempts, won: false, turns: 0, deaths: [], deployed: deployed.length, slots, playerLevel, enemyLevel, roster: deployed.length, unarmed, weaponUses: 0, recruited, promoted });
      return { chapters, finished: false };
    }
    const next = finishChapter(content, prepared, final);
    onChapter?.(prepared, final, next);
    const deaths = next.roster.filter((u) => u.diedIn === chapterId).map((u) => u.name);
    const alive = next.roster.filter((u) => u.status === "alive");
    chapters.push({
      chapterId,
      attempts,
      won: true,
      turns: final.turn,
      deaths,
      deployed: deployed.length,
      slots,
      playerLevel,
      enemyLevel,
      roster: alive.length,
      unarmed,
      weaponUses: weaponUses(content, [...alive.flatMap((u) => u.inventory), ...next.convoy]),
      recruited,
      promoted,
    });
    campaign = next;
    if (skirmishes) {
      for (const s of campaign.skirmishes ?? []) {
        const { prepared: ps } = prepare(content, campaign, s);
        const end = playBattle(content, skirmishBattle(content, ps), maxTurns);
        sk.fought++;
        if (end.outcome !== "victory") continue;
        sk.won++;
        const after = finishSkirmish(content, ps, end);
        sk.deaths.push(...after.roster.filter((u) => u.status === "dead" && campaign.roster.find((r) => r.id === u.id)?.status === "alive").map((u) => u.name));
        campaign = after;
      }
    }
  }
  return { chapters, finished: campaign.chapterId === null, ...(skirmishes ? { skirmishes: sk } : {}) };
}
