import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomView } from "@/modules/arcade/rooms";
import type { BoardRow } from "@/modules/arcade/scores";
import type { ZkBrief } from "@/modules/zakovat/view";
import { listen, type LiveConfig } from "./live";
import { initData } from "./tg";

export type { RoomView, BoardRow };
export interface OpenTable {
  id: string;
  type: string;
  status: string;
  host: string;
  players: { id: string; name: string; bot: boolean }[];
  max: number;
}
export interface HomeData {
  rooms: OpenTable[];
  stats: { points: number; rank: number; best: Record<string, number> };
  zakovat?: ZkBrief | null;
}
export interface Session extends HomeData {
  token: string;
  me: { id: string; name: string };
  gid: string;
  groups: { id: string; title: string }[];
  room: string | null;
  /** opened from the group's Zakovat button */
  toZakovat?: boolean;
  live: LiveConfig | null;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
  /** The server understood and said no; asking again would not help. Anything else is the line or a passing fault. */
  get refused() {
    return this.status >= 400 && this.status < 500 && this.status !== 408 && this.status !== 429;
  }
}
export const OFFLINE = 0;

/** How hard the bot plays this person in the games alone; the server works it out from their results and sends it along. */
const levels: Record<string, number> = {};
export const soloLevel = (game: string) => levels[game] ?? 1;

let session: Promise<Session> | null = null;
let ready: Session | null = null;

/** The table just opened: the answer to "create" already holds all of it, so it is shown without asking the server a second time. */
let opened: RoomView | null = null;

/** How long an answer may take before the line counts as dead; `wait` holds on for 25 s by design, the others may wait for the AI. */
const PATIENCE: Record<string, number> = { wait: 40_000, question: 70_000, orion: 70_000 };
async function call<T>(op: string, body: object, token?: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  signal?.addEventListener("abort", stop);
  const late = setTimeout(stop, PATIENCE[op] ?? 15_000);
  try {
    if (signal?.aborted) stop();
    res = await fetch(`/api/play/${op}`, { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  } catch (e) {
    clearTimeout(late);
    signal?.removeEventListener("abort", stop);
    if (signal?.aborted) throw e;
    throw new ApiError("Internet yo'q", OFFLINE);
  }
  const data = await res
    .json()
    .catch(() => {
      if (signal?.aborted) throw new DOMException("", "AbortError");
      if (res.ok) throw new ApiError("Internet yo'q", OFFLINE); // cut off in the middle
      return { error: "Xatolik, yana urinib ko'ring" };
    })
    .finally(() => {
      clearTimeout(late);
      signal?.removeEventListener("abort", stop);
    });
  if (!res.ok) throw new ApiError(data?.error ?? "Xatolik", res.status);
  if (data?.levels) Object.assign(levels, data.levels);
  if (op === "create") opened = data as RoomView;
  return data as T;
}

// ---- the menu as it looked last time, so it is on screen before the server answers ----
function memoryKey(): string | null {
  const p = new URLSearchParams(initData());
  const start = p.get("start_param") ?? "";
  if (start.startsWith("r_") || start.startsWith("z")) return null; // opens a table or Zakovat, not the menu
  try {
    return `play:${(JSON.parse(p.get("user") ?? "") as { id: number }).id}:${start}`;
  } catch {
    return null;
  }
}
export function lastHome(): Session | null {
  try {
    const key = memoryKey();
    const raw = key && localStorage.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session & { levels?: Record<string, number> };
    for (const [game, level] of Object.entries(s.levels ?? {})) levels[game] ??= level;
    return { ...s, token: "", rooms: [], room: null };
  } catch {
    return null;
  }
}
export function keepHome(s: Session) {
  try {
    const key = memoryKey();
    if (key) localStorage.setItem(key, JSON.stringify({ ...s, token: "", rooms: [], room: null, live: null, levels }));
  } catch {
    /* storage is full or blocked */
  }
}

export function signIn(group?: string): Promise<Session> {
  const mine = call<Session>("session", { initData: initData(), group }).then((s) => (ready = s));
  session = mine;
  mine.catch(() => {
    if (session === mine) session = null;
  });
  return mine;
}
/** Who is playing, also before the server has answered or without any connection: Telegram has already told the phone. */
let told: { id: string; name: string } | null = null;
function person() {
  if (ready) return ready.me;
  try {
    const u = JSON.parse(new URLSearchParams(initData()).get("user") ?? "") as { id: number; first_name: string };
    told ??= { id: String(u.id), name: u.first_name.slice(0, 24) };
  } catch {
    /* opened outside Telegram */
  }
  return told;
}
export const me = () => person()?.id ?? "";
export const myName = () => person()?.name ?? "";
/** The group that is open; without a connection the one from last time. */
export const gid = () => ready?.gid ?? lastHome()?.gid ?? "";
export async function api<T>(op: string, body: object = {}, signal?: AbortSignal): Promise<T> {
  const s = await (session ?? signIn());
  return call<T>(op, body, s.token, signal);
}

/** Wait, but not longer than until the connection is back. */
const pause = (ms: number) =>
  new Promise<void>((r) => {
    const done = () => {
      clearTimeout(id);
      removeEventListener("online", done);
      r();
    };
    const id = setTimeout(done, ms);
    addEventListener("online", done);
  });
/** What to add to this phone's clock: the difference from the server's, or the pauses of a game played on the phone. */
export let clockSkew = 0;
let serverSkew = 0;
let own = false;
export function ownClock(skew: number | null) {
  own = skew !== null;
  clockSkew = skew ?? serverSkew;
}

/** A tap must not be lost on a bad line: it is sent again under the same key, and the server counts it once. */
export async function insist<T>(op: string, body: object): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return await api<T>(op, body);
    } catch (e) {
      if (n === 4 || !(e instanceof ApiError) || e.refused) throw e;
      await pause(300 * 2 ** n);
    }
  }
}

