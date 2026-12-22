// Service worker: network first (always fresh after a deploy), cache as offline fallback.
// MP3s are streamed and never cached (too large).
const CACHE = "techno-v137";
// The radio voice (owner 11 Dec, ~95 MB, loaded with the button under the radio) lives in its own
// cache: served from there, never deleted on a site update.
const VOICE = "techno-voice-v1";
const SHELL = ["./", "index.html", "app/genre.js", "app/live.js", "app/worklet.js", "app/feedback.js", "app/tagline.js", "app/config.js", "app/db.js", "app/favorites.js", "app/visuals.js", "app/mixvisual.js", "app/labels.js", "app/account.js", "app/admin.js", "app/counters.js", "app/stats.js", "app/download.js", "app/knobs.js", "app/mixfx.js", "app/radio.js", "app/voice-worker.js", "app/techno.wasm",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/icon.svg"];

self.addEventListener("install", (e) => {
  // cache: "reload": past the browser's HTTP cache (GitHub Pages sends max-age=600), otherwise a new
  // version stored the old files for ten minutes (owner 11 Dec: still the old radio after a deploy).
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && !k.startsWith("techno-voice")).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.endsWith(".mp3")) return;
  if (url.pathname.includes("/voice/")) {
    e.respondWith(
      caches.open(VOICE)
        .then((c) => c.match(e.request.url))
        .then((hit) => hit || fetch(e.request)),
    );
    return;
  }
  e.respondWith(
    // "no-cache": always ask the server (a cheap 304 when unchanged), never a stale HTTP-cache copy.
    // (A navigation request cannot be copied with options: rebuilt from its URL.)
    fetch(e.request.mode === "navigate"
      ? new Request(e.request.url, { cache: "no-cache" })
      : new Request(e.request, { cache: "no-cache" }))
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
