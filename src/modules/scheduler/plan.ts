/** Pure timing rules (unit-tested). Times are computed in the group's own timezone. */
import type { GroupSettings } from "@prisma/client";
import { isQuietTime } from "../admin/settings";

export const AUTO_MIN = 10;
export const AUTO_MAX = 60;
const MIN = 60_000;

type Quiet = Pick<GroupSettings, "quietStart" | "quietEnd" | "timezone">;
/** Nobody wants a joke at 3 a.m.: 23:00–08:00 is quiet unless the group chose other hours. */
export const withNight = (s: Quiet): Quiet => ({ timezone: s.timezone, quietStart: s.quietStart ?? 23, quietEnd: s.quietEnd ?? 8 });

/** Next spontaneous message: random 10–60 minutes ahead, moved to the morning when that falls into quiet hours. */
export function nextAutoAt(now: Date, s: Quiet, rand: () => number = Math.random): Date {
  const gap = () => (AUTO_MIN + rand() * (AUTO_MAX - AUTO_MIN)) * MIN;
  let t = now.getTime() + gap();
  if (!isQuietTime(withNight(s), new Date(t))) return new Date(t);
  while (isQuietTime(withNight(s), new Date(t))) t += 5 * MIN;
  return new Date(t + gap() - AUTO_MIN * MIN);
}

/** Midnight (UTC instant) of the local day `d` falls into. */
export function localMidnight(d: Date, timeZone: string): Date {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d)
      .map((x) => [x.type, Number(x.value)]),
  );
  return new Date(Math.floor(d.getTime() / 1000) * 1000 - (p.hour * 3600 + p.minute * 60 + p.second) * 1000);
}

export const QUIZ_WINDOWS: [number, number][] = [[10, 12], [14, 16], [18, 20]];
export const RESULTS_AT = 21.5;

/** Three quizzes at random minutes of their windows and the results in the evening; slots already past are skipped. */
export function quizDay(now: Date, timeZone: string, rand: () => number = Math.random): { kind: "quiz" | "quiz_results"; runAt: Date }[] {
  const day = localMidnight(now, timeZone).getTime();
  const at = (h: number) => new Date(day + h * 60 * MIN);
  const quizzes = QUIZ_WINDOWS.flatMap(([a, b]) => {
    const from = Math.max(a, (now.getTime() - day) / (60 * MIN));
    return from < b ? [{ kind: "quiz" as const, runAt: at(from + rand() * (b - from)) }] : [];
  });
  return quizzes.length ? [...quizzes, { kind: "quiz_results", runAt: at(RESULTS_AT) }] : [];
}
