import { it } from "vitest";
import { content } from "../content";
import { chapterBattle } from "../content/battle";
import { apply } from "../engine/reducer";
it("ch3 no enemies", () => {
  const b = chapterBattle(content, "ch3", 1);
  const s = { ...b, turn: 7, units: b.units.filter((u) => u.faction !== "enemy"), reinforcements: [] };
  const u = s.units.find((x) => x.faction === "player")!;
  const r = apply(content.data, s, { type: "wait", unitId: u.id, path: [u.pos] });
  console.log("wait:", r.ok && r.state.outcome, r.ok && r.events.map((e) => e.type).join(","));
  const r2 = apply(content.data, s, { type: "end-phase" });
  console.log("end-phase:", r2.ok && r2.state.outcome);
  console.log("allies", b.units.filter((x) => x.faction === "ally").length, "objective", JSON.stringify(b.objective));
});
