// Listening feedback: thumbs up / down or an idea (neutral), plus an optional comment.
// Tapping a thumb captures the moment; "Speichern" stores it on this device right away
// (no page change, nothing can be blocked) and sends it to the database; entries that could
// not be sent stay on the device and are retried automatically.
(function () {
  const KEY = "techno-feedback-v2";

  let build = { commit: "", version: { engine: "?", profile: "?" } };
  fetch("songs.json", { cache: "no-store" })
    .then((r) => r.json())
    .then((j) => { build = { commit: j.commit || "", version: j.version || build.version }; })
    .catch(() => {});

  const ICON = { up: "👍", down: "👎", idea: "💡" };
  // Entries from before ratings existed only have `up`.
  const ratingOf = (e) => e.rating || (e.up ? "up" : "down");

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (_) { return []; }
  }
  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (_) { /* storage unavailable */ }
  }

  const genres = () => (window.TechnoGenre ? window.TechnoGenre.list : [{ id: "techno", name: "Techno", profile: "techno" }]);
  function genreOf(ctx) {
    const id = (ctx && ctx.genre) || (window.TechnoGenre ? window.TechnoGenre.current().id : "techno");
    return genres().find((g) => g.id === id) || null;
  }

  function where(ctx) {
    const parts = [];
    if (ctx.mixSeed !== undefined) parts.push(`Mix ${ctx.mixSeed} @ ${ctx.time}`);
    else if (ctx.favorites) parts.push(`Favorites mix @ ${ctx.time}`);
    else parts.push(`Live set ${ctx.setSeed} @ ${ctx.time}`);
    if (ctx.songIndex !== undefined) parts.push(`Song ${ctx.songIndex + 1}${ctx.title ? ` “${ctx.title}”` : ""}${ctx.songSeed !== undefined ? ` (Seed ${ctx.songSeed})` : ""}`);
    if (ctx.blendInto !== undefined) parts.push(`blending into Song ${ctx.blendInto + 1}${ctx.blendTitle ? ` “${ctx.blendTitle}”` : ""}`);
    if (ctx.section) parts.push(`${ctx.section}${ctx.sectionBar ? ` ${ctx.sectionBar}` : ""}`);
    if (ctx.songBar) parts.push(`Song bar ${ctx.songBar}`);
    if (ctx.key) parts.push(`${ctx.key}${ctx.camelot ? ` (${ctx.camelot})` : ""}`);
    // The genre is always part of the position (the analysis rebuilds songs with it).
    const g = genreOf(ctx);
    if (g) parts.push(`Genre ${g.name}`);
    return parts.join(" · ");
  }

  const dbEnabled = () => !!(window.TechnoDB && window.TechnoDB.enabled);

  /** Retry entries that could not be stored in the database earlier. */
  async function syncPending() {
    if (!dbEnabled()) return;
    const pending = load();
    if (!pending.length) return;
    let stored = 0;
    for (const e of pending) {
      if (await window.TechnoDB.saveFeedback(e)) {
        save(load().filter((x) => x.at !== e.at));
        stored++;
      }
    }
    if (stored) {
      renderInbox();
      toast(`${stored} saved feedback${stored === 1 ? "" : "s"} sent ✓`);
    }
  }
  // The database module loads asynchronously; sync shortly after start, when the connection
  // comes back, and every minute while something is pending.
  setTimeout(syncPending, 2500);
  window.addEventListener("online", () => syncPending());
  setInterval(() => { if (load().length) syncPending(); }, 60000);

  /** Short message at the bottom; optional action button (e.g. "Undo"). */
  function toast(msg, actionLabel, action) {
    let t = document.getElementById("fb-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "fb-toast";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    if (actionLabel) {
      const b = document.createElement("button");
      b.className = "linkbtn fb-toast-action";
      b.textContent = actionLabel;
      b.addEventListener("click", () => {
        t.classList.remove("show");
        action();
      });
      t.appendChild(b);
    }
    t.classList.add("show");
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove("show"), actionLabel ? 6000 : 2200);
  }

  // ------------------------------------------------------------------ capture dialog

  function dialog() {
    let d = document.getElementById("fb-dialog");
    if (d) return d;
    d = document.createElement("dialog");
    d.id = "fb-dialog";
    d.innerHTML = `
      <div class="fb">
        <div class="fb-thumbs">
          <button type="button" class="fb-thumb" data-r="up" aria-label="Thumbs up">👍</button>
          <button type="button" class="fb-thumb" data-r="down" aria-label="Thumbs down">👎</button>
          <button type="button" class="fb-thumb" data-r="idea" aria-label="Idea">💡</button>
        </div>
        <p class="fb-where"></p>
        <textarea rows="4" placeholder="Optional: what exactly? e.g. “clicking noise”, “great drop” – or your idea for 💡"></textarea>
        <div class="fb-actions">
          <button type="button" class="btn fb-cancel">Cancel</button>
          <button type="button" class="play fb-save">Save</button>
        </div>
      </div>`;
    document.body.appendChild(d);
    d.querySelectorAll(".fb-thumb").forEach((b) => b.addEventListener("click", () => setRating(d, b.dataset.r)));
    d.querySelector(".fb-cancel").addEventListener("click", () => d.close());
    d.querySelector(".fb-save").addEventListener("click", () => {
      const list = load();
      list.push({
        at: new Date().toISOString(),
        rating: d.dataset.rating,
        up: d.dataset.rating === "up",
        comment: d.querySelector("textarea").value.trim(),
        where: where(d.ctx),
        ctx: d.ctx,
        engine: build.version.engine,
        genre: d.ctx.genre,
        profile: (genreOf(d.ctx) || {}).profile || build.version.profile,
        // Mixes from the archive carry the build they were rendered with.
        build: d.ctx.build || (build.commit || "").slice(0, 7),
      });
      save(list);
      d.close();
      renderInbox();
      const entry = list[list.length - 1];
      if (dbEnabled()) {
        // Stored in the database: drop the local copy. On failure it stays and is retried.
        window.TechnoDB.saveFeedback(entry).then((ok) => {
          if (ok) {
            save(load().filter((x) => x.at !== entry.at));
            renderInbox();
            toast("Saved ✓");
          } else {
            toast("Saved locally – will be sent later");
          }
        });
      } else {
        toast("Saved locally – will be sent later");
      }
    });
    return d;
  }

  function setRating(d, r) {
    d.dataset.rating = r;
    d.querySelectorAll(".fb-thumb").forEach((b) => b.classList.toggle("on", b.dataset.r === r));
  }

  function open(ctx, rating) {
    const d = dialog();
    // Every feedback carries its genre.
    d.ctx = { ...ctx, genre: (genreOf(ctx) || { id: "techno" }).id };
    setRating(d, rating);
    d.querySelector("textarea").value = "";
    d.querySelector(".fb-where").textContent = where(d.ctx);
    d.showModal();
  }

  // ------------------------------------------------------------------ pending entries

  // Feedback that could not be stored yet (offline, database briefly unreachable) stays on the
  // device and is retried automatically. Nothing of it is shown on the page (owner: no
  // emergency view, no export / GitHub issue / share buttons for visitors).
  function renderInbox() {
    const box = document.getElementById("fb-inbox");
    const title = document.getElementById("fb-title");
    if (box) {
      box.hidden = true;
      box.innerHTML = "";
    }
    if (title) title.hidden = true;
  }

  // Migrate entries from the first version (stored but never sent).
  try {
    const old = JSON.parse(localStorage.getItem("techno-feedback-history") || "[]");
    if (old.length && !load().length) {
      save(old.reverse().map((e) => ({ at: e.at, up: e.up, comment: e.comment, where: where(e.ctx || {}), ctx: e.ctx, engine: "0.2.0", profile: "hard_techno_simple", build: "" })));
    }
    // Migrate only once: otherwise clearing the list would bring the old entries back.
    localStorage.removeItem("techno-feedback-history");
  } catch (_) {}

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderInbox);
  else renderInbox();

  window.TechnoFeedback = { open, renderInbox };
})();
