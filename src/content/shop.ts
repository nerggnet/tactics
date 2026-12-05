// The shop in preparations: each chapter sells its own stock (chapter `shop`) for gold, and
// buys back anything with a price, for half of it, less for a worn item.

import { CONVOY_SIZE } from "../engine/act";
import { getItem, MAX_INVENTORY } from "../engine/items";
import type { ItemStack } from "../engine/types";
import type { CampaignState } from "./campaign";
import type { GameContent } from "./load";

/** What the shop pays for `stack`: half its price, in proportion to the uses left; null if it has no price. */
export function sellValue(content: GameContent, stack: ItemStack): number | null {
  const item = getItem(content.data, stack.itemId);
  if (!item.price || stack.forge) return null; // forged weapons aren't for sale
  return Math.floor((item.price * stack.uses) / item.uses / 2);
}

/** The items this chapter's shop sells. */
export function shopStock(content: GameContent, campaign: CampaignState): string[] {
  if (campaign.skirmish?.floor !== undefined) return [...(campaign.skirmish.shop ?? [])]; // the Trials
  return campaign.chapterId ? [...(content.chapters[campaign.chapterId]?.shop ?? [])] : [];
}

/** Buys a new `itemId` for a unit (or the convoy, with `unitId` null); an error message if it can't. */
export function buyItem(content: GameContent, campaign: CampaignState, itemId: string, unitId: string | null): CampaignState | string {
  if (!shopStock(content, campaign).includes(itemId)) return "Not sold here";
  const item = getItem(content.data, itemId);
  const gold = campaign.gold ?? 0;
  if (!item.price || item.price > gold) return "Not enough gold";
  const stack: ItemStack = { itemId, uses: item.uses };
  const paid = { gold: gold - item.price };
  if (unitId === null) {
    if (campaign.convoy.length >= CONVOY_SIZE) return "The convoy is full";
    return { ...campaign, ...paid, convoy: [...campaign.convoy, stack] };
  }
  const unit = campaign.roster.find((u) => u.id === unitId && u.status === "alive");
  if (!unit) return "No such unit";
  if (unit.inventory.length >= MAX_INVENTORY) return `${unit.name} can't carry more`;
  return { ...campaign, ...paid, roster: campaign.roster.map((u) => (u === unit ? { ...u, inventory: [...u.inventory, stack] } : u)) };
}

/** Sells item `index` of a unit's inventory (or the convoy, with `unitId` null); an error message if it can't. */
export function sellItem(content: GameContent, campaign: CampaignState, unitId: string | null, index: number): CampaignState | string {
  const unit = unitId === null ? null : campaign.roster.find((u) => u.id === unitId && u.status === "alive");
  if (unitId !== null && !unit) return "No such unit";
  const items = unit ? unit.inventory : campaign.convoy;
  const stack = items[index];
  if (!stack) return "No such item";
  const value = sellValue(content, stack);
  if (value === null) return "The shop won't buy that";
  const rest = items.filter((_, i) => i !== index);
  const gold = { gold: (campaign.gold ?? 0) + value };
  if (!unit) return { ...campaign, ...gold, convoy: rest };
  return { ...campaign, ...gold, roster: campaign.roster.map((u) => (u === unit ? { ...u, inventory: rest } : u)) };
}
