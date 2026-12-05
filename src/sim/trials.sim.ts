// The Trials (3.5) climbed by the simulation: a finished campaign's army (Classic and Hard)
// sends its first six units up TRIALS_FLOORS floors, as `npm run sim` plays chapters. Run in
// the nightly check (SIM_RUNS campaigns each); it reports how far each run gets, and fails
// only if the climb itself breaks (an error), or no run clears the first floor.
//   npm run sim:trials

import { expect, it } from "vitest";
import { content } from "../content";
import { skirmishBattle } from "../content/battle";
import type { CampaignMode, CampaignState } from "../content/campaign";
import { prepareTrials, startTrials, trialsFloor, trialsFloorWon, TRIALS_SQUAD } from "../content/trials";
import { simulateBattle, simulateCampaign } from "./campaignSim";

const TRIALS_FLOORS = 10;
const RUNS = Number(process.env.SIM_RUNS ?? 2);

/** A finished campaign from the first seed on that finishes. */
function finished(seed: number, mode: CampaignMode): CampaignState | null {
  for (let s = seed; s < seed + 20; s++) {
    let last: CampaignState | null = null;
    const report = simulateCampaign(content, s, { mode, onChapter: (_p, _f, next) => (last = next) });
    if (report.finished && last) return last;
  }
  return null;
}

/** Floors cleared by one run (at most TRIALS_FLOORS), and how many of the squad are left. */
function climb(campaign: CampaignState, seed: number): { cleared: number; left: number } {
  const prepared = prepareTrials(content, campaign, seed);
  const alive = prepared.roster.filter((u) => u.status === "alive");
  const squad = [...alive.filter((u) => u.isLord), ...alive.filter((u) => !u.isLord).sort((a, b) => b.level - a.level)].slice(0, TRIALS_SQUAD);
  let c = startTrials(campaign, { ...prepared, deployment: squad.map((u) => u.id) });
  for (let floor = 1; floor <= TRIALS_FLOORS; floor++) {
    const p = trialsFloor(c);
    const final = simulateBattle(content, skirmishBattle(content, p));
    if (final.outcome !== "victory") return { cleared: floor - 1, left: 0 };
    c = trialsFloorWon(content, c, p, final);
  }
  return { cleared: TRIALS_FLOORS, left: c.trials!.run!.roster.filter((u) => u.status === "alive").length };
}

for (const mode of ["classic", "hard"] as const) {
  it(`climbs the Trials (${mode})`, () => {
    const results: string[] = [];
    let best = 0;
    for (let r = 0; r < RUNS; r++) {
      const campaign = finished(1 + r * 20, mode);
      if (!campaign) continue;
      const { cleared, left } = climb(campaign, 1000 + r);
      best = Math.max(best, cleared);
      results.push(`${cleared} floors (${left} left)`);
    }
    console.log(`Trials (${mode}): ${results.join(", ")}`);
    expect(best).toBeGreaterThan(0);
  });
}
