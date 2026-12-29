/** Shared contracts of the room games. Rules are pure: no clock, no I/O, so phone and server run the same code. */
export type RoomGame = "uno" | "mafia" | "checkers" | "duel" | "trail" | "xo" | "detective" | "escape" | "pongduel";
export type SoloGame = "jump" | "pong" | "checkers_ai" | "xo_ai";
export type AnyGame = RoomGame | SoloGame;

export interface Seat {
  id: string; // Telegram user id, or "bot1", "bot2"...
  name: string;
  bot?: boolean;
  /** how well the computer plays this seat: 0 easy, 1 middling (usual), 2 hard */
  level?: number;
  /** turns missed in a row; from 2 on the seat is played by the computer until the person acts again */
  missed?: number;
}

/** A rule was broken by the player; the message is shown as is. */
export class RuleError extends Error {}

export interface Rules<S extends { deadline: number }> {
  min: number;
  max: number;
  /** computer players may fill the seats */
  bots: boolean;
  /** what the host may choose before the start, such as the board; the first is the usual one */
  options?: string[];
  /** the host may start only when everybody else at the table has said they are ready */
  ready?: boolean;
  start(seats: Seat[], now: number, option?: string): S;
  /** Mutates the state it is given (the caller passes a copy). */
  act(s: S, uid: string, action: Record<string, unknown>, now: number): void;
  /** The deadline has passed: play for whoever is late, or move to the next phase. */
  tick(s: S, now: number): void;
  /** What this player may see. */
  view(s: S, uid: string): unknown;
  /** null while the game goes on; an empty list means a draw. */
  winners(s: S): string[] | null;
  /** The game's own score of one person, kept with the result. */
  score?(s: S, uid: string): number;
}

/** Every roll, shuffle and choice of the rules comes from here, so a game with a known seed can be played again move by move. */
let dice: () => number = Math.random;
export const rand = () => dice();
/** Run `fn` with these dice; only for code that does not wait for anything. */
export function withDice<T>(next: () => number, fn: () => T): T {
  const usual = dice;
  dice = next;
  try {
    return fn();
  } finally {
    dice = usual;
  }
}

export function shuffle<T>(list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
export const pickOne = <T,>(list: T[]): T => list[Math.floor(rand() * list.length)];
export const isAuto = (s: Seat) => !!s.bot || (s.missed ?? 0) >= 2;

/** The group's bot is the first computer player at every table; the others only fill the empty seats. */
export const BOT_NAME = "Zarda";
export const BOT_ID = "bot1";
const BOT_NAMES = ["Botir", "Robiya", "Sherzod", "Gulnoza", "Rustam", "Zulfiya", "Farhod", "Malika", "Ulug'bek", "Nodira", "Temur", "Barno"];
/** Whether a computer player may carry this name; tables played on a phone name their own. */
export const isBotName = (id: string, name: string) => /^bot\d{1,2}$/.test(id) && (id === BOT_ID ? name === BOT_NAME : BOT_NAMES.includes(name));
/** The same seats with exactly `n` computer players (as far as `max` allows). Phone and server get the same answer, so the phone need not wait. */
export function withBots(seats: Seat[], n: number, max: number): Seat[] {
  const people = seats.filter((s) => !s.bot).length;
  const want = Math.max(0, Math.min(Math.floor(n) || 0, max - people, BOT_NAMES.length));
  const out = seats.slice();
  while (out.length - people > want) out.splice(out.findLastIndex((s) => s.bot), 1);
  const shift = [...(seats.find((s) => !s.bot)?.id ?? "")].reduce((a, c) => a + c.charCodeAt(0), 0);
  for (let k = 1; out.length - people < want; k++) {
    if (out.some((s) => s.id === `bot${k}`)) continue;
    out.push({ id: `bot${k}`, name: k === 1 ? BOT_NAME : BOT_NAMES[(shift + k) % BOT_NAMES.length], bot: true });
  }
  return out;
}
