// Which weather sound plays under the music in a battle (3.3).

import type { GameState } from "../../engine/types";
import type { Ambience } from "../audio";
import type { Weather } from "./mapEffects";

/**
 * The battle's ambience: wind while a sandstorm blows, surf where a tide comes and goes, a hiss
 * of snow in snowy chapters, or the chapter's own (bells). Null for none.
 */
export function ambienceFor(state: GameState, weather: Weather | null, own: Ambience | null): Ambience | null {
  if (state.storm?.blowing) return "wind";
  if (state.tide) return "surf";
  if (weather) return "snow";
  return own;
}
