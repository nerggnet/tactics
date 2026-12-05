// The Forge (3.4), in the preparations screen: gold buys a weapon +1 Mt, +5 Hit or +5 Crit,
// up to FORGE_STEPS steps. A forged weapon keeps its uses, can't be sold, and shows "+n"
// after its name. Frugal shuts it with the shop.

import { forgeSteps, getItem, isWeapon } from "../engine/items";
import type { Forge, ItemStack } from "../engine/types";
import type { CampaignState } from "./campaign";
import type { GameContent } from "./load";

export const FORGE_STEPS = 5;
export type ForgeKind = keyof Forge;
export const FORGE_KINDS: readonly ForgeKind[] = ["might", "hit", "crit"];
/** What one step adds. */
export const FORGE_GAIN: Readonly<Record<ForgeKind, number>> = { might: 1, hit: 5, crit: 5 };
/** A weapon without a price (a unique one) is forged as if it cost this. */
const UNPRICED = 2000;

/** Whether the item in `stack` can be forged at all (weapons, not staves or items). */
export function forgeable(content: GameContent, stack: ItemStack): boolean {
  return isWeapon(getItem(content.data, stack.itemId));
}

/** The price of the next step for `stack`, or null if it can't be forged any further. */
export function forgeCost(content: GameContent, stack: ItemStack): number | null {
  if (!forgeable(content, stack)) return null;
  const step = forgeSteps(stack.forge) + 1;
  if (step > FORGE_STEPS) return null;
  const price = getItem(content.data, stack.itemId).price ?? UNPRICED;
  // Each step costs more: 200 gold plus a fifth of the weapon's price, times the step.
  return Math.round((step * (200 + price / 5)) / 10) * 10;
}

/** Forges item `index` of a unit's inventory (or the convoy, with `unitId` null); an error message if it can't. */
export function forgeItem(content: GameContent, campaign: CampaignState, unitId: string | null, index: number, kind: ForgeKind): CampaignState | string {
  if (campaign.rules?.frugal) return "No forge on a Frugal campaign";
  const unit = unitId === null ? null : campaign.roster.find((u) => u.id === unitId && u.status === "alive");
  if (unitId !== null && !unit) return "No such unit";
  const items = unit ? unit.inventory : campaign.convoy;
  const stack = items[index];
  if (!stack) return "No such item";
  if (!forgeable(content, stack)) return "Only weapons can be forged";
  const cost = forgeCost(content, stack);
  if (cost === null) return "Forged as far as it goes";
  const gold = campaign.gold ?? 0;
  if (cost > gold) return "Not enough gold";
  const before = stack.forge ?? { might: 0, hit: 0, crit: 0 };
  const next: ItemStack = { ...stack, forge: { ...before, [kind]: before[kind] + FORGE_GAIN[kind] } };
  const changed = items.map((s, i) => (i === index ? next : s));
  const paid = { gold: gold - cost };
  if (!unit) return { ...campaign, ...paid, convoy: changed };
  return { ...campaign, ...paid, roster: campaign.roster.map((u) => (u === unit ? { ...u, inventory: changed } : u)) };
}
