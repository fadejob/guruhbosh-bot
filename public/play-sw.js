/* global self, caches, fetch, Request, URL */
/**
 * Keeps the games on the phone: the second time the app opens from here at once, on a slow line or without one.
 * The server's answers (/api) never go through this file.
 */
const PAGE = "zarda-page";
const CODE = "zarda-code"; // built files: their names change with every build, so a kept one is always right
const PICS = "zarda-pics";
const TELEGRAM = "https://telegram.org/js/telegram-web-app.js";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const good = (r) => r && (r.ok || r.type === "opaque");
async function keep(name, key, res, most) {
  const box = await caches.open(name);
  await box.put(key, res);
  if (!most) return;
  const keys = await box.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - most))) await box.delete(k); // oldest first
}

/** From the phone when it is there, otherwise from the network and kept. */
async function once(req, name, most) {
  const kept = await caches.match(req, { cacheName: name });
  if (kept) return kept;
  const res = await fetch(req);
  if (good(res) && res.status !== 206) await keep(name, req, res.clone(), most);
  return res;
}
/** From the phone at once; the newer one is fetched behind it for the next time. */
async function thenFresh(e, req, name) {
  const kept = await caches.match(req, { cacheName: name });
  const net = fetch(req).then(async (res) => {
    if (good(res) && res.status !== 206) await keep(name, req, res.clone());
    return res;
  });
  if (!kept) return net;
  e.waitUntil(net.catch(() => undefined));
  return kept;
}

/** The page itself is kept under one name, whatever stands after "?". When the server has a newer one, the app is told. */
async function page(e, url) {
  const key = url.origin + "/play";
  const kept = await caches.match(key, { cacheName: PAGE });
  const net = fetch(e.request).then(async (res) => {
    if (!res.ok || res.redirected) return res;
    const text = await res.clone().text();
    const old = kept && (await kept.clone().text());
    if (old === text) return res;
    // the new code comes to the phone first, so the new page never opens half empty
    const files = [...new Set(text.match(/\/_next\/static\/[^"'\\\s)]+\.(?:js|css|woff2)/g) || [])];
    await Promise.all(files.map((f) => once(new Request(f), CODE, 220).then((r) => { if (!r.ok) throw new Error(f); })));
    await keep(PAGE, key, res.clone());
    if (old) for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage("fresh");
    return res;
  });
  if (!kept) return net;
  e.waitUntil(net.catch(() => undefined));
  return kept;
}

self.addEventListener("fetch", (e) => {
  const { request: req } = e;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (req.url === TELEGRAM) return e.respondWith(thenFresh(e, req, PICS));
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") return url.pathname === "/play" ? e.respondWith(page(e, url)) : undefined;
  if (url.pathname.startsWith("/_next/static/")) return e.respondWith(once(req, CODE, 220));
  if (url.pathname.startsWith("/play/")) return e.respondWith(thenFresh(e, req, PICS)); // within a week the browser's own store answers this
});

/** What the page had already loaded before this file was in charge. */
self.addEventListener("message", (e) => {
  if (!Array.isArray(e.data)) return;
  e.waitUntil(
    (async () => {
      for (const u of e.data) {
        const code = u.includes("/_next/static/");
        const req = u === TELEGRAM ? new Request(u, { mode: "no-cors" }) : new Request(u);
        await once(req, code ? CODE : PICS, code ? 220 : 0).catch(() => undefined);
      }
      const at = self.location.origin + "/play";
      if (!(await caches.match(at, { cacheName: PAGE }))) {
        const res = await fetch(at).catch(() => null);
        if (res && res.ok && !res.redirected) await keep(PAGE, at, res);
      }
    })(),
  );
});
