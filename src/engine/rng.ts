// Deterministic, seedable PRNG (mulberry32). The state is a single uint32 stored
// in GameState, so the same state + actions always produce the same rolls.

/** Returns a float in [0, 1) and the next RNG state. */
export function nextFloat(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

/** Returns an integer in [0, 99] and the next RNG state. */
export function roll100(state: number): [number, number] {
  const [f, next] = nextFloat(state);
  return [Math.floor(f * 100), next];
}

/**
 * GBA-style "true hit" (2RN): hit when the average of two rolls is below the
 * displayed rate. High rates hit more often than shown, low rates less often.
 */
export function rollTrueHit(state: number, rate: number): [boolean, number] {
  const [a, s1] = roll100(state);
  const [b, s2] = roll100(s1);
  return [a + b < 2 * rate, s2];
}

/** Single-roll check (used for crits). */
export function rollPercent(state: number, rate: number): [boolean, number] {
  const [a, next] = roll100(state);
  return [a < rate, next];
}
