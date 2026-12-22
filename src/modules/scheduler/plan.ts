/** Pure timing rules (unit-tested). Times are computed in the group's own timezone. */
const MIN = 60_000;

/** Midnight (UTC instant) of the local day `d` falls into. */
export function localMidnight(d: Date, timeZone: string): Date {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d)
      .map((x) => [x.type, Number(x.value)]),
  );
  return new Date(Math.floor(d.getTime() / 1000) * 1000 - (p.hour * 3600 + p.minute * 60 + p.second) * 1000);
}

/** "Mon" … "Sun" of the local day. */
export const weekday = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short" }).format(d);

/** One random moment of the window, or none when the window is over; the past part of a running window is not used. */
function pickIn(now: Date, timeZone: string, [from, to]: [number, number], rand: () => number): Date[] {
  const day = localMidnight(now, timeZone).getTime();
  const start = Math.max(from, (now.getTime() - day) / (60 * MIN));
  return start < to ? [new Date(day + (start + rand() * (to - start)) * 60 * MIN)] : [];
}

/** The daily logic questions are off for now: set true to bring the three a day back. */
export const LOGIC_QUESTIONS = false;

/** Three logic questions a day (while they are on) and the day's results at 19:30, which are read out either way. */
export const QUIZ_WINDOWS: [number, number][] = [[9, 11], [13, 15], [16, 17.25]];
export const RESULTS_AT = 19.5;
export function quizDay(now: Date, timeZone: string, rand: () => number = Math.random, on = LOGIC_QUESTIONS): { kind: "quiz" | "quiz_results"; runAt: Date }[] {
  const quizzes = on ? QUIZ_WINDOWS.flatMap((w) => pickIn(now, timeZone, w, rand)).map((runAt) => ({ kind: "quiz" as const, runAt })) : [];
  const results = new Date(localMidnight(now, timeZone).getTime() + RESULTS_AT * 60 * MIN);
  return quizzes.length || (!on && now < results) ? [...quizzes, { kind: "quiz_results", runAt: results }] : [];
}

/**
 * Zakovat's texts: one a day from Monday to Saturday, sometimes two (at most two), read in the day so the Sunday game has its material.
 * On Saturday the count evens the week out, so every two texts give their three questions. No text on Sunday: that is the game.
 */
export const ZAKOVAT_TEXT_WINDOWS: [number, number][] = [[9, 12], [14, 17]];
export const SECOND_TEXT = 0.35;
export function zakovatTextCount(now: Date, timeZone: string, weekSoFar: number, rand: () => number = Math.random): 0 | 1 | 2 {
  const day = weekday(now, timeZone);
  if (day === "Sun") return 0;
  if (day === "Sat") return weekSoFar % 2 ? 1 : 2;
  return rand() < SECOND_TEXT ? 2 : 1;
}
export function zakovatTextDay(now: Date, timeZone: string, count: number, rand: () => number = Math.random): { kind: "zakovat_text"; runAt: Date }[] {
  const windows = count >= 2 ? ZAKOVAT_TEXT_WINDOWS : [ZAKOVAT_TEXT_WINDOWS[rand() < 0.5 ? 0 : 1]];
  return windows.flatMap((w) => pickIn(now, timeZone, w, rand)).map((runAt) => ({ kind: "zakovat_text" as const, runAt }));
}

/** The evening: the bot's own posts (joke, call to take part, game offer, its challenge, the members' duel, its word on Zakovat) come between 17:00 and 23:30 only. */
export const EVENING: [number, number] = [17, 23.5];

/**
 * The Sunday game: its questions are made on Saturday at 21:00, the group hears it is open on Sunday at 9:00,
 * and the results come on Monday at 14:00. One planned late (the server was down) runs as soon as it can, the same day.
 */
export const ZK_PREPARE_AT = 21;
export const ZK_OPEN_AT = 9;
export const ZK_RESULTS_AT = 14;
export function zakovatWeekDay(now: Date, timeZone: string): { kind: "zakovat_prepare" | "zakovat_open" | "zakovat_results"; runAt: Date }[] {
  const day = localMidnight(now, timeZone).getTime();
  const at = (h: number) => new Date(Math.max(now.getTime(), day + h * 60 * MIN));
  const hour = (now.getTime() - day) / (60 * MIN);
  switch (weekday(now, timeZone)) {
    case "Sat":
      return [{ kind: "zakovat_prepare", runAt: at(ZK_PREPARE_AT) }];
    case "Sun":
      return hour < 22 ? [{ kind: "zakovat_open", runAt: at(ZK_OPEN_AT) }] : [];
    case "Mon":
      return [{ kind: "zakovat_results", runAt: at(ZK_RESULTS_AT) }];
    default:
      return [];
  }
}

/** Zarda's one line a day about the week's Zakovat, any minute of the evening. */
export const zakovatBanterDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  pickIn(now, timeZone, EVENING, rand).map((runAt) => ({ kind: "zakovat_banter" as const, runAt }));

