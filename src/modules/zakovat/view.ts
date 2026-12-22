/** What the phone sees of the week's Zakovat. Shared by the server and the web app, so nothing here may touch the database. */

/** 45 seconds a question: the text alone for the first 20, then the four options for 25 more. */
export const READ_MS = 20_000;
export const ANSWER_MS = 25_000;
export const QUESTION_MS = READ_MS + ANSWER_MS;
/**
 * The spinning top turns for TURN_MS. As in the TV game, when it stops on a sector already played the arrow moves on clockwise,
 * one sector per STEP_MS, to the first one nobody has played; that one glows for LAND_MS. The question's 45 seconds start after all that.
 */
export const TURN_MS = 4600;
export const STEP_MS = 450;
export const LAND_MS = 1100;
export const spinMs = (hops: number) => TURN_MS + hops * STEP_MS + LAND_MS;

/** Steps clockwise from sector `from` to sector `to` (both from 1). */
export const hopsBetween = (from: number, to: number, total: number) => (((to - from) % total) + total) % total;

/** The first sector at or after `at`, going clockwise, that nobody has drawn; null when every one is taken. */
export function nextFree(at: number, total: number, taken: ReadonlySet<number>): number | null {
  for (let i = 0; i < total; i++) {
    const n = ((at - 1 + i) % total) + 1;
    if (!taken.has(n)) return n;
  }
  return null;
}
/** Points for each right answer, given out with the results. */
export const ZAKOVAT_POINTS = 23;

export interface ZkQuestion {
  /** sector on the table, from 1 */
  n: number;
  /** where the arrow stopped before moving on past played sectors (= n when it stopped on a free one) */
  stopAt: number;
  question: string;
  /** server time the question was drawn */
  startedAt: number;
  /** null until the first 20 seconds are over: the phone cannot show what it has not been sent */
  options: string[] | null;
  /** what this person chose; the right answer is never sent */
  choice: number | null;
}

export interface ZkView {
  /** soon = the week's texts are being collected; open = Sunday; closed = waiting for Monday's results */
  state: "soon" | "open" | "closed";
  opensAt: number;
  closesAt: number;
  resultsAt: number;
  /** texts sent to the group this week, and the questions made of them (0 until Sunday) */
  texts: number;
  total: number;
  /** sectors already drawn by anybody, and those drawn by this person */
  taken: number[];
  mine: number[];
  /** how many questions each member may play: questions shared out between the group's members */
  quota: number;
  members: number;
  current: ZkQuestion | null;
  now: number;
}

/** The menu tile needs only this much. */
export interface ZkBrief {
  state: ZkView["state"];
  /** questions this person may still play */
  left: number;
  /** texts collected for the next game */
  texts: number;
  opensAt: number;
  resultsAt: number;
}
