// The simulation must give the same result for a campaign whatever was simulated before it in
// the same process: no state may leak from one battle to the next. (In 1.8 a cache did, and a
// chapter went from always won to never won depending on which road had been simulated first.
// That leak needed many campaigns to show; the guarantee is structural — playBattle starts every
// battle with empty caches — and this test watches for new shared state.)
import { expect, it } from "vitest";
import { content } from "../content";
import { simulateCampaign } from "./campaignSim";

it("a simulated campaign doesn't depend on what ran before it", () => {
  const options = { resetOnDeath: true, route: content.routes.length - 1 } as const;
  const first = simulateCampaign(content, 7, options);
  // Plenty in between: other seeds, both roads, ironman and Hard.
  for (const seed of [1, 2, 3]) for (const route of content.routes.keys()) simulateCampaign(content, seed, { route, mode: seed === 3 ? "hard" : "classic" });
  const again = simulateCampaign(content, 7, options);
  expect(again).toEqual(first);
}, 600_000);
