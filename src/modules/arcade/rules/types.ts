/** Shared contracts of the room games. Rules are pure: no clock, no I/O, so phone and server run the same code. */
export type RoomGame = "uno" | "mafia" | "checkers" | "duel";
export type SoloGame = "jump" | "pong" | "checkers_ai";
export type AnyGame = RoomGame | SoloGame;

export interface Seat {
  id: string; // Telegram user id, or "bot1", "bot2"...
  name: string;
  bot?: boolean;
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
  start(seats: Seat[], now: number): S;
  /** Mutates the state it is given (the caller passes a copy). */
  act(s: S, uid: string, action: Record<string, unknown>, now: number): void;
  /** The deadline has passed: play for whoever is late, or move to the next phase. */
  tick(s: S, now: number): void;
  /** What this player may see. */
  view(s: S, uid: string): unknown;
  /** null while the game goes on; an empty list means a draw. */
  winners(s: S): string[] | null;
}

export function shuffle<T>(list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
export const pickOne = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
export const isAuto = (s: Seat) => !!s.bot || (s.missed ?? 0) >= 2;
