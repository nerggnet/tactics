// `npm run balance` (and CI): a balance check on the full-campaign simulation. Four
// campaigns with fixed seeds (restarting a chapter when someone dies) must stay within the
// limits below; the simulation is deterministic, so this only changes when content or
// rules do. If a deliberate change trips it, look at `npm run sim` and adjust the limits.
import { expect, it } from "vitest";
import { content } from "../content";
import { simulateCampaign } from "./campaignSim";

const SEEDS = [1, 2, 3, 4];
/** At least this many of the four campaigns reach the ending. */
const MIN_FINISHED = 1;
/**
 * The army's average (effective) level may trail the enemies' by at most this much (finale
 * excepted), in the worst of the four campaigns. Raised from 5 in 1.4: with skills more of the
 * weaker campaigns survive into the middle chapters (3/4 finish instead of 2/4) and one trails
 * by 5.1 in chapter 9, while the 16-campaign simulation's average gap there is unchanged (~2).
 */
const MAX_LEVEL_GAP = 6;
/**
 * The same in The Regent's Shadow (3.0), whose enemies are all promoted: effective levels
 * count a promotion as 20, so the gap reads larger (about 8 in 3.0) while the army still wins
 * most chapters at the first try. Raised from 11 in 3.2: with squads, guards and Salves
 * more of the weaker campaigns reach the sequel (all 8 restarting campaigns get to rs3, not
 * 6), and the worst trails by 11.1 in rs5; the 16-campaign average there went from 7.7 to 8.5.
 */
const MAX_SEQUEL_GAP = 12;

// Every route through the campaign (the roads at its forks) is checked on its own.
const ROUTES = content.routes.map((order, route) => ({ order, route, name: content.routes.length > 1 ? ` (route ${route + 1}: ${order.filter((id) => !content.routes[0]!.includes(id)).join(", ") || "first"})` : "" }));

// The first route goes on into The Regent's Shadow, so its chapters are checked too.
const SEQUEL = content.sequel?.routes[0] ?? [];
for (const { order: road, route, name } of ROUTES) it(`the campaign stays winnable and the army keeps up${name}`, () => {
  const sequel = route === 0 && SEQUEL.length > 0;
  const order = sequel ? [...road, ...SEQUEL] : road;
  const runs = SEEDS.map((seed) => simulateCampaign(content, seed, { resetOnDeath: true, route, sequel }));
  const problems: string[] = [];

  const finished = runs.filter((r) => r.finished).length;
  if (finished < MIN_FINISHED) problems.push(`only ${finished}/${SEEDS.length} campaigns finished (need ${MIN_FINISHED})`);

  order.forEach((id, i) => {
    const played = runs.flatMap((r) => r.chapters.filter((c) => c.chapterId === id));
    if (played.length === 0) return;
    if (!played.some((c) => c.won)) problems.push(`${id} was never won (${played.length} runs reached it)`);
    const gap = Math.max(...played.map((c) => c.enemyLevel - c.playerLevel));
    const limit = SEQUEL.includes(id) ? MAX_SEQUEL_GAP : MAX_LEVEL_GAP;
    // Each finale (the first campaign's and the sequel's) may be harder.
    if (i !== road.length - 1 && i < order.length - 1 && gap > limit) problems.push(`${id}: the army trails the enemies by ${gap.toFixed(1)} levels`);
    const unarmed = played.flatMap((c) => c.unarmed);
    if (unarmed.length > 0) problems.push(`${id}: deployed without a usable weapon: ${[...new Set(unarmed)].join(", ")}`);
  });

  console.log(
    `Balance${name}: ${finished}/${SEEDS.length} finished; ` +
      order.map((id) => {
        const played = runs.flatMap((r) => r.chapters.filter((c) => c.chapterId === id));
        if (!played.length) return `${id} –`;
        const gap = Math.max(...played.map((c) => c.enemyLevel - c.playerLevel));
        return `${id} ${played.filter((c) => c.won).length}/${played.length} gap ${gap.toFixed(1)}`;
      }).join(", "),
  );
  expect(problems).toEqual([]);
}, 600_000);

// Hard mode: four campaigns (restarting a chapter when someone dies). Every chapter they
// reach must be won in at least one of them, and at least half must get past chapter 4:
// a content change must not make a Hard chapter a dead end.
const HARD_SEEDS = [1, 2, 3, 4];
const HARD_MIN_CHAPTERS = 5;

for (const { order: road, route, name } of ROUTES) it(`Hard mode has no dead ends${name}`, () => {
  const sequel = route === 0 && SEQUEL.length > 0;
  const order = sequel ? [...road, ...SEQUEL] : road;
  const runs = HARD_SEEDS.map((seed) => simulateCampaign(content, seed, { resetOnDeath: true, mode: "hard", route, sequel }));
  const problems: string[] = [];
  for (const id of order) {
    const played = runs.flatMap((r) => r.chapters.filter((c) => c.chapterId === id));
    if (played.length > 0 && !played.some((c) => c.won)) problems.push(`Hard: ${id} was never won (${played.length} runs reached it)`);
  }
  const wins = runs.map((r) => r.chapters.filter((c) => c.won).length);
  const far = wins.filter((n) => n >= HARD_MIN_CHAPTERS).length;
  if (far < HARD_SEEDS.length / 2) problems.push(`Hard: only ${far}/${HARD_SEEDS.length} campaigns won ${HARD_MIN_CHAPTERS}+ chapters`);
  console.log(`Hard${name}: chapters won per campaign ${wins.join(", ")}; finished ${runs.filter((r) => r.finished).length}/${HARD_SEEDS.length}`);
  expect(problems).toEqual([]);
}, 600_000);

