/**
 * Sakrash: hold to charge, let go to jump to the next tile. The course depends only on the seed, so the server can
 * replay the list of hold times and compute the score itself.
 */
import { type Rules, type Seat, RuleError } from "./types";

export interface Tile {
  x: number;
  y: number;
  r: number; // landing radius
  round: boolean;
  hue: number; // index into the palette
}
export type Landing = "center" | "edge" | "stay" | "fall";

export const SPEED = 0.165; // world units per ms of holding: an ordinary jump takes about half a second
export const MAX_HOLD = 1_500;
export const CENTER = 0.32; // share of the radius that counts as the centre

/** mulberry32 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Course {
  readonly tiles: Tile[] = [{ x: 0, y: 0, r: 44, round: false, hue: 0 }];
  private rand: () => number;
  constructor(readonly seed: number) {
    this.rand = rng(seed);
  }
  tile(i: number): Tile {
    while (this.tiles.length <= i) {
      const n = this.tiles.length;
      const p = this.tiles[n - 1];
      const hard = Math.min(1, n / 45);
      const big = this.rand() < 0.1 ? 1.25 : 1;
      const r = Math.round(Math.min(48, Math.max(17, (41 - 21 * hard) * (0.86 + this.rand() * 0.26) * big)));
      const gap = Math.round(Math.min(230, p.r + r + 25 + 30 * hard + this.rand() * (33 + 60 * hard)));
      const right = this.rand() < 0.5;
      this.tiles.push({ x: p.x + (right ? gap : 0), y: p.y + (right ? 0 : gap), r, round: this.rand() < 0.4, hue: Math.floor(this.rand() * 5) });
    }
    return this.tiles[i];
  }
}

/** Standing on the tile: inside its circle or its square. */
export const isOn = (t: Tile, x: number, y: number) => (t.round ? Math.hypot(x - t.x, y - t.y) <= t.r : Math.max(Math.abs(x - t.x), Math.abs(y - t.y)) <= t.r);

export class Run {
  score = 0;
  combo = 0;
  index = 0;
  x = 0;
  y = 0;
  dead = false;
  readonly holds: number[] = [];
  readonly course: Course;
  constructor(seed: number) {
    this.course = new Course(seed);
  }
  /** Apply one jump; `ms` must be a whole number of milliseconds. */
  jump(ms: number): { how: Landing; gained: number } {
    const next = this.course.tile(this.index + 1);
    const from = this.course.tile(this.index);
    const dx = next.x - this.x;
    const dy = next.y - this.y;
    const need = Math.hypot(dx, dy);
    const dist = Math.min(MAX_HOLD, Math.max(0, ms)) * SPEED;
    this.holds.push(ms);
    this.x += (dx / need) * dist;
    this.y += (dy / need) * dist;
    if (isOn(next, this.x, this.y)) {
      this.index++;
      const center = Math.hypot(next.x - this.x, next.y - this.y) <= next.r * CENTER;
      this.combo = center ? this.combo + 1 : 0;
      const gained = center ? Math.min(10, this.combo * 2) : 1;
      this.score += gained;
      return { how: center ? "center" : "edge", gained };
    }
    if (isOn(from, this.x, this.y)) return { how: "stay", gained: 0 };
    this.dead = true;
    return { how: "fall", gained: 0 };
  }
}

/** Score of a finished run, computed from its jumps. */
export function replay(seed: number, holds: number[]): number {
  const run = new Run(seed);
  for (const h of holds) {
    if (run.dead) break;
    run.jump(Math.round(h));
  }
  return run.score;
}

// ---- duel: everybody plays the same course, the best score within the time wins ----
export const DUEL_MS = 60_000;
export interface DuelState {
  seats: Seat[];
  seed: number;
  startAt: number;
  scores: Record<string, number>;
  done: string[];
  over: boolean;
  deadline: number;
}

export const duel: Rules<DuelState> = {
  min: 2,
  max: 8,
  bots: false,
  start(seats, now) {
    return { seats, seed: Math.floor(Math.random() * 2 ** 31), startAt: now + 3_500, scores: Object.fromEntries(seats.map((p) => [p.id, 0])), done: [], over: false, deadline: now + 3_500 + DUEL_MS + 4_000 };
  },
  act(s, uid, a) {
    if (s.over) throw new RuleError("O'yin tugagan");
    if (!(uid in s.scores)) throw new RuleError("Siz bu o'yinda emassiz");
    if (s.done.includes(uid)) return;
    if (a.type !== "run" || !Array.isArray(a.holds) || a.holds.length > 600) throw new RuleError("Noma'lum yurish");
    s.scores[uid] = Math.max(s.scores[uid], replay(s.seed, (a.holds as unknown[]).map(Number)));
    if (a.done) s.done.push(uid);
    if (s.done.length === s.seats.length) {
      s.over = true;
      s.deadline = 0;
    }
  },
  tick(s) {
    s.over = true;
    s.deadline = 0;
  },
  view: (s) => ({ seats: s.seats.map((p) => ({ id: p.id, name: p.name, bot: false, away: false })), seed: s.seed, startAt: s.startAt, length: DUEL_MS, scores: s.scores, done: s.done, over: s.over, deadline: s.startAt + DUEL_MS, total: DUEL_MS }),
  winners(s) {
    if (!s.over) return null;
    const best = Math.max(...Object.values(s.scores));
    const top = Object.keys(s.scores).filter((id) => s.scores[id] === best);
    return best > 0 && top.length < s.seats.length ? top : [];
  },
};
