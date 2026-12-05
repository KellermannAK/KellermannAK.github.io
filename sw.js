// Service worker: network first (always fresh after a deploy), cache as offline fallback.
// MP3s are streamed and never cached (too large).
const CACHE = "techno-v73";
const SHELL = ["./", "index.html", "app/genre.js", "app/live.js", "app/worklet.js", "app/feedback.js", "app/tagline.js", "app/config.js", "app/db.js", "app/favorites.js", "app/visuals.js", "app/mixvisual.js", "app/labels.js", "app/account.js", "app/counters.js", "app/stats.js", "app/download.js", "app/knobs.js", "app/mixfx.js", "app/techno.wasm",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/icon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.endsWith(".mp3")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
