/** Zakovat's pure rules: times of the week, sharing out the questions, Zarda's team. No clock, no database (unit-tested). */
import { localMidnight, weekday } from "../scheduler/plan";

const DAY = 864e5;
const TO_SUNDAY: Record<string, number> = { Sun: 0, Mon: 6, Tue: 5, Wed: 4, Thu: 3, Fri: 2, Sat: 1 };

/** The Sunday game at or after `now`: open from Sunday 00:00 to Monday 00:00, results on Monday at 14:00 (the group's time). */
export function gameTimes(now: Date, timeZone: string): { opensAt: Date; closesAt: Date; resultsAt: Date } {
  const day = localMidnight(now, timeZone).getTime();
  const opensAt = localMidnight(new Date(day + TO_SUNDAY[weekday(now, timeZone)] * DAY + 12 * 3600_000), timeZone);
  const closesAt = localMidnight(new Date(opensAt.getTime() + 36 * 3600_000), timeZone);
  return { opensAt, closesAt, resultsAt: new Date(closesAt.getTime() + 14 * 3600_000) };
}

export const stateAt = (g: { opensAt: Date; closesAt: Date }, now: Date): "soon" | "open" | "closed" => (now < g.opensAt ? "soon" : now < g.closesAt ? "open" : "closed");

/** The week's texts in the order they were sent, two by two: every two give three questions, one left over gives two. */
export function pairUp<T>(texts: T[]): { texts: T[]; questions: number }[] {
  const out: { texts: T[]; questions: number }[] = [];
  for (let i = 0; i < texts.length; i += 2) {
    const two = texts.slice(i, i + 2);
    out.push({ texts: two, questions: two.length === 2 ? 3 : 2 });
  }
  return out;
}

/** Questions each person may play: all of them shared out between the group's members, at least one. */
export const quotaFor = (total: number, members: number) => Math.max(1, Math.ceil(total / Math.max(1, members)));

/** A seeded random source, so the same game always gives Zarda's team the same answers. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BOT_ACCURACY: [number, number] = [0.2, 0.7];

/**
 * Zarda's team: as many bots as the group has members, each between 20% and 70% sure. The questions are shared out
 * between the bots as between the people, every bot answers its own. Returns which questions the team got right.
 */
export function zardaTeam(total: number, members: number, seed: number): { accuracy: number[]; right: boolean[] } {
  const rand = seeded(seed);
  const bots = Math.max(1, members);
  const accuracy = Array.from({ length: bots }, () => BOT_ACCURACY[0] + rand() * (BOT_ACCURACY[1] - BOT_ACCURACY[0]));
  const right = Array.from({ length: total }, (_, i) => rand() < accuracy[i % bots]);
  return { accuracy, right };
}

/** Right answers of each person, best first (pure). */
export function peopleScores(qs: { userId: bigint | null; choice: number | null; correct: number }[]): { userId: bigint; right: number; played: number }[] {
  const by = new Map<bigint, { userId: bigint; right: number; played: number }>();
  for (const q of qs) {
    if (q.userId === null) continue;
    const r = by.get(q.userId) ?? { userId: q.userId, right: 0, played: 0 };
    r.played++;
    if (q.choice === q.correct) r.right++;
    by.set(q.userId, r);
  }
  return [...by.values()].sort((a, b) => b.right - a.right || a.played - b.played);
}