/** One joke a day, any minute of the evening. */
export const JOKE_WINDOW: [number, number] = EVENING;
export const jokeDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  pickIn(now, timeZone, JOKE_WINDOW, rand).map((runAt) => ({ kind: "joke" as const, runAt }));

/** In the evening the bot calls somebody out itself, early enough that "nobody came" (two hours later) is still said by 23:30;
 *  and it calls two members to a duel that starts by 23:30. A duel after 19:30 counts in the next day's results. */
export const RIVAL_WINDOW: [number, number] = [17, 21.5];
export const DUEL_WINDOW: [number, number] = [17, 23];
export const rivalDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  pickIn(now, timeZone, RIVAL_WINDOW, rand).map((runAt) => ({ kind: "rival_duel" as const, runAt }));
export const duelDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  pickIn(now, timeZone, DUEL_WINDOW, rand).map((runAt) => ({ kind: "duel" as const, runAt }));

/** A poll after lunch and a contest in the evening, after the day's results. */
export const POLL_WINDOW: [number, number] = [12.75, 14.5];
export const CONTEST_WINDOW: [number, number] = [20, 21];
export const pollDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  pickIn(now, timeZone, POLL_WINDOW, rand).map((runAt) => ({ kind: "poll" as const, runAt }));
export const contestDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  pickIn(now, timeZone, CONTEST_WINDOW, rand).map((runAt) => ({ kind: "contest" as const, runAt }));

/** Hours in which the bot may stir up a silent group, and how long the silence must have lasted. */
export const PROVOKE_HOURS: [number, number] = [10, 21.5];
export const QUIET_MIN = 180;
export function mayProvoke(now: Date, timeZone: string, lastPerson: Date | null, lastBot: Date | null): boolean {
  const hour = (now.getTime() - localMidnight(now, timeZone).getTime()) / (60 * MIN);
  const since = (d: Date | null) => (d ? (now.getTime() - d.getTime()) / MIN : Infinity);
  return hour >= PROVOKE_HOURS[0] && hour < PROVOKE_HOURS[1] && since(lastPerson) >= QUIET_MIN && since(lastPerson) < Infinity && since(lastBot) >= 60;
}

/** The duel starts at the next full or half hour that leaves people at least 30 minutes. */
export const duelStart = (now: Date): Date => new Date(Math.ceil((now.getTime() + 30 * MIN) / (30 * MIN)) * 30 * MIN);

/** The presenter: a call to take part and an invitation to a game, both in the evening. */
export const CHEER_WINDOW: [number, number] = EVENING;
export const OFFER_WINDOW: [number, number] = EVENING;
export const cheerDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  pickIn(now, timeZone, CHEER_WINDOW, rand).map((runAt) => ({ kind: "cheer" as const, runAt }));
export const offerDay = (now: Date, timeZone: string, rand: () => number = Math.random) =>
  pickIn(now, timeZone, OFFER_WINDOW, rand).map((runAt) => ({ kind: "offer" as const, runAt }));

export const WEEK_MS = 7 * 864e5;
const isSunday = (d: Date, timeZone: string) => weekday(d, timeZone) === "Sun";

/** The last 19:30 at or before `now`: where one day of points ends and the next begins. */
export function lastResults(now: Date, timeZone: string): Date {
  const at = (d: Date) => new Date(localMidnight(d, timeZone).getTime() + RESULTS_AT * 60 * MIN);
  const today = at(now);
  return today <= now ? today : at(new Date(localMidnight(now, timeZone).getTime() - 1));
}

/** The last Sunday 19:30 at or before `now`: where one week of points ends and the next begins. */
export function lastWeekEnd(now: Date, timeZone: string): Date {
  let end = lastResults(now, timeZone);
  while (!isSunday(end, timeZone)) end = lastResults(new Date(end.getTime() - 1), timeZone);
  return end;
}

/** The week's points are read out on Sunday, five minutes after the day's results. */
export function weeklyDay(now: Date, timeZone: string): { kind: "weekly"; runAt: Date }[] {
  const runAt = new Date(localMidnight(now, timeZone).getTime() + (RESULTS_AT * 60 + 5) * MIN);
  return isSunday(now, timeZone) && now < runAt ? [{ kind: "weekly", runAt }] : [];
}

/**
 * Zarda talks in the chat only in the group's hours (set in the web panel, 18:00 to 23:30 unless changed); outside them nobody
 * is answered (the games keep running). Minutes after local midnight; an end before the start means the window goes past midnight.
 */
export const CHAT_HOURS: [number, number] = [18 * 60, 23 * 60 + 30];
export function chatOpen(now: Date, timeZone: string, start = CHAT_HOURS[0], end = CHAT_HOURS[1]): boolean {
  const m = (now.getTime() - localMidnight(now, timeZone).getTime()) / MIN;
  if (start === end) return true; // all day
  return start < end ? m >= start && m < end : m >= start || m < end;
}
