/**
 * Russian draughts (shashka): men capture in all four directions, kings fly, capturing is mandatory,
 * a man that reaches the last row in the middle of a capture goes on as a king, captured pieces leave the board only
 * after the whole move. Draw: 15 moves each with kings only and no capture, or the same position three times.
 */
import { type Rules, type Seat, RuleError, isAuto } from "./types";

/** 64 cells, row by row from the top; 1/2 white man/king (bottom, moves up), -1/-2 black. */
export type Board = number[];
export type Side = 1 | -1;
export interface Move {
  path: number[];
  captured: number[];
}

export const MOVE_MS = 60_000;
const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const;
const DRAW_PLIES = 30;

export function initialBoard(): Board {
  return Array.from({ length: 64 }, (_, i) => {
    const r = i >> 3;
    if ((r + (i & 7)) % 2 === 0) return 0;
    return r < 3 ? -1 : r > 4 ? 1 : 0;
  });
}

const inside = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;
const promotes = (piece: number, row: number) => (piece === 1 && row === 0) || (piece === -1 && row === 7);

function captures(b: Board, from: number, piece: number, side: Side, taken: number[], path: number[], out: Move[]) {
  let extended = false;
  for (const [dr, dc] of DIRS) {
    let r = (from >> 3) + dr;
    let c = (from & 7) + dc;
    if (Math.abs(piece) === 2) {
      while (inside(r, c) && b[r * 8 + c] === 0) {
        r += dr;
        c += dc;
      }
    }
    if (!inside(r, c)) continue;
    const victim = r * 8 + c;
    if (Math.sign(b[victim]) !== -side || taken.includes(victim)) continue;
    const landings: number[] = [];
    r += dr;
    c += dc;
    while (inside(r, c) && b[r * 8 + c] === 0) {
      landings.push(r * 8 + c);
      if (Math.abs(piece) !== 2) break;
      r += dr;
      c += dc;
    }
    if (!landings.length) continue;
    extended = true;
    const goingOn: Move[] = [];
    const stops: Move[] = [];
    for (const to of landings) {
      const next = promotes(piece, to >> 3) ? piece * 2 : piece;
      const sub: Move[] = [];
      captures(b, to, next, side, [...taken, victim], [...path, to], sub);
      // a king must land where it can go on capturing, if there is such a cell
      if (sub.length === 1 && sub[0].path.length === path.length + 1) stops.push(sub[0]);
      else goingOn.push(...sub);
    }
    out.push(...(goingOn.length ? goingOn : stops));
  }
  if (!extended && taken.length) out.push({ path, captured: taken });
}

export function legalMoves(b: Board, side: Side): Move[] {
  const takes: Move[] = [];
  const quiet: Move[] = [];
  for (let i = 0; i < 64; i++) {
    const piece = b[i];
    if (Math.sign(piece) !== side) continue;
    b[i] = 0; // the moving piece does not block itself
    captures(b, i, piece, side, [], [i], takes);
    b[i] = piece;
    if (takes.length) continue;
    for (const [dr, dc] of DIRS) {
      if (Math.abs(piece) === 1 && dr !== -side) continue;
      let r = (i >> 3) + dr;
      let c = (i & 7) + dc;
      while (inside(r, c) && b[r * 8 + c] === 0) {
        quiet.push({ path: [i, r * 8 + c], captured: [] });
        if (Math.abs(piece) === 1) break;
        r += dr;
        c += dc;
      }
    }
  }
  return takes.length ? takes : quiet;
}

export function applyMove(b: Board, m: Move): Board {
  const n = b.slice();
  let piece = n[m.path[0]];
  n[m.path[0]] = 0;
  for (const x of m.captured) n[x] = 0;
  for (const p of m.path.slice(1)) if (promotes(piece, p >> 3)) piece *= 2;
  n[m.path[m.path.length - 1]] = piece;
  return n;
}

export const sameMove = (m: Move, path: number[]) => m.path.length === path.length && m.path.every((x, i) => x === path[i]);

/** Position plus what the draw rules need. */
export interface Position {
  board: Board;
  side: Side;
  quiet: number;
  seen: Record<string, number>;
}
export const newPosition = (): Position => ({ board: initialBoard(), side: 1, quiet: 0, seen: {} });

export function advance(p: Position, m: Move): Position {
  const kingMove = Math.abs(p.board[m.path[0]]) === 2 && !m.captured.length;
  const board = applyMove(p.board, m);
  const side = -p.side as Side;
  const key = `${side}${board.join("")}`;
  // positions before a capture or a man's move can never come back
  const seen = kingMove ? { ...p.seen, [key]: (p.seen[key] ?? 0) + 1 } : { [key]: 1 };
  return { board, side, quiet: kingMove ? p.quiet + 1 : 0, seen };
}

/** Winner, 0 for a draw, null while the game goes on. */
export function outcome(p: Position): Side | 0 | null {
  if (!legalMoves(p.board, p.side).length) return -p.side as Side;
  if (p.quiet >= DRAW_PLIES || Object.values(p.seen).some((n) => n >= 3)) return 0;
  return null;
}

