/** How the spinning top moves (pure, so it can be tested and frozen at any moment for a preview). */
import { STEP_MS, TURN_MS } from "../modules/zakovat/view";

/** CSS-style cubic Bézier easing: x is time from 0 to 1, the answer is progress from 0 to 1. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const at = (t: number, a: number, b: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid, x1, x2) < x) lo = mid;
      else hi = mid;
    }
    return at((lo + hi) / 2, y1, y2);
  };
}

/** Slow start as the top is pushed, full speed, then a long slowing down: the stop is only known when it comes. */
export const spinEase = cubicBezier(0.42, 0, 0.08, 1);
export const TURNS = 6;

const norm = (deg: number) => ((deg % 360) + 360) % 360;

/** Where the arrow must end to point at the middle of sector `n` (from 1), always going forward several whole turns. */
export function spinTarget(from: number, n: number, total: number, turns = TURNS): number {
  const step = 360 / Math.max(1, total);
  return from + turns * 360 + norm((n - 0.5) * step - from);
}

/** The arrow's angle `ms` after the push. */
export const angleAt = (from: number, to: number, ms: number) => from + (to - from) * spinEase(ms / TURN_MS);

/** The sector (from 1) under the arrow. */
export const sectorAt = (angle: number, total: number) => Math.floor(norm(angle) / (360 / Math.max(1, total))) + 1;

/** One push of the top: the turn to sector `stopAt`, then `hops` short moves clockwise to sector `n`. */
export interface Push {
  from: number;
  to: number;
  stopAt: number;
  n: number;
  hops: number;
  total: number;
}

/** Each move past a played sector: a quick step in the first 60% of STEP_MS, then a short rest on the next sector. */
export const hopEase = cubicBezier(0.45, 0, 0.2, 1);
export const pushMs = (p: Push) => TURN_MS + p.hops * STEP_MS;

/** The arrow's angle `ms` after the push, through the turn and the moves. */
export function arrowAt(p: Push, ms: number): number {
  if (ms < TURN_MS) return angleAt(p.from, p.to, ms);
  const k = Math.min(p.hops, (ms - TURN_MS) / STEP_MS);
  const whole = Math.floor(k);
  return p.to + (whole + hopEase(Math.min(1, (k - whole) / 0.6))) * (360 / p.total);
}