/** Why a table does not answer: the phone's line is cut, or the server was reached and failed. */
export type Cut = false | "line" | "server";

/** Live view of a table: waits for changes, and shows the answer to your own move at once. */
export function useRoom(id: string | null, onGone: (message: string) => void) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [offline, setOffline] = useState<Cut>(false);
  const version = useRef(0);
  const live = useRef(false);
  const gone = useRef(onGone);
  gone.current = onGone;

  const take = useCallback((r: RoomView | null) => {
    if (!r || r.id !== id || r.version <= version.current) return;
    version.current = r.version;
    serverSkew = r.now - Date.now();
    if (!own) clockSkew = serverSkew;
    setRoom(r);
  }, [id]);

  useEffect(() => {
    version.current = 0;
    setRoom(null);
    if (!id) return;
    if (opened?.id === id) take(opened);
    opened = null;
    const ctl = new AbortController();
    (async () => {
      let fails = 0;
      while (!ctl.signal.aborted) {
        try {
          take(version.current ? await api<RoomView | null>("wait", { room: id, v: version.current, live: live.current }, ctl.signal) : await api<RoomView>("join", { room: id }, ctl.signal));
          fails = 0;
          setOffline(false);
        } catch (e) {
          if (ctl.signal.aborted) return;
          if (e instanceof ApiError && [400, 401, 403, 404].includes(e.status)) return gone.current(e.message);
          if (fails >= 2) setOffline(e instanceof ApiError && e.status !== OFFLINE ? "server" : "line");
          await pause(Math.min(4000, 400 * 2 ** fails++));
        }
      }
    })();
    return () => ctl.abort();
  }, [id, take]);

  const channel = room?.channel ?? null;
  useEffect(() => {
    const cfg = ready?.live;
    if (!cfg || !channel) return;
    const stop = listen<RoomView>(cfg, channel, take, (on) => (live.current = on));
    return () => {
      live.current = false;
      stop();
    };
  }, [channel, take]);

  const act = useCallback(async (action: object) => take("type" in action && (action.type === "question" || action.type === "orion") ? await api<RoomView>(action.type, { ...action, room: id }) : await insist<RoomView>("act", { room: id, action, key: Math.random().toString(36).slice(2, 12) })), [id, take]);
  return { room, act, offline, take };
}

/** The live channel settings of this session, if the server has them. */
export const liveSettings = (): LiveConfig | null => ready?.live ?? null;
