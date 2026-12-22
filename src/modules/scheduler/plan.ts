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

/** One random moment of the window, or none when the window is over; the past part of a running window is not used. */
function pickIn(now: Date, timeZone: string, [from, to]: [number, number], rand: () => number): Date[] {
  const day = localMidnight(now, timeZone).getTime();
  const start = Math.max(from, (now.getTime() - day) / (60 * MIN));
  return start < to ? [new Date(day + (start + rand() * (to - start)) * 60 * MIN)] : [];
}

/** Three logic questions a day and the results in the evening. */
export const QUIZ_WINDOWS: [number, number][] = [[9, 11], [13, 15], [17, 18.5]];
export const RESULTS_AT = 21.5;
export function quizDay(now: Date, timeZone: string, rand: () => number = Math.random): { kind: "quiz" | "quiz_results"; runAt: Date }[] {
  const quizzes = QUIZ_WINDOWS.flatMap((w) => pickIn(now, timeZone, w, rand)).map((runAt) => ({ kind: "quiz" as const, runAt }));
  return quizzes.length ? [...quizzes, { kind: "quiz_results", runAt: new Date(localMidnight(now, timeZone).getTime() + RESULTS_AT * 60 * MIN) }] : [];
}

/** One joke a day, any minute between 9:00 and 18:00. */
export const JOKE_WINDOW: [number, number] = [9, 18];
export const jokeDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  pickIn(now, timeZone, JOKE_WINDOW, rand).map((runAt) => ({ kind: "joke" as const, runAt }));

/** Two duel announcements a day, around lunch and in the evening. */
export const DUEL_WINDOWS: [number, number][] = [[11, 12.5], [18.75, 20]];
export const duelDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  DUEL_WINDOWS.flatMap((w) => pickIn(now, timeZone, w, rand)).map((runAt) => ({ kind: "duel" as const, runAt }));

/** The duel starts at the next full or half hour that leaves people at least 30 minutes. */
export const duelStart = (now: Date): Date => new Date(Math.ceil((now.getTime() + 30 * MIN) / (30 * MIN)) * 30 * MIN);