// ---- computer player ----
function evaluate(b: Board, side: Side): number {
  let v = 0;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const s = Math.sign(p);
    const r = i >> 3;
    const c = i & 7;
    if (Math.abs(p) === 2) v += s * 320;
    else v += s * (100 + (s === 1 ? 7 - r : r) * 4 + (c > 1 && c < 6 && r > 1 && r < 6 ? 5 : 0) + ((s === 1 && r === 7) || (s === -1 && r === 0) ? 8 : 0));
  }
  return v * side;
}

class OutOfTime extends Error {}

function search(b: Board, side: Side, depth: number, alpha: number, beta: number, until: number): number {
  if (Date.now() > until) throw new OutOfTime();
  const moves = legalMoves(b, side);
  if (!moves.length) return -10_000 - depth;
  if (depth <= 0 && !moves[0].captured.length) return evaluate(b, side); // never stop in the middle of an exchange
  for (const m of moves) {
    const v = -search(applyMove(b, m), -side as Side, depth - 1, -beta, -alpha, until);
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}

export const LEVELS = [
  { depth: 1, slip: 0.25, ms: 60 },
  { depth: 4, slip: 0.05, ms: 150 },
  { depth: 10, slip: 0, ms: 450 },
];

export function chooseMove(b: Board, side: Side, level: number): Move {
  const { depth, slip, ms } = LEVELS[level] ?? LEVELS[1];
  const moves = legalMoves(b, side);
  if (moves.length === 1) return moves[0];
  if (Math.random() < slip) return moves[Math.floor(Math.random() * moves.length)];
  const until = Date.now() + ms;
  let order = moves.map((m) => ({ m, v: Math.random() }));
  try {
    for (let d = 1; d <= depth; d++) {
      const scored: typeof order = [];
      let alpha = -Infinity;
      for (const { m } of order) {
        const v = -search(applyMove(b, m), -side as Side, d - 1, -Infinity, -alpha + 1, until);
        scored.push({ m, v: v + Math.random() * 0.5 });
        if (v > alpha) alpha = v;
      }
      order = scored.sort((x, y) => y.v - x.v);
    }
  } catch (e) {
    if (!(e instanceof OutOfTime)) throw e;
  }
  return order[0].m;
}

// ---- two people in a room ----
export interface CheckersState extends Position {
  seats: Seat[]; // seats[0] plays white
  last: Move | null;
  winner: string | null;
  over: boolean;
  why: "" | "time" | "resign" | "draw";
  deadline: number;
}

function finish(s: CheckersState, winner: string | null, why: CheckersState["why"]) {
  s.over = true;
  s.winner = winner;
  s.why = why;
  s.deadline = 0;
}

const BOT_MS = 1_000;
const mover = (s: CheckersState) => s.seats[s.side === 1 ? 0 : 1];
const turnMs = (s: CheckersState) => (mover(s).bot ? BOT_MS + Math.random() * 1_000 : MOVE_MS);

function play(s: CheckersState, m: Move, now: number) {
  Object.assign(s, advance(s, m));
  s.last = m;
  const o = outcome(s);
  if (o === null) s.deadline = now + turnMs(s);
  else finish(s, o === 0 ? null : s.seats[o === 1 ? 0 : 1].id, o === 0 ? "draw" : "");
}

export const checkers: Rules<CheckersState> = {
  min: 2,
  max: 2,
  bots: true,
  start(seats, now) {
    const s: CheckersState = { ...newPosition(), seats: Math.random() < 0.5 ? seats : [...seats].reverse(), last: null, winner: null, over: false, why: "", deadline: 0 };
    s.deadline = now + turnMs(s);
    return s;
  },
  act(s, uid, a, now) {
    if (s.over) throw new RuleError("O'yin tugagan");
    const mine = s.seats.findIndex((p) => p.id === uid);
    if (mine < 0) throw new RuleError("Siz bu o'yinda emassiz");
    const other = s.seats[1 - mine].id;
    if (a.type === "resign") return finish(s, other, "resign");
    if (a.type !== "move" || !Array.isArray(a.path)) throw new RuleError("Noma'lum yurish");
    if ((mine === 0 ? 1 : -1) !== s.side) throw new RuleError("Navbat sizniki emas");
    const m = legalMoves(s.board, s.side).find((x) => sameMove(x, a.path as number[]));
    if (!m) throw new RuleError("Bunday yurib bo'lmaydi");
    play(s, m, now);
  },
  tick(s, now) {
    if (s.over) return;
    const seat = mover(s);
    if (seat.bot) play(s, chooseMove(s.board, s.side, seat.level ?? 1), now);
    else finish(s, s.seats[s.side === 1 ? 1 : 0].id, "time");
  },
  view(s, uid) {
    const mine = s.seats.findIndex((p) => p.id === uid);
    return {
      seats: s.seats.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, away: !p.bot && isAuto(p) })),
      board: s.board, side: s.side, mySide: mine === 1 ? -1 : 1, last: s.last, winner: s.winner, over: s.over, why: s.why, deadline: s.deadline, total: MOVE_MS,
    };
  },
  winners: (s) => (s.over ? (s.winner ? [s.winner] : []) : null),
};
