import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomView } from "@/modules/arcade/rooms";
import type { BoardRow } from "@/modules/arcade/scores";
import { initData } from "./tg";

export type { RoomView, BoardRow };
export interface HomeData {
  rooms: { id: string; type: string; status: string; host: string; players: string[]; max: number }[];
  stats: { points: number; rank: number; best: Record<string, number> };
}
export interface Session extends HomeData {
  token: string;
  me: { id: string; name: string };
  gid: string;
  groups: { id: string; title: string }[];
  room: string | null;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

let session: Promise<Session> | null = null;
let ready: Session | null = null;

async function call<T>(op: string, body: object, token?: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/play/${op}`, { method: "POST", signal, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError("Internet yo'q", 0);
  }
  const data = await res.json().catch(() => ({ error: "Xatolik, yana urinib ko'ring" }));
  if (!res.ok) throw new ApiError(data?.error ?? "Xatolik", res.status);
  return data as T;
}

export function signIn(group?: string): Promise<Session> {
  session = call<Session>("session", { initData: initData(), group }).then((s) => (ready = s));
  session.catch(() => (session = null));
  return session;
}
export const me = () => ready?.me.id ?? "";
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
  const version = useRef(0);
  const gone = useRef(onGone);
  gone.current = onGone;

  const take = useCallback((r: RoomView | null) => {
    if (!r || r.version <= version.current) return;
    version.current = r.version;
    clockSkew = r.now - Date.now();
    setRoom(r);
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    version.current = 0;
    setRoom(null);
    (async () => {
      let fails = 0;
      while (!ctl.signal.aborted) {
        try {
          take(version.current ? await api<RoomView | null>("wait", { room: id, v: version.current }, ctl.signal) : await api<RoomView>("join", { room: id }, ctl.signal));
          fails = 0;
        } catch (e) {
          if (ctl.signal.aborted) return;
          if (e instanceof ApiError && [400, 401, 403, 404].includes(e.status)) return gone.current(e.message);
          await pause(Math.min(4000, 400 * 2 ** fails++));
        }
      }
    })();
    return () => ctl.abort();
  }, [id, take]);

  const act = useCallback(async (action: object) => take(await api<RoomView>("act", { room: id, action })), [id, take]);
  return { room, act };
}
