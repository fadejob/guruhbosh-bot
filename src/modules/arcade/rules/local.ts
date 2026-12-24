/**
 * A table where one person plays only against the computer needs no server: the phone runs these same rules by itself.
 * A seed and the list of steps are enough to play the whole game again, and that is how the server works out who won.
 */
import { checkers } from "./checkers";
import { duel } from "./jump";
import { mafia } from "./mafia";
import { trail } from "./trail";
import { type RoomGame, type Rules, type Seat, RuleError, isBotName, withDice } from "./types";
import { uno } from "./uno";
import { xo } from "./xo";

// Detektiv and Escape Room are missing on purpose: their answers must never reach a phone.
const RULES: Partial<Record<RoomGame, Rules<any>>> = { uno, trail, mafia, duel, xo, checkers };
export const localRules = (type: string): Rules<any> | undefined => (Object.hasOwn(RULES, type) ? RULES[type as RoomGame] : undefined);

/** When, who ("" = the deadline has passed) and what. */
export type Step = [at: number, who: string, action?: Record<string, unknown>];
export interface Tape {
  type: RoomGame;
  seed: number;
  seats: Seat[];
  option?: string;
  began: number;
  steps: Step[];
}
export interface LocalGame {
  tape: Tape;
  state: any;
  dice: number;
}
export const MAX_STEPS = 3000;

/** One roll of mulberry32: the next state of the dice and a number from 0 to 1. */
function roll(d: number): [number, number] {
  const n = (d + 0x6d2b79f5) | 0;
  let t = Math.imul(n ^ (n >>> 15), 1 | n);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [n, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
}
function rolling<T>(from: number, fn: () => T): [T, number] {
  let d = from;
  const out = withDice(() => {
    const [next, x] = roll(d);
    d = next;
    return x;
  }, fn);
  return [out, d];
}

const rulesOf = (t: Tape) => {
  const rules = localRules(t.type);
  if (!rules) throw new RuleError("Bunday o'yin yo'q");
  return rules;
};

export function begin(head: Omit<Tape, "steps">): LocalGame {
  const tape: Tape = { ...head, steps: [] };
  const [state, dice] = rolling(tape.seed | 0, () => rulesOf(tape).start(structuredClone(tape.seats), tape.began, tape.option));
  return { tape, state, dice };
}

/** The game after one more step; the given game stays as it was, also when the step breaks a rule. */
export function step(g: LocalGame, s: Step): LocalGame {
  const rules = rulesOf(g.tape);
  const state = structuredClone(g.state);
  const [, dice] = rolling(g.dice, () => (s[1] ? rules.act(state, s[1], s[2] ?? {}, s[0]) : rules.tick(state, s[0])));
  return { tape: { ...g.tape, steps: [...g.tape.steps, s] }, state, dice };
}

/** Play a tape again. Nothing on it is believed: every step must be allowed at its time, and the computer moves by itself except at draughts, where it thinks by the clock. */
export function replayTape(t: Tape, me: string): LocalGame {
  const wrong = () => new RuleError("Noto'g'ri natija");
  const rules = rulesOf(t);
  const seats = Array.isArray(t.seats) ? t.seats : [];
  const bots = seats.filter((s) => s?.id !== me);
  if (seats.length < rules.min || seats.length > rules.max || bots.length !== seats.length - 1 || new Set(seats.map((s) => s.id)).size !== seats.length || !bots.every((s) => isBotName(s.id, s.name))) throw wrong();
  const option = t.option || undefined; // a game without a choice may say ""
  if (option !== undefined && !rules.options?.includes(option)) throw wrong();
  if (!Number.isFinite(t.began) || !Number.isInteger(t.seed) || !Array.isArray(t.steps) || t.steps.length > MAX_STEPS) throw wrong();
  const g = begin({ type: t.type, seed: t.seed, option, began: t.began, seats: seats.map((s) => (s.id === me ? { id: me, name: s.name } : { id: s.id, name: s.name, bot: true, level: [0, 1, 2].includes(s.level!) ? s.level : 1 })) });
  let now = t.began;
  // the state is ours alone here, so the steps are played on it directly instead of on copies
  [, g.dice] = rolling(g.dice, () => {
    for (const s of t.steps) {
      if (!Array.isArray(s) || !(s[0] >= now) || rules.winners(g.state)) throw wrong();
      now = s[0];
      if (!s[1]) {
        if (!g.state.deadline || now < g.state.deadline) throw wrong();
        rules.tick(g.state, now);
      } else {
        if (s[1] !== me && !(t.type === "checkers" && bots.some((b) => b.id === s[1]) && s[2]?.type === "move")) throw wrong();
        rules.act(g.state, s[1], { ...s[2] }, now);
      }
    }
  });
  return { ...g, tape: { ...g.tape, steps: t.steps } };
}
