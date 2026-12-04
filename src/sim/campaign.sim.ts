// `npm run sim`: plays the whole campaign several times and prints a report per chapter.
import { it } from "vitest";
import { content } from "../content";
import { env, simulateCampaign, type CampaignReport } from "./campaignSim";

const RUNS = Number(env("SIM_RUNS") ?? 8);
/** SIM_MODE=hard simulates Hard mode. */
const MODE = env("SIM_MODE") === "hard" ? "hard" : "classic";
/** SIM_SKIRMISH=1: the player also fights every skirmish that opens. */
const SKIRMISH = env("SIM_SKIRMISH") === "1";
/** SIM_ROUTE=n: which road to take at the campaign's forks (1 = the first route; see content.routes). */
const ROUTE = Number(env("SIM_ROUTE") ?? 1) - 1;
/** SIM_SIDES=1: also play every side chapter that opens; SIM_SIDES=all: every one, opened or not. */
const SIDES = env("SIM_SIDES") === "all" ? "all" : env("SIM_SIDES") === "1";
/** SIM_SEQUEL=1: go on into The Regent's Shadow after the ending. */
const SEQUEL = env("SIM_SEQUEL") === "1";

for (const resetOnDeath of [false, true]) it(`full campaign × ${RUNS}, ${resetOnDeath ? "restarting a chapter when someone dies" : "ironman"}`, () => {
  const runs: CampaignReport[] = [];
  for (let seed = 1; seed <= RUNS; seed++) runs.push(simulateCampaign(content, seed, { resetOnDeath, mode: MODE, skirmishes: SKIRMISH, route: ROUTE, sides: SIDES, sequel: SEQUEL }));

  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const f = (n: number, d = 1) => n.toFixed(d).padStart(5);
  const ids = [...new Set(runs.flatMap((r) => r.chapters.map((c) => c.chapterId)))];
  const lines = [
    `Full campaign (${MODE}${content.routes.length > 1 ? `, route ${ROUTE + 1}` : ""}${SIDES ? ", side chapters" : ""}${SEQUEL ? ", with The Regent's Shadow" : ""}), ${RUNS} runs, ${resetOnDeath ? "restarting a chapter when someone dies (up to 5 tries)" : "ironman (deaths accepted)"} — finished: ${runs.filter((r) => r.finished).length}/${RUNS}`,
    "chapter  reached  won  tries  turns  deaths  roster  deploy  lvl(P)  lvl(E)  unarmed  wpnUses  recruits/promotions",
  ];
  for (const id of ids) {
    const cs = runs.map((r) => r.chapters.find((c) => c.chapterId === id)).filter((c) => c !== undefined);
    const won = cs.filter((c) => c.won);
    const recruits = [...new Set(cs.flatMap((c) => c.recruited))];
    const promos = cs.reduce((n, c) => n + c.promoted.length, 0) / Math.max(1, cs.length);
    lines.push(
      [
        id.padEnd(7),
        String(cs.length).padStart(7),
        String(won.length).padStart(4),
        f(avg(cs.map((c) => c.attempts))),
        f(avg(won.map((c) => c.turns))),
        f(avg(won.map((c) => c.deaths.length))),
        f(avg(won.map((c) => c.roster))),
        `${f(avg(cs.map((c) => c.deployed)), 0)}/${cs[0]!.slots}`.padStart(7),
        f(avg(cs.map((c) => c.playerLevel))),
        f(avg(cs.map((c) => c.enemyLevel))),
        f(avg(cs.map((c) => c.unarmed.length))).padStart(8),
        f(avg(won.map((c) => c.weaponUses)), 0).padStart(8),
        `  ${recruits.join(",")}${promos ? ` · promos ${promos.toFixed(1)}` : ""}`,
      ].join(" "),
    );
  }
  const deaths = new Map<string, number>();
  for (const r of runs) for (const c of r.chapters) for (const d of c.deaths) deaths.set(d, (deaths.get(d) ?? 0) + 1);
  lines.push(`Deaths over all runs: ${[...deaths].sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} ${k}`).join(", ")}`);
  // Where each unit usually falls (chapter numbers, sorted).
  const where = new Map<string, number[]>();
  for (const r of runs) r.chapters.forEach((c, i) => c.deaths.forEach((d) => where.set(d, [...(where.get(d) ?? []), i + 1])));
  lines.push(`Falls in chapter: ${[...where].sort((a, b) => b[1].length - a[1].length).slice(0, 6).map(([n, cs]) => `${n} ${cs.sort((x, y) => x - y).join(",")}`).join(" · ")}`);
  const unarmed = new Map<string, number>();
  for (const r of runs) for (const c of r.chapters) for (const u of c.unarmed) unarmed.set(`${u}@${c.chapterId}`, 1 + (unarmed.get(`${u}@${c.chapterId}`) ?? 0));
  if (unarmed.size) lines.push(`Unarmed when deployed: ${[...unarmed].map(([k, n]) => `${k}×${n}`).join(", ")}`);
  if (SKIRMISH) {
    const sum = (k: "fought" | "won") => runs.reduce((n, r) => n + (r.skirmishes?.[k] ?? 0), 0);
    const fell = runs.flatMap((r) => r.skirmishes?.deaths ?? []);
    lines.push(`Skirmishes: ${sum("won")}/${sum("fought")} won, ${fell.length} deaths${fell.length ? ` (${fell.join(", ")})` : ""}`);
  }
  console.log(lines.join("\n"));
}, 600_000);
