// Only immutable Vite files and the stand-alone emergency roller. Never cache the app shell, config, invitations or API.
const name = "mn-static-v2-2";
self.addEventListener(
  "install",
  (event) =>
    event.waitUntil(
      caches.open(name).then((cache) =>
        cache.addAll(["/offline.html", "/emergency.js", "/mn192.png"])
      ),
    ),
);
self.addEventListener(
  "activate",
  (event) =>
    event.waitUntil(
      caches.keys().then((names) =>
        Promise.all(
          names.filter((n) => n.startsWith("mn-static-") && n !== name).map(
            (n) => caches.delete(n),
          ),
        )
      ),
    ),
);
self.addEventListener("fetch", (event) => {
  const r = event.request, u = new URL(r.url);
  if (
    r.method !== "GET" || u.origin !== location.origin ||
    r.headers.has("Authorization") || u.search
  ) return;
  if (r.mode === "navigate" && u.pathname === "/") {
    event.respondWith(fetch(r).then(async (res) => {
      if (res.status < 500) return res;
      return await caches.match("/offline.html") || res;
    }).catch(() => caches.match("/offline.html")));
    return;
  }
  if (
    !/^\/assets\/[A-Za-z0-9_-]+-[\w-]{8,}\.(js|css|woff2)$/.test(u.pathname) &&
    u.pathname !== "/emergency.js"
  ) return;
  event.respondWith(
    caches.open(name).then(async (cache) => {
      const saved = await cache.match(r);
      if (saved) return saved;
      const res = await fetch(r);
      if (
        res.ok && res.type === "basic" && !res.redirected &&
        !/private|no-store/.test(res.headers.get("cache-control") || "") &&
        /javascript|css|font/.test(res.headers.get("content-type") || "")
      ) await cache.put(r, res.clone());
      return res;
    }),
  );
});
