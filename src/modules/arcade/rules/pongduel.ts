/**
 * Ping-pong between two people. The rally itself runs on the two phones, which talk straight to each other over a live channel;
 * every phone judges only its own end: whether it returned the ball. The phone that missed reports the point here, so the
 * score, the end and the result are kept by the server like at every other table.
 */
import { GOAL, isOver } from "./pong";
import { type Rules, type Seat, RuleError } from "./types";

/** Without a single point for this long the table is closed: whoever leads wins, an even score is a draw. */
const IDLE_MS = 90_000;
export interface PongDuelState {
  seats: Seat[];
  score: [number, number];
  startAt: number;
  deadline: number;
  over: boolean;
  /** somebody walked away */
  gone?: string;
}

export const pongduel: Rules<PongDuelState> = {
  min: 2,
  max: 2,
  bots: false,
  ready: false, // the table starts by itself when the second player comes (rooms.ts)
  start(seats, now) {
    if (seats.length !== 2) throw new RuleError("Ikki kishi kerak");
    return { seats, score: [0, 0], startAt: now + 3000, deadline: now + 3000 + IDLE_MS, over: false };
  },
  act(s, uid, a, now) {
    const me = s.seats.findIndex((x) => x.id === uid);
    if (me < 0 || s.over) throw new RuleError("O'yin tugagan");
    if (a.type === "resign") {
      s.gone = uid;
      s.over = true;
      return;
    }
    if (a.type !== "lost") throw new RuleError("Noma'lum harakat");
    // only the phone that missed reports, and every point only once
    if (a.n !== s.score[0] + s.score[1] + 1) return;
    s.score[1 - me]++;
    s.deadline = now + IDLE_MS;
    if (isOver(s.score[0], s.score[1])) s.over = true;
  },
  tick(s) {
    s.over = true;
  },
  view(s) {
    return { seats: s.seats.map((x) => ({ id: x.id, name: x.name })), score: s.score, startAt: s.startAt, over: s.over, goal: GOAL };
  },
  winners(s) {
    if (!s.over) return null;
    if (s.gone) return s.seats.filter((x) => x.id !== s.gone).map((x) => x.id);
    const [a, b] = s.score;
    return a === b ? [] : [s.seats[a > b ? 0 : 1].id];
  },
  score(s, uid) {
    return s.score[s.seats.findIndex((x) => x.id === uid)] ?? 0;
  },
};