// Before the Throne (4.0), the prequel: its own army, its own six chapters. As for the first
// campaign: at least MIN_FINISHED of four finish, every chapter reached is won by one of them,
// and the army keeps within MAX_LEVEL_GAP of the enemies (the finale excepted).
it("Before the Throne stays winnable and the army keeps up", () => {
  const order = content.prequel?.routes[0] ?? [];
  if (order.length === 0) return;
  const runs = SEEDS.map((seed) => simulateCampaign(content, seed, { resetOnDeath: true, prequel: true }));
  const problems: string[] = [];
  const finished = runs.filter((r) => r.finished).length;
  if (finished < MIN_FINISHED) problems.push(`only ${finished}/${SEEDS.length} prequel campaigns finished (need ${MIN_FINISHED})`);
  order.forEach((id, i) => {
    const played = runs.flatMap((r) => r.chapters.filter((c) => c.chapterId === id));
    if (played.length === 0) return;
    if (!played.some((c) => c.won)) problems.push(`${id} was never won (${played.length} runs reached it)`);
    const gap = Math.max(...played.map((c) => c.enemyLevel - c.playerLevel));
    if (i < order.length - 1 && gap > MAX_LEVEL_GAP) problems.push(`${id}: the army trails the enemies by ${gap.toFixed(1)} levels`);
  });
  console.log(
    `Before the Throne: ${finished}/${SEEDS.length} finished; ` +
      order
        .map((id) => {
          const played = runs.flatMap((r) => r.chapters.filter((c) => c.chapterId === id));
          if (!played.length) return `${id} –`;
          return `${id} ${played.filter((c) => c.won).length}/${played.length} gap ${Math.max(...played.map((c) => c.enemyLevel - c.playerLevel)).toFixed(1)}`;
        })
        .join(", "),
  );
  expect(problems).toEqual([]);
}, 600_000);

// The Serpent Seal (5.0): Varnhold's side of the war, with its own army and six chapters. As
// for the prequel: at least MIN_FINISHED of four finish, every chapter reached is won by one of
// them, and the army keeps within MAX_LEVEL_GAP of the enemies (the finale excepted).
it("The Serpent Seal stays winnable and the army keeps up", () => {
  const order = content.seal?.routes[0] ?? [];
  if (order.length === 0) return;
  const runs = SEEDS.map((seed) => simulateCampaign(content, seed, { resetOnDeath: true, seal: true }));
  const problems: string[] = [];
  const finished = runs.filter((r) => r.finished).length;
  if (finished < MIN_FINISHED) problems.push(`only ${finished}/${SEEDS.length} Serpent Seal campaigns finished (need ${MIN_FINISHED})`);
  order.forEach((id, i) => {
    const played = runs.flatMap((r) => r.chapters.filter((c) => c.chapterId === id));
    if (played.length === 0) return;
    if (!played.some((c) => c.won)) problems.push(`${id} was never won (${played.length} runs reached it)`);
    const gap = Math.max(...played.map((c) => c.enemyLevel - c.playerLevel));
    if (i < order.length - 1 && gap > MAX_LEVEL_GAP) problems.push(`${id}: the army trails the enemies by ${gap.toFixed(1)} levels`);
  });
  console.log(
    `The Serpent Seal: ${finished}/${SEEDS.length} finished; ` +
      order
        .map((id) => {
          const played = runs.flatMap((r) => r.chapters.filter((c) => c.chapterId === id));
          if (!played.length) return `${id} –`;
          return `${id} ${played.filter((c) => c.won).length}/${played.length} gap ${Math.max(...played.map((c) => c.enemyLevel - c.playerLevel)).toFixed(1)}`;
        })
        .join(", "),
  );
  expect(problems).toEqual([]);
}, 600_000);

// Side chapters: on every route, four campaigns play every side chapter (whether its condition
// held or not, so each is tried); each one they reach must be won in at least one of them. The
// first route goes on into The Regent's Shadow, for its side chapters (3.6).
for (const { route, name } of ROUTES) it(`side chapters can be won${name}`, () => {
  const runs = SEEDS.map((seed) => simulateCampaign(content, seed, { resetOnDeath: true, route, sides: "all", sequel: route === 0 }));
  const problems: string[] = [];
  const sides = Object.values(content.chapters).filter((c) => c.side).map((c) => c.id);
  for (const id of sides) {
    const played = runs.flatMap((r) => r.chapters.filter((c) => c.chapterId === id));
    if (played.length > 0 && !played.some((c) => c.won)) problems.push(`${id} was never won (${played.length} runs reached it)`);
  }
  console.log(
    `Side chapters${name}: ` +
      sides
        .map((id) => {
          const played = runs.flatMap((r) => r.chapters.filter((c) => c.chapterId === id));
          return played.length ? `${id} ${played.filter((c) => c.won).length}/${played.length}` : null;
        })
        .filter(Boolean)
        .join(", "),
  );
  expect(problems).toEqual([]);
}, 600_000);
