/**
 * Xodilka: one die, 44 squares, the first to land exactly on the last one wins. Five boards share these rules;
 * what differs is the "?" square, where the player chooses.
 */
import { MAPS, type Kind, type MapId } from "./maps";
import { type Rules, type Seat, RuleError, isAuto, pickOne, rand, shuffle } from "./types";

export const GOAL = 44;
export const MAP_IDS = Object.keys(MAPS) as MapId[];
const TURN_MS = 20_000;
const PICK_MS = 15_000;
const THINK_MS = 700;
const FIRST_MS = 1_800; // the computer opens the game: long enough to see the board first
// how long the phone shows each part of a turn; the server waits that long before the next one
export const DIE_MS = 650;
export const HOP_MS = 190;
export const SLIDE_MS = 520;

export interface Slide {
  seat: number;
  path: number[]; // squares passed, the first is where the pawn stood
  walk: boolean; // hops from square to square; otherwise glides from the first to the last
}
export interface Step {
  n: number;
  seat: number;
  die: number; // 0 = no throw, a choice was made
  what: Kind | null; // the square that acted
  text: string; // the outcome of a choice
  moves: Slide[];
}
export interface Option {
  id: string;
  label: string;
}
export interface TrailState {
  seats: Seat[];
  map: MapId;
  at: number[];
  waits: boolean[];
  turn: number;
  extra: number; // extra throws already given in this turn
  /** the "?" square: what may be chosen, and what is hidden in the chests */
  pick: { options: Option[]; gifts: number[]; six: boolean } | null;
  last: Step | null;
  over: boolean;
  deadline: number;
}

export const showMs = (s: Step | null) => (s ? (s.die ? DIE_MS : 0) + s.moves.reduce((t, m) => t + (m.walk ? HOP_MS * (m.path.length - 1) : SLIDE_MS), 0) + (s.what || s.text ? 500 : 150) : 0);

const nextStation = (s: TrailState) => Object.entries(MAPS[s.map].kinds).find(([c, k]) => k === "event" && Number(c) > s.at[s.turn])?.[0];

/** What a "?" square offers on this board. */
function offer(s: TrailState): Option[] {
  const rivals = s.seats.map((p, i) => ({ id: `r${i}`, label: p.name, i })).filter((r) => r.i !== s.turn && s.at[r.i] > 1);
  const named = (n: number) => rivals.sort((a, b) => s.at[b.i] - s.at[a.i]).slice(0, n).map(({ id, label }) => ({ id, label }));
  switch (s.map) {
    case "ipak":
      return [0, 1, 2].map((i) => ({ id: `c${i}`, label: `${i + 1}-sandiq` }));
    case "dengiz":
      return [{ id: "sail", label: "Yelkanni ochish: +6 yoki -3" }, { id: "anchor", label: "Langar tashlash: +1" }];
    case "shahar":
      return [...(nextStation(s) ? [{ id: "metro", label: "Metro: keyingi bekat, 1 navbat kutish" }] : []), { id: "foot", label: "Piyoda: +2" }];
    case "tog":
      return [...named(3).map((o) => ({ ...o, label: `${o.label}: 4 katak pastga` })), { id: "rope", label: "Arqon bilan o'zim: +3" }];
    case "oy":
      return [...named(3).map((o) => ({ ...o, label: `${o.label} bilan joy almashish` })), { id: "jet", label: "Uchib o'tish: +2" }];
  }
}

function glide(s: TrailState, step: Step, seat: number, to: number) {
  const end = Math.min(GOAL, Math.max(1, to));
  if (end === s.at[seat]) return;
  step.moves.push({ seat, path: [s.at[seat], end], walk: false });
  s.at[seat] = end;
}

/** The move is made: push whoever stands there, then see who throws next. */
function finish(s: TrailState, step: Step, six: boolean, now: number) {
  const me = s.turn;
  const cell = s.at[me];
  if (cell > 1 && cell < GOAL && step.moves.some((m) => m.seat === me)) s.at.forEach((c, i) => i !== me && c === cell && glide(s, step, i, c - 3));
  s.last = step;
  s.pick = null;
  if (cell === GOAL) {
    s.over = true;
    s.deadline = 0;
    return;
  }
  if (six && s.extra < 2 && !s.waits[me]) s.extra++;
  else pass(s);
  clock(s, now);
}

function pass(s: TrailState) {
  s.extra = 0;
  s.turn = (s.turn + 1) % s.seats.length;
  while (s.waits[s.turn]) {
    s.waits[s.turn] = false;
    s.turn = (s.turn + 1) % s.seats.length;
  }
}

function clock(s: TrailState, now: number) {
  s.deadline = now + showMs(s.last) + (isAuto(s.seats[s.turn]) ? THINK_MS : s.pick ? PICK_MS : TURN_MS);
}

const step = (s: TrailState, die: number, text = ""): Step => ({ n: (s.last?.n ?? 0) + 1, seat: s.turn, die, what: null, text, moves: [] });

