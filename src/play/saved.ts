import type { Tape } from "@/modules/arcade/rules/local";
import type { RoomGame } from "@/modules/arcade/rules/types";
import { gid, me } from "./api";

/** A table opened on this phone: it is on screen at once, the server gets to know of it in the background. */
export interface Fresh {
  type: RoomGame;
  option?: string;
  rival?: boolean;
  /** go on with the game that was left in the middle */
  resume?: boolean;
}
// ---- a game against the computer that was left in the middle ----
interface Saved {
  uid: string;
  gid: string;
  room: string | null;
  run: string;
  tape: Tape;
  clock: number;
}
const KEY = "play:game";
export function savedGame(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    return s && s.uid === me() && s.gid === gid() ? s : null;
  } catch {
    return null;
  }
}
export function keepGame(s: Saved | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage is full or blocked: the game only cannot be continued later */
  }
}
