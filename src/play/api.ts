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
}
export const OFFLINE = 0;

/** How hard the bot plays this person in the games alone; the server works it out from their results and sends it along. */
const levels: Record<string, number> = {};
export const soloLevel = (game: string) => levels[game] ?? 1;

let session: Promise<Session> | null = null;
let ready: Session | null = null;

async function call<T>(op: string, body: object, token?: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/play/${op}`, { method: "POST", signal, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError("Internet yo'q", OFFLINE);
  }
  const data = await res.json().catch(() => ({ error: "Xatolik, yana urinib ko'ring" }));
  if (!res.ok) throw new ApiError(data?.error ?? "Xatolik", res.status);
  if (data?.levels) Object.assign(levels, data.levels);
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
    return raw ? { ...(JSON.parse(raw) as Session), token: "", rooms: [], room: null } : null;
  } catch {
    return null;
  }
}
export function keepHome(s: Session) {
  try {
    const key = memoryKey();
    if (key) localStorage.setItem(key, JSON.stringify({ ...s, token: "", rooms: [], room: null, live: null }));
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
export const me = () => ready?.me.id ?? "";
export const myName = () => ready?.me.name ?? "";
export async function api<T>(op: string, body: object = {}, signal?: AbortSignal): Promise<T> {
  const s = await (session ?? signIn());
  return call<T>(op, body, s.token, signal);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Difference between the server's clock and this phone's. */
export let clockSkew = 0;

/** Live view of a table: waits for changes, and shows the answer to your own move at once. */
export function useRoom(id: string, onGone: (message: string) => void) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [offline, setOffline] = useState(false);
  const version = useRef(0);
  const live = useRef(false);
  const gone = useRef(onGone);
  gone.current = onGone;

  const take = useCallback((r: RoomView | null) => {
    if (!r || r.id !== id || r.version <= version.current) return;
    version.current = r.version;
    clockSkew = r.now - Date.now();
    setRoom(r);
  }, [id]);

  useEffect(() => {
    const ctl = new AbortController();
    version.current = 0;
    setRoom(null);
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
          if (fails === 2) setOffline(true);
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

  const act = useCallback(async (action: object) => take("type" in action && (action.type === "question" || action.type === "orion") ? await api<RoomView>(action.type, { ...action, room: id }) : await api<RoomView>("act", { room: id, action })), [id, take]);
  return { room, act, offline };
}
