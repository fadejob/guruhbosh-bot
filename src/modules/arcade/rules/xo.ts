/** X-O on 3x3. "klassik": three in a row. "cheksiz": everybody keeps three marks, the fourth removes the oldest. */
import { type Rules, type Seat, RuleError, pickOne } from "./types";

export type Mode = "klassik" | "cheksiz";
export const MODES: Mode[] = ["klassik", "cheksiz"];
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
/** A "cheksiz" game this long is a draw. */
const LONGEST = 60;

/** Marks on the board after these moves (X moves first): the squares of X and of O, oldest first. */
export function marks(mode: Mode, moves: number[]): [number[], number[]] {
  const of = (side: number) => moves.filter((_, i) => i % 2 === side).slice(mode === "cheksiz" ? -3 : 0);
  return [of(0), of(1)];
}
export const lineOf = (cells: number[]) => LINES.find((l) => l.every((c) => cells.includes(c))) ?? null;
export function free(mode: Mode, moves: number[]): number[] {
  const [x, o] = marks(mode, moves);
  return [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((c) => !x.includes(c) && !o.includes(c));
}
/** 0 = X won, 1 = O won, -1 = draw, null = goes on. Only the side that has just moved can have won. */
export function result(mode: Mode, moves: number[]): number | null {
  const side = (moves.length - 1) % 2;
  if (moves.length && lineOf(marks(mode, moves)[side])) return side;
  return moves.length >= (mode === "klassik" ? 9 : LONGEST) ? -1 : null;
}

/** Worth of the position for whoever moves next. */
function search(mode: Mode, moves: number[], depth: number, a: number, b: number): number {
  const r = result(mode, moves);
  if (r !== null) return r < 0 ? 0 : -(20 + depth); // the other side has just won; sooner is worse
  if (!depth) return 0;
  for (const c of free(mode, moves)) {
    a = Math.max(a, -search(mode, [...moves, c], depth - 1, -b, -a));
    if (a >= b) break;
  }
  return a;
}

export function chooseCell(mode: Mode, moves: number[], level: number): number {
  const cells = free(mode, moves);
  if (moves.length < 2) return !level ? pickOne(cells) : cells.includes(4) ? 4 : pickOne(level === 2 ? [0, 2, 6, 8] : cells); // an edge against the centre loses
  if (Math.random() < [0.55, 0.15, 0][level]) return pickOne(cells);
  const depth = level === 2 ? (mode === "klassik" ? 9 : 8) : level === 1 ? 3 : 1;
  const rated = cells.map((c) => ({ c, v: -search(mode, [...moves, c], depth - 1, -99, 99) }));
  const best = Math.max(...rated.map((x) => x.v));
  return pickOne(rated.filter((x) => x.v === best)).c;
}

// ---- two people: a match of up to five boards, two wins are enough ----
const TURN_MS = 20_000;
const REST_MS = 2_600;
const ROUNDS = 5;
export interface XoState {
  seats: Seat[];
  mode: Mode;
  moves: number[];
  first: number; // the seat that plays X
  wins: [number, number];
  round: number;
  rest: boolean; // the board is decided, the next one comes at the deadline
  over: boolean;
  gone: number; // the seat that gave up or ran out of time; -1 = nobody
  deadline: number;
}
const turnOf = (s: XoState) => (s.first + s.moves.length) % 2;

function lose(s: XoState, seat: number) {
  s.over = true;
  s.gone = seat;
  s.deadline = 0;
}

const BOT_MS = 900;
const turnMs = (s: XoState) => (s.seats[turnOf(s)].bot ? BOT_MS + Math.random() * 900 : TURN_MS);

function put(s: XoState, seat: number, cell: number, now: number) {
  s.moves.push(cell);
  s.deadline = now + turnMs(s);
  const r = result(s.mode, s.moves);
  if (r === null) return;
  if (r >= 0) s.wins[seat]++;
  if (Math.max(...s.wins) === 2 || s.round === ROUNDS) {
    s.over = true;
    s.deadline = 0;
  } else {
    s.rest = true;
    s.deadline = now + REST_MS;
  }
}

export const xo: Rules<XoState> = {
  min: 2,
  max: 2,
  bots: true,
  options: MODES,
  start(seats, now, option) {
    const s: XoState = { seats, mode: (option as Mode) ?? "klassik", moves: [], first: Math.random() < 0.5 ? 0 : 1, wins: [0, 0], round: 1, rest: false, over: false, gone: -1, deadline: 0 };
    s.deadline = now + turnMs(s);
    return s;
  },
  act(s, uid, a, now) {
    if (s.over) throw new RuleError("O'yin tugagan");
    const me = s.seats.findIndex((p) => p.id === uid);
    if (me < 0) throw new RuleError("Siz bu o'yinda emassiz");
    if (a.type === "resign") return lose(s, me);
    if (a.type !== "put") throw new RuleError("Noma'lum yurish");
    if (s.rest || turnOf(s) !== me) throw new RuleError("Navbat sizda emas");
    const cell = Number(a.cell);
    if (!free(s.mode, s.moves).includes(cell)) throw new RuleError("Bu katak band");
    put(s, me, cell, now);
  },
  tick(s, now) {
    const seat = turnOf(s);
    if (!s.rest) return s.seats[seat].bot ? put(s, seat, chooseCell(s.mode, s.moves, s.seats[seat].level ?? 1), now) : lose(s, seat);
    s.rest = false;
    s.moves = [];
    s.round++;
    s.first = 1 - s.first;
    s.deadline = now + turnMs(s);
  },
  view: (s) => ({ ...s, seats: s.seats.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, away: false })), total: TURN_MS }),
  winners(s) {
    if (!s.over) return null;
    if (s.gone >= 0) return [s.seats[1 - s.gone].id];
    return s.wins[0] === s.wins[1] ? [] : [s.seats[s.wins[0] > s.wins[1] ? 0 : 1].id];
  },
};
