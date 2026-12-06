// The tactician's advice in the battle (4.1): what it suggests for a unit, in words.
// The suggestion comes from engine/tactician.ts, the same careful player the campaign
// simulation plays with; in fog of war it only knows about enemies the player can see.

import { getUnit } from "../../engine/grid";
import { apply } from "../../engine/reducer";
import { advise, type Advice, type TacticianMemory } from "../../engine/tactician";
import { canSee } from "../../engine/vision";
import type { GameData, GameState } from "../../engine/types";
import { t } from "../strings";

/**
 * Advice for the player unit `unitId`. With fog (`seen` not null) hidden enemies are left out,
 * so the advice gives nothing away; if a hidden enemy makes it impossible, the unit waits.
 */
export function adviceFor(data: GameData, state: GameState, seen: ReadonlySet<string> | null, unitId: string, memory: TacticianMemory): Advice {
  const known = seen ? { ...state, units: state.units.filter((u) => u.faction !== "enemy" || canSee(seen, u.pos)) } : state;
  const advice = advise(data, known, unitId, memory);
  if (known === state || apply(data, state, advice.action).ok) return advice;
  const unit = getUnit(state, unitId)!;
  return { action: { type: "wait", unitId, path: [unit.pos] }, reason: { kind: "rest" } };
}

/** The advice in a line or two, with the unit's name first. */
export function adviceText(state: GameState, unitId: string, advice: Advice): string {
  const r = advice.reason;
  const name = (id: string) => getUnit(state, id)?.name ?? id;
  let line: string;
  switch (r.kind) {
    case "staff":
      line = t("advice.staff", { target: name(r.targetId) });
      break;
    case "attack": {
      line = r.kill > 0 ? t("advice.attackKill", { target: name(r.targetId), kill: r.kill }) : t("advice.attack", { target: name(r.targetId) });
      if (!r.counter) line += ` ${t("advice.noCounter")}`;
      else if (r.safe) line += ` ${t("advice.safe")}`;
      break;
    }
    case "advance":
      line = t(r.toward === "goal" ? "advice.advanceGoal" : "advice.advanceEnemy");
      break;
    default:
      line = t(`advice.${r.kind}`);
  }
  return `${name(unitId)}: ${line}\n${t("advice.keys")}`;
}
