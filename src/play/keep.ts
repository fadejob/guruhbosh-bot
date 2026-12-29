/** Puts the app on the phone while the person looks at the menu, so that games open without waiting for the line. */
const pics = (dir: string, names: string) => names.split(" ").map((n) => `/play/${dir}${n}`);
/** Pictures of the games that run on the phone. The first list is small and always fetched, the big boards only on a decent line. */
const FIRST = [
  ...pics("xo/", "x.webp o.webp board.webp"),
  ...pics("", "board.webp disc-b.webp disc-w.webp disc-bk.webp disc-wk.webp wreath-gold.webp wreath-silver.webp racket-black.svg racket-red.svg pawn.svg trophy.svg tombstone.svg spy.svg backup.svg sherlock-holmes.svg"),
  ...pics("trail/", "d1.webp d2.webp d3.webp d4.webp d5.webp d6.webp p0.webp p1.webp p2.webp p3.webp p4.webp p5.webp chest.webp ipak-s.webp dengiz-s.webp shahar-s.webp tog-s.webp oy-s.webp"),
];
const LATER = pics("trail/", "ipak.webp dengiz.webp shahar.webp tog.webp oy.webp");

const line = () => (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
/** One after another and with low priority: what the person is doing always goes first. */
async function fetchAll(list: string[]) {
  for (const url of list) await fetch(url, { priority: "low" } as RequestInit).then((r) => r.blob(), () => undefined);
}

let stale = false;
let asked = false;
let told: () => void = () => undefined;
/** A newer version is on the phone: the menu may be opened again to use it. */
export const isStale = () => stale;

// listened to from the first moment: the news can come while the games are still loading, and a missed one is lost
if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data !== "fresh") return;
    stale = true;
    told();
  });
}

export async function keepApp(onFresh: () => void) {
  told = onFresh;
  if (stale) onFresh();
  if (asked) return;
  asked = true;
  if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
    try {
      await navigator.serviceWorker.register("/play-sw.js", { scope: "/play" });
      const sw = (await navigator.serviceWorker.ready).active;
      const mine = performance.getEntriesByType("resource").map((r) => r.name).filter((n) => n.startsWith(`${location.origin}/_next/static/`) || n.startsWith(`${location.origin}/play/`) || n === "https://telegram.org/js/telegram-web-app.js");
      sw?.postMessage([...new Set(mine)]);
    } catch {
      /* this browser keeps nothing: the app works as before */
    }
  }
  const c = line();
  await fetchAll(FIRST);
  if (!c?.saveData && !/2g|^3g/.test(c?.effectiveType ?? "")) await fetchAll(LATER);
}
