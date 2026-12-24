/**
 * Table tennis against the computer: the rules and the flight of the ball, without a clock or a screen.
 * Length runs from 0 (the hitter's end) to 1 (the other end), the net stands at 0.5, x from -1 to 1 across the table.
 * Every flight is made of legs between two bounces; gravity and forward speed stay the same from leg to leg.
 */
export const GOAL = 11;
export const NET = 0.14; // height of the net in the units of z
const GRIP = 0.9; // forward speed kept after a bounce
const BOUNCE = 0.86; // upward speed kept after a bounce

/** Two serves each; from 10:10 the serve changes after every point. True = you serve. */
export const youServe = (mine: number, his: number) => (mine >= GOAL - 1 && his >= GOAL - 1 ? (mine + his) % 2 : Math.floor((mine + his) / 2) % 2) === 0;
export const isOver = (mine: number, his: number) => Math.max(mine, his) >= GOAL && Math.abs(mine - his) >= 2;

export interface Leg {
  t: number; // seconds
  from: number; // along the table
  to: number;
  z0: number;
  z1: number;
  arc: number; // z = z0 + (z1 - z0)u + arc * u(1 - u)
}
export const legHeight = (l: Leg, u: number) => l.z0 + (l.z1 - l.z0) * u + l.arc * u * (1 - u);

/** The way on after a bounce at the end of `p`, as far as `to`. */
function onward(p: Leg, to: number): Leg {
  const w = (to - p.to) / (GRIP * (p.to - p.from)); // duration as a share of the leg before
  const arc = p.arc * w * w;
  return { t: p.t * w, from: p.to, to, z0: 0, z1: BOUNCE * (p.z0 - p.z1 + p.arc) * w - arc, arc };
}

/** How hard a stroke is, from the speed of the finger (half-widths of the table per second): a touch only blocks the ball, a flick smashes it. */
export const strikePower = (flick: number) => Math.min(1.7, 0.78 + Math.max(0, flick) * 0.09);

/** A return: over the net, one bounce on the other half, then to the racket. `power` 1 = normal; harder is faster and flatter. */
export function strokeLegs(z0: number, seconds: number, power: number): Leg[] {
  const first: Leg = { t: (0.7 * seconds) / power, from: 0, to: 0.72, z0, z1: 0, arc: 0.9 / Math.sqrt(power) };
  return [first, onward(first, 1)];
}

/** `seconds` already holds the strength of the serve. A serve must bounce on the server's own half first, then once on the other half. */
export function serveLegs(z0: number, seconds: number): Leg[] {
  const over: Leg = { t: 0.62 * seconds, from: 0.2, to: 0.74, z0: 0, z1: 0, arc: 0.78 };
  const own: Leg = { t: over.t * 0.37, from: 0, to: 0.2, z0, z1: 0, arc: over.arc * 0.37 ** 2 };
  return [own, over, onward(over, 1)];
}

/** Where the ball is `t` seconds after the hit; past the last leg it keeps falling beyond the table. */
export function ballAt(legs: Leg[], t: number): { y: number; z: number } {
  let left = t;
  for (const l of legs) {
    if (left <= l.t || l === legs[legs.length - 1]) {
      const u = left / l.t;
      return { y: l.from + (l.to - l.from) * u, z: legHeight(l, u) };
    }
    left -= l.t;
  }
  return { y: 0, z: 0 };
}
export const flightTime = (legs: Leg[]) => legs.reduce((s, l) => s + l.t, 0);

/** Half a drawn blade (0.216) and most of the ball (0.058): what counts as a hit is what is seen to touch. */
export const TOUCH = 0.25;
interface Spot {
  x: number;
  y: number;
}
/**
 * Does the ball meet your racket between two frames? It must pass through the racket's plane right then, on the blade: a ball
 * that is already behind the racket is lost, wherever the racket goes afterwards. `bounce` = where the ball bounces; it cannot be
 * struck before that. Returns how far into the frame they meet (0 to 1), or null.
 */
export function meets(ball: [Spot, Spot], racket: [Spot, Spot], bounce: number): number | null {
  const plane = (r: Spot) => Math.min(r.y, bounce - 0.005);
  const before = ball[0].y - plane(racket[0]);
  const after = ball[1].y - plane(racket[1]);
  if (before <= 0 || after > 0) return null;
  const u = before / (before - after);
  const apart = ball[0].x - racket[0].x + (ball[1].x - ball[0].x - racket[1].x + racket[0].x) * u;
  return Math.abs(apart) <= TOUCH ? u : null;
}
