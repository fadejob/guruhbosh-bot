/** Results of games played on the phone. They wait here until the server has them, also when the app is closed in between. */
import { ApiError, api, gid, me, signIn } from "./api";
import { toast } from "./ui";

interface Letter {
  op: "solo" | "played";
  run: string;
  uid: string;
  gid: string;
  at: number;
  body: Record<string, unknown>;
}
const KEY = "play:outbox";
const KEEP_MS = 7 * 86_400_000;
let letters: Letter[] | null = null;
const waiting = new Map<string, { ok: (r: never) => void; no: (e: Error) => void }>();

function all(): Letter[] {
  if (letters) return letters;
  try {
    letters = (JSON.parse(localStorage.getItem(KEY) ?? "[]") as Letter[]).filter((l) => l.at > Date.now() - KEEP_MS);
  } catch {
    letters = [];
  }
  return letters;
}
function put(next: Letter[]) {
  letters = next.slice(-40);
  try {
    localStorage.setItem(KEY, JSON.stringify(letters));
  } catch {
    /* storage is full or blocked: they are still sent while the app is open */
  }
}

let going: Promise<void> | null = null;
let timer = 0;
let fails = 0;
/** Send what waits, oldest first. A letter leaves only when the server has answered it; sent twice, it counts once. */
export function flush(): Promise<void> {
  clearTimeout(timer);
  going ??= (async () => {
    for (;;) {
      const l = all().find((x) => x.uid === me() && x.gid === gid());
      if (!l) return;
      try {
        const r = await api(l.op, l.body);
        fails = 0;
        waiting.get(l.run)?.ok(r as never);
      } catch (e) {
        const stale = e instanceof ApiError && e.status === 401; // the pass is a day old
        if (stale) await signIn().catch(() => undefined);
        if (stale || !(e instanceof ApiError) || !e.refused) {
          if (!fails && waiting.has(l.run)) toast("Natija saqlandi, ball internet tiklanganda qo'shiladi");
          timer = window.setTimeout(() => void flush(), Math.min(60_000, 3000 * 2 ** fails++));
          return;
        }
        waiting.get(l.run)?.no(e);
      }
      waiting.delete(l.run);
      put(all().filter((x) => x.run !== l.run));
    }
  })().finally(() => (going = null));
  return going;
}
/** Hand a result over; the answer comes as soon as there is a connection. */
export function deliver<T>(op: Letter["op"], run: string, body: Record<string, unknown>): Promise<T> {
  put([...all(), { op, run, uid: me(), gid: gid(), at: Date.now(), body: { ...body, run } }]);
  const answer = new Promise<T>((ok, no) => waiting.set(run, { ok, no }));
  void (going ?? Promise.resolve()).then(flush);
  return answer;
}
if (typeof window !== "undefined") addEventListener("online", () => void flush());
