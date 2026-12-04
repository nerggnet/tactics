// The Extras record ("extras" in the store): support conversations seen and characters met,
// in any campaign, kept when campaigns are deleted or overwritten. It is only ever added to;
// a missing or damaged record counts as empty.

import { z } from "zod";
import { unlockedIn, type Unlocked } from "../content/extras";
import type { CampaignState } from "../content/campaign";
import type { SaveStore } from "./saves";

export const EXTRAS_KEY = "extras";

const recordSchema = z.object({ version: z.literal(1), supports: z.array(z.string()), met: z.array(z.string()) });

export async function loadExtras(store: SaveStore): Promise<Unlocked> {
  try {
    const r = recordSchema.safeParse(await store.load(EXTRAS_KEY));
    return r.success ? { supports: new Set(r.data.supports), met: new Set(r.data.met) } : { supports: new Set(), met: new Set() };
  } catch {
    return { supports: new Set(), met: new Set() };
  }
}

/** Adds what `campaign` has unlocked to the record (written only when something is new). */
export async function noteExtras(store: SaveStore, campaign: CampaignState): Promise<void> {
  const known = await loadExtras(store);
  const now = unlockedIn(campaign);
  const supports = new Set([...known.supports, ...now.supports]);
  const met = new Set([...known.met, ...now.met]);
  if (supports.size === known.supports.size && met.size === known.met.size) return;
  await store.save(EXTRAS_KEY, { version: 1, supports: [...supports].sort(), met: [...met].sort() });
}
