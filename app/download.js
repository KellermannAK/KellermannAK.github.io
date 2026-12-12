// Downloads for registered users: single songs (rendered in the browser from the engine) and
// whole mixes (the MP3 files of the site). Every file says where it comes from and under which
// terms it may be used, in its metadata (ID3 for MP3, RIFF INFO for the WAV fallback).
//
// Note: the site is static, so the files of the mixes stay reachable by their address; the login
// keeps the download buttons for registered users, it is no copy protection.
(function () {
  const SITE = "https://kellermannak.github.io/";
  const TERMS = SITE + "#terms";
  const LAME = "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js";
  const SR = 44100;
  const KBPS = 192;
  const COMMENT =
    "Made with Techno.Generator (" + SITE + ") - completely algorithmic, no samples. " +
    "Free to use, also commercially (e.g. in shops, venues, videos, streams, apps). " +
    "Selling or licensing the music itself, distributing it as music (stores, streaming " +
    "services, sample packs) or claiming rights to it is not allowed. Terms: " + TERMS;
  const COPYRIGHT = "Techno.Generator - free use, no resale. " + TERMS;

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fileName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim().slice(0, 120) || "song";

  // ------------------------------------------------------------------ who may download

  async function registered() {
    const DB = window.TechnoDB;
    if (!DB || !DB.enabled) return false;
    const a = await DB.account();
    return !!(a && !a.anonymous);
  }

  /** Resolves true for registered users; otherwise explains and opens the account panel. */
  async function allowed(button) {
    if (await registered()) return true;
    flash(button, "Sign in to download");
    const acc = document.querySelector(".acc-btn");
    const panel = document.querySelector(".acc-panel");
    if (acc) {
      // After the current click has finished (it would close the panel again).
      setTimeout(() => {
        if (panel && panel.hidden) acc.click();
        setTimeout(() => {
          const m = document.getElementById("acc-msg");
          if (m) m.textContent = "Downloads are for registered users: sign in or create an account.";
        }, 60);
      }, 0);
    }
    return false;
  }

  function flash(button, text) {
    if (!button) return;
    const old = button.dataset.label || button.getAttribute("aria-label") || "";
    button.title = text;
    button.classList.add("dl-note");
    setTimeout(() => {
      button.classList.remove("dl-note");
      button.title = old;
    }, 2500);
  }

  function progress(button, text) {
    if (!button) return;
    button.classList.add("busy");
    const t = button.querySelector(".dl-text");
    if (t) t.textContent = text;
    button.title = text;
  }

  function done(button) {
    if (!button) return;
    button.classList.remove("busy");
    const t = button.querySelector(".dl-text");
    if (t) t.textContent = button.dataset.label || "";
    button.title = button.dataset.label || "Download";
  }

  function save(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  const tick = () => new Promise((r) => setTimeout(r, 0));

  // --------------------------------------------------------------------- metadata

  /** ID3v2.3 tag (UTF-16 text frames). */
  function id3(tags) {
    const enc = (s) => {
      const out = [0xff, 0xfe];
      for (const ch of String(s)) {
        let c = ch.codePointAt(0);
        if (c > 0xffff) {
          c -= 0x10000;
          const hi = 0xd800 + (c >> 10);
          const lo = 0xdc00 + (c & 0x3ff);
          out.push(hi & 0xff, hi >> 8, lo & 0xff, lo >> 8);
        } else out.push(c & 0xff, c >> 8);
      }
      return out;
    };
    const latin = (s) => [...String(s)].map((c) => c.charCodeAt(0) & 0xff);
    const frame = (id, body) => {
      const n = body.length;
      return [...latin(id), (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff, 0, 0, ...body];
    };
    const text = (id, s) => frame(id, [1, ...enc(s)]);
    let bytes = [];
    if (tags.title) bytes = bytes.concat(text("TIT2", tags.title));
    if (tags.artist) bytes = bytes.concat(text("TPE1", tags.artist));
    if (tags.album) bytes = bytes.concat(text("TALB", tags.album));
    if (tags.genre) bytes = bytes.concat(text("TCON", tags.genre));
    if (tags.year) bytes = bytes.concat(text("TYER", tags.year));
    if (tags.bpm) bytes = bytes.concat(text("TBPM", tags.bpm));
    if (tags.key) bytes = bytes.concat(text("TKEY", tags.key));
    bytes = bytes.concat(text("TPUB", "Techno.Generator"));
    bytes = bytes.concat(text("TCOP", COPYRIGHT));
    bytes = bytes.concat(text("TENC", "Techno.Generator" + (tags.build ? " " + tags.build : "")));
    // COMM: encoding, language, empty description, text.
    bytes = bytes.concat(frame("COMM", [1, ...latin("eng"), 0xff, 0xfe, 0, 0, ...enc(COMMENT)]));
    bytes = bytes.concat(frame("WOAS", latin(SITE)));
    bytes = bytes.concat(frame("WCOP", latin(TERMS)));
    const n = bytes.length;
    const head = [0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
    return new Uint8Array(head.concat(bytes));
  }

  /** 16-bit stereo WAV with a RIFF INFO list (fallback when the MP3 encoder cannot load). */
  function wav(left, right, tags) {
    const info = [];
    const add = (id, s) => {
      const b = new TextEncoder().encode(String(s) + "\0");
      const pad = b.length % 2;
      info.push({ id, b, pad });
    };
    if (tags.title) add("INAM", tags.title);
    if (tags.artist) add("IART", tags.artist);
    if (tags.album) add("IPRD", tags.album);
    if (tags.genre) add("IGNR", tags.genre);
    if (tags.year) add("ICRD", tags.year);
    add("ICMT", COMMENT);
    add("ICOP", COPYRIGHT);
    add("ISFT", "Techno.Generator" + (tags.build ? " " + tags.build : ""));
    const listSize = 4 + info.reduce((s, x) => s + 8 + x.b.length + x.pad, 0);
    const data = left.length * 4;
    const buf = new ArrayBuffer(44 + 8 + listSize + data);
    const v = new DataView(buf);
    let o = 0;
    const str = (s) => { for (const c of s) v.setUint8(o++, c.charCodeAt(0)); };
    str("RIFF"); v.setUint32(o, buf.byteLength - 8, true); o += 4; str("WAVE");
    str("fmt "); v.setUint32(o, 16, true); o += 4;
    v.setUint16(o, 1, true); v.setUint16(o + 2, 2, true); v.setUint32(o + 4, SR, true);
    v.setUint32(o + 8, SR * 4, true); v.setUint16(o + 12, 4, true); v.setUint16(o + 14, 16, true); o += 16;
    str("LIST"); v.setUint32(o, listSize, true); o += 4; str("INFO");
    for (const x of info) {
      str(x.id); v.setUint32(o, x.b.length, true); o += 4;
      new Uint8Array(buf, o, x.b.length).set(x.b); o += x.b.length + x.pad;
    }
    str("data"); v.setUint32(o, data, true); o += 4;
    for (let i = 0; i < left.length; i++) {
      v.setInt16(o, left[i], true); v.setInt16(o + 2, right[i], true); o += 4;
    }
    return new Blob([buf], { type: "audio/wav" });
  }

  let lame = null;
  function loadLame() {
    if (window.lamejs) return Promise.resolve(window.lamejs);
    if (!lame) {
      lame = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = LAME;
        s.onload = () => (window.lamejs ? resolve(window.lamejs) : reject(new Error("no encoder")));
        s.onerror = () => reject(new Error("encoder not reachable"));
        document.head.appendChild(s);
      }).catch((e) => {
        lame = null;
        throw e;
      });
    }
    return lame;
  }

  // ------------------------------------------------------------------- the engine

  let wasm = null;
  function engine() {
    if (!wasm) {
      wasm = fetch("app/techno.wasm")
        .then((r) => r.arrayBuffer())
        .then((b) => WebAssembly.instantiate(b, {}))
        .then(({ instance }) => instance.exports)
        .catch((e) => {
          wasm = null;
          throw e;
        });
    }
    return wasm;
  }

  const genreOf = (id) => {
    const list = window.TechnoGenre ? window.TechnoGenre.list : [];
    return list.find((g) => g.id === id) || { id: "techno", name: "Techno", index: 0 };
  };

  const KEYS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  /**
   * Render one song (as heard: its key and tempo) and save it as MP3.
   * `s` = { genre, seed, root, bpm, title, artist, key }.
   */
  async function song(s, button) {
    if (!s || button && button.classList.contains("busy")) return;
    if (!(await allowed(button))) return;
    const g = genreOf(s.genre);
    try {
      progress(button, "Preparing …");
      const ex = await engine();
      const seed = Number(s.seed);
      const lo = seed >>> 0;
      const hi = Math.floor(seed / 2 ** 32);
      const root = Number.isInteger(s.root) && s.root >= 0 ? s.root : -1;
      const ptr = ex.techno_song_new(lo, hi, g.index, root, Number(s.bpm) || 0, SR);
      const total = ex.techno_song_frames(ptr);
      const left = new Int16Array(total);
      const right = new Int16Array(total);
      const chunk = SR; // one second per step
      let at = 0;
      const to16 = (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32767)));
      while (at < total) {
        const n = ex.techno_song_render(ptr, chunk);
        if (!n) break;
        const f = new Float32Array(ex.memory.buffer, ex.techno_song_buf(ptr), n * 2);
        for (let i = 0; i < n; i++) {
          left[at + i] = to16(f[2 * i]);
          right[at + i] = to16(f[2 * i + 1]);
        }
        at += n;
        progress(button, `Rendering ${Math.floor((at / total) * 100)} %`);
        await tick();
      }
      ex.techno_song_free(ptr);
      const tags = {
        title: s.title || `Seed ${seed}`,
        artist: s.artist || "Techno.Generator",
        album: `Techno.Generator – ${g.name}`,
        genre: g.name,
        year: String(new Date().getFullYear()),
        bpm: s.bpm ? String(Math.round(s.bpm)) : "",
        key: root >= 0 ? KEYS[root] + (String(s.key || "").includes("major") ? "" : "m") : "",
        build: (window.TECHNO_BUILD || ""),
      };
      const base = fileName(`${tags.artist} - ${tags.title}`);
      let blob;
      try {
        const lamejs = await loadLame();
        const enc = new lamejs.Mp3Encoder(2, SR, KBPS);
        const parts = [id3(tags)];
        const step = 1152 * 20;
        for (let i = 0; i < at; i += step) {
          const b = enc.encodeBuffer(left.subarray(i, Math.min(at, i + step)), right.subarray(i, Math.min(at, i + step)));
          if (b.length) parts.push(new Uint8Array(b));
          if ((i / step) % 20 === 0) {
            progress(button, `Encoding ${Math.floor((i / at) * 100)} %`);
            await tick();
          }
        }
        const end = enc.flush();
        if (end.length) parts.push(new Uint8Array(end));
        blob = new Blob(parts, { type: "audio/mpeg" });
        save(blob, base + ".mp3");
      } catch (e) {
        console.warn("MP3 encoder unavailable, saving WAV:", e);
        blob = wav(left.subarray(0, at), right.subarray(0, at), tags);
        save(blob, base + ".wav");
      }
    } catch (e) {
      console.warn("download failed:", e);
      flash(button, "Download failed – please try again");
    } finally {
      done(button);
    }
  }

  /** Save a mix MP3 of the site (its tags are written when the site is built). */
  async function mix(url, name, button) {
    if (button && button.classList.contains("busy")) return;
    if (!(await allowed(button))) return;
    try {
      progress(button, "Downloading …");
      const r = await fetch(url);
      if (!r.ok) throw new Error(r.status);
      save(await r.blob(), fileName(name) + ".mp3");
    } catch (e) {
      console.warn("download failed:", e);
      flash(button, "Download failed – please try again");
    } finally {
      done(button);
    }
  }

  /** Download icon button (same look as the heart). */
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/></svg>';
  const button = (attrs, label) =>
    `<button class="dl" type="button" ${attrs} data-label="${esc(label)}" aria-label="${esc(label)}" title="${esc(label)}">${ICON}<span class="dl-text"></span></button>`;

  window.TechnoDownload = { song, mix, button, registered, COMMENT, TERMS };
})();
