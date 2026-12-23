/** How hard the bot plays a person alone. Nobody picks it: it follows how their games against the bot went. */
import type { Outcome } from "../../rival/record";

export const ALONE = ["checkers_ai", "xo_ai", "pong"] as const;
export const LADDER = 20; // so many last games decide

/**
 * 0 easy, 1 medium, 2 hard. `past`: the results, oldest first (-1 the person beat the bot).
 * Six steps, two to a level, starting on the lower medium one: a win goes up, a loss down.
 */
export function levelFor(past: Outcome[]): number {
  let step = 2;
  for (const o of past) step = Math.min(5, Math.max(0, step - o));
  return step >> 1;
}