export function throwDie(s: TrailState, die: number, now: number) {
  const me = s.turn;
  const st = step(s, die);
  const path = [s.at[me]];
  for (let i = 0, d = 1; i < die; i++) {
    const c = path[path.length - 1];
    if (c === GOAL) d = -1; // the surplus is walked back
    path.push(c + d);
  }
  st.moves.push({ seat: me, path, walk: true });
  const cell = (s.at[me] = path[path.length - 1]);
  const { kinds, up, down } = MAPS[s.map];
  const kind = kinds[cell] ?? null;
  st.what = kind;
  if (kind === "event") {
    s.last = st;
    s.pick = { options: offer(s), gifts: shuffle([5, 3, -2]), six: die === 6 };
    clock(s, now);
    return;
  }
  if (kind === "fwd") glide(s, st, me, cell + 3);
  if (kind === "back") glide(s, st, me, cell - 3);
  if (kind === "up") glide(s, st, me, up);
  if (kind === "down") glide(s, st, me, down);
  if (kind === "stop") s.waits[me] = true;
  finish(s, st, die === 6 || kind === "again", now);
}

function choose(s: TrailState, id: string, now: number) {
  const { options, gifts, six } = s.pick!;
  if (!options.some((o) => o.id === id)) throw new RuleError("Bunday tanlov yo'q");
  const me = s.turn;
  const here = s.at[me];
  const st = step(s, 0);
  const go = (d: number, why: string) => {
    st.text = `${why}: ${Math.abs(d)} katak ${d > 0 ? "oldinga" : "orqaga"}`;
    glide(s, st, me, here + d);
  };
  const rival = id[0] === "r" && id !== "rope" ? Number(id.slice(1)) : -1;
  if (id[0] === "c") go(gifts[Number(id[1])], "Sandiq");
  else if (id === "sail") go(rand() < 0.5 ? 6 : -3, "Shamol");
  else if (id === "anchor") go(1, "Langar");
  else if (id === "foot") go(2, "Piyoda");
  else if (id === "rope") go(3, "Arqon");
  else if (id === "jet") go(2, "Uchish");
  else if (id === "metro") {
    st.text = "Metro: keyingi bekatga";
    glide(s, st, me, Number(nextStation(s)));
    s.waits[me] = true;
  } else if (s.map === "tog") {
    st.text = `Ko'chki ${s.seats[rival].name} ustiga tushdi`;
    glide(s, st, rival, s.at[rival] - 4);
  } else {
    st.text = `${s.seats[rival].name} bilan joy almashdi`;
    const there = s.at[rival];
    glide(s, st, me, there);
    glide(s, st, rival, here);
  }
  finish(s, st, six, now);
}

/** The computer's choice: overtake the leader if that gains something, otherwise move itself. */
function wish(s: TrailState): string {
  const { options } = s.pick!;
  const own = options[options.length - 1].id;
  const lead = options[0].id;
  if (s.map === "ipak" || s.map === "dengiz") return pickOne(options).id;
  if (lead === own || lead === "metro") return lead;
  const gap = s.at[Number(lead.slice(1))] - s.at[s.turn];
  return gap > (s.map === "oy" ? 2 : -4) ? lead : own;
}

export const trail: Rules<TrailState> = {
  min: 2,
  max: 6,
  bots: true,
  options: MAP_IDS,
  start(seats, now, option) {
    const turn = Math.floor(rand() * seats.length);
    return { seats, map: (option as MapId) ?? MAP_IDS[0], at: seats.map(() => 1), waits: seats.map(() => false), turn, extra: 0, pick: null, last: null, over: false, deadline: now + (isAuto(seats[turn]) ? FIRST_MS : TURN_MS) };
  },
  act(s, uid, a, now) {
    if (s.over) throw new RuleError("O'yin tugagan");
    const me = s.seats.findIndex((p) => p.id === uid);
    if (me < 0) throw new RuleError("Siz bu o'yinda emassiz");
    if (me !== s.turn) throw new RuleError("Navbat sizda emas");
    if (a.type === "roll" && !s.pick) throwDie(s, 1 + Math.floor(rand() * 6), now);
    else if (a.type === "pick" && s.pick) choose(s, String(a.id), now);
    else throw new RuleError("Hozir bunday qilib bo'lmaydi");
    s.seats[me].missed = 0;
  },
  tick(s, now) {
    const seat = s.seats[s.turn];
    if (!seat.bot) seat.missed = (seat.missed ?? 0) + 1;
    if (s.pick) choose(s, wish(s), now);
    else throwDie(s, 1 + Math.floor(rand() * 6), now);
  },
  view: (s) => ({
    seats: s.seats.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, away: !p.bot && isAuto(p) })),
    map: s.map,
    at: s.at,
    waits: s.waits,
    turn: s.turn,
    options: s.pick?.options ?? null, // what the chests hold stays on the server
    last: s.last,
    over: s.over,
    deadline: s.deadline,
    total: s.pick ? PICK_MS : TURN_MS,
  }),
  winners: (s) => (s.over ? [s.seats[s.at.indexOf(GOAL)].id] : null),
};
export interface TrailView {
  seats: { id: string; name: string; bot: boolean; away: boolean }[];
  map: MapId;
  at: number[];
  waits: boolean[];
  turn: number;
  options: Option[] | null;
  last: Step | null;
  over: boolean;
  deadline: number;
  total: number;
}
