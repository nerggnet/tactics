import { describe, expect, it } from "vitest";
import { skirmishBattle } from "./battle";
import { finishedCampaign, type CampaignState } from "./campaign";
import { content } from "./index";
import { shopStock } from "./shop";
import { dailySeed, endTrials, floorSkirmish, prepareTrials, startTrials, today, trialsFloor, trialsFloorWon, TRIALS_SHOP, TRIALS_SQUAD } from "./trials";

const finished = finishedCampaign(content);
const pick = (c: CampaignState, n = TRIALS_SQUAD): CampaignState => ({ ...c, deployment: c.roster.filter((u) => u.status === "alive").slice(0, n).map((u) => u.id) });

describe("the Trials", () => {
  it("start with copies of the chosen squad (Aren always), and nothing else", () => {
    const prepared = prepareTrials(content, finished, 7);
    const started = startTrials(finished, pick(prepared, 3));
    const run = started.trials!.run!;
    expect(run.floor).toBe(1);
    expect(run.roster.some((u) => u.isLord)).toBe(true);
    expect(run.roster.length).toBeLessThanOrEqual(4);
    expect(started.roster).toBe(finished.roster); // the campaign's own army is untouched
    expect(started.trialsStart).toBeUndefined();
  });

  it("climb: each floor's enemies a level higher, and the squad carries on as the battle left it", () => {
    const started = startTrials(finished, pick(prepareTrials(content, finished, 7)));
    const floor1 = trialsFloor(started);
    const battle = skirmishBattle(content, floor1);
    expect(battle.units.filter((u) => u.faction === "enemy").length).toBe(floor1.deployment!.length + 1);
    // Win at once: every enemy gone.
    const final = { ...battle, units: battle.units.filter((u) => u.faction === "player"), outcome: "victory" as const };
    const after = trialsFloorWon(content, started, floor1, final);
    expect(after.trials!.run!.floor).toBe(2);
    expect(after.trials!.best).toBe(1);
    expect(after.trials!.run!.gold).toBeGreaterThan(started.trials!.run!.gold);
    expect(trialsFloor(after).skirmish!.level).toBe(floor1.skirmish!.level + 1);
  });

  it("put a shop on every fifth floor and a boss with a trait on every tenth", () => {
    const run = { seed: 1, level: 10 };
    expect(floorSkirmish(finished, run, 4).shop).toBeUndefined();
    expect(floorSkirmish(finished, run, 5).shop).toEqual(TRIALS_SHOP);
    expect(shopStock(content, { ...finished, skirmish: floorSkirmish(finished, run, 5) })).toEqual(TRIALS_SHOP);
    expect(floorSkirmish(finished, run, 9).boss).toBeUndefined();
    const ten = floorSkirmish(finished, run, 10);
    expect(ten.boss).toBeDefined();
    const started = startTrials(finished, pick(prepareTrials(content, finished, 1)));
    const battle = skirmishBattle(content, { ...trialsFloor(started), skirmish: ten });
    expect(battle.units.find((u) => u.isBoss)).toMatchObject({ trait: ten.boss, name: "Warden" });
  });

  it("end keeping only the best floor, and Today's Trial keeps its own best for the day", () => {
    const daily = today(new Date(2026, 11, 5));
    expect(daily).toBe("2026-12-05");
    expect(dailySeed(daily)).toBe(dailySeed("2026-12-05"));
    expect(dailySeed(daily)).not.toBe(dailySeed("2026-12-06"));
    const started = startTrials(finished, pick(prepareTrials(content, finished, 0, daily)));
    const onFloor4 = { ...started, trials: { ...started.trials!, run: { ...started.trials!.run!, floor: 4 } } };
    const ended = endTrials(onFloor4);
    expect(ended.trials).toEqual({ best: 3, daily: { date: daily, best: 3 } });
  });
});
