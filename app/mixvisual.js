// Mixes for the visuals mode: turns the playing position of a mix (an MP3 with a tracklist)
// into what the turntables and the mixer show. Song i sits on deck i % 2, as in the engine;
// during a blend the faders follow the same curves as the live set's DJ strips. The blend
// timing comes from the tracklist (blend_bars / in_bar / swap_after); mixes rendered before
// those fields existed use estimates per transition type.
(function () {
  const SECTIONS = { intro: "Intro", groove: "Groove", build: "Build-up", breakdown: "Breakdown", drop: "Drop", outro: "Outro" };
  const ENERGY = { intro: 0.35, groove: 0.65, build: 0.85, breakdown: 0.35, drop: 1, outro: 0.3 };
  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  // [blend bars, in-bar, swap after] for mixes without timing data.
  const ESTIMATE = { "cut": [1, 32, 0], "fast blend": [12, 20, 6], "slow blend": [48, 0, 24], "filter blend": [24, 8, 12] };
  const EMPTY = { seed: null, title: "", artist: "", gain: 0, lows: 0, hp: 0 };

  let list = [];
  let sel = 0;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

  function blendOf(s) {
    let bars = s.blend_bars;
    let inBar = s.in_bar;
    let swap = s.swap_after;
    if (bars === null || bars === undefined) {
      [bars, inBar, swap] = ESTIMATE[s.transition] || [16, 16, 8];
    }
    return { bars, inBar, swap, bar: 240 / s.bpm };
  }

  /** Sections of a song from its structure text ("bar  33  1:02  groove  32 bars  ..."). */
  function sectionsOf(s) {
    if (!s._secs) {
      s._secs = [];
      for (const m of String(s.structure || "").matchAll(/bar\s+(\d+)\s+\d+:\d+\s+(\w+)\s+(\d+) bars/g)) {
        s._secs.push({ from: Number(m[1]) - 1, kind: m[2], bars: Number(m[3]) });
      }
    }
    return s._secs;
  }

  /** The song whose turn has started (it becomes audible at `start`, the blend begins). */
  function songIndexAt(songs, t) {
    let cur = 0;
    songs.forEach((s, i) => { if (t >= s.start) cur = i; });
    return cur;
  }

  /** When a song is on its own: the end of the blend into it. */
  function settledAt(songs, i) {
    if (i <= 0) return songs[0].start;
    const b = blendOf(songs[i]);
    return songs[i].start + b.bars * b.bar;
  }

  /** The song to show (and to attribute feedback and listening time to): the previous song stays
   *  until it is completely faded out, so what is heard during a blend belongs to the song on display. */
  function shownIndex(songs, t) {
    let cur = 0;
    songs.forEach((s, i) => { if (t >= settledAt(songs, i)) cur = i; });
    return cur;
  }

  /** The song that is blending in while another one is still shown (else -1). */
  function blendingInto(songs, t) {
    const i = shownIndex(songs, t);
    return i + 1 < songs.length && t >= songs[i + 1].start ? i + 1 : -1;
  }
  window.TechnoSongAt = (songs, t) => shownIndex(songs, t);
  window.TechnoBlendInto = (songs, t) => blendingInto(songs, t);

  function compute(m) {
    const songs = m.songs;
    const t = m.audio.currentTime || 0;
    const cur = songIndexAt(songs, t);
    const deck = (i, gain, lows, hp) => ({
      seed: songs[i].seed, title: songs[i].title || "", artist: songs[i].artist || "", gain, lows, hp,
    });
    const decks = [EMPTY, EMPTY];
    let main = cur;
    const s = songs[cur];
    const b = cur > 0 ? blendOf(s) : null;
    if (b && t < s.start + b.bars * b.bar) {
      // Blend from the previous song into this one.
      const x = (t - s.start) / b.bar;
      const half = Math.max(b.bars / 2, 1);
      const fadeIn = clamp(x / half);
      const fadeOut = clamp(1 - (x - half) / half);
      const swapped = x >= b.swap;
      let gIn = 1;
      let gOut = 0;
      let hpOut = 0;
      if (s.transition === "fast blend" || s.transition === "slow blend") {
        gIn = Math.sin(fadeIn * Math.PI / 2);
        gOut = Math.sin(fadeOut * Math.PI / 2);
      } else if (s.transition === "filter blend") {
        gIn = Math.min(fadeIn * 3, 1);
        gOut = Math.min(fadeOut * 2, 1);
        hpOut = clamp(x / b.bars) * 0.95;
      }
      decks[cur % 2] = deck(cur, gIn, swapped ? 1 : 0, 0);
      decks[(cur - 1) % 2] = deck(cur - 1, gOut, swapped ? 0 : 1, hpOut);
      main = swapped ? cur : cur - 1;
    } else {
      decks[cur % 2] = deck(cur, 1, 1, 0);
    }
    // Position inside the main song, for its section and energy.
    // The shown song stays until the blend into the next one is over.
    main = shownIndex(songs, t);
    const ms = songs[main];
    const mb = main > 0 ? blendOf(ms) : { inBar: 0 };
    const bars = mb.inBar + (t - ms.start) / (240 / ms.bpm);
    const sec = sectionsOf(ms).find((x) => bars >= x.from && bars < x.from + x.bars);
    const next = songs[cur + 1];
    return {
      playing: !m.audio.paused && !m.audio.ended,
      bpm: ms.bpm,
      camelot: ms.camelot,
      section: sec ? SECTIONS[sec.kind] || "" : "",
      energy: sec ? ENERGY[sec.kind] || 0.5 : 0,
      next: songs[main + 1]
        ? (t >= songs[main + 1].start
          ? `Blending into: ${songs[main + 1].title || "song " + (main + 2)}`
          : `Next: ${songs[main + 1].title || "song " + (main + 2)} in ${mmss(Math.max(0, songs[main + 1].start - t))}`)
        : "Last song of the mix",
      slot: main % 2,
      decks,
      song: main,
      t,
      duration: m.set.duration || m.audio.duration || 0,
    };
  }

  const playingIndex = () => list.findIndex((m) => !m.audio.paused && !m.audio.ended);

  function seekTo(m, t) {
    const go = () => { m.audio.currentTime = clamp(t, 0, (m.audio.duration || m.set.duration || t)); };
    if (m.audio.readyState >= 1) go();
    else m.audio.addEventListener("loadedmetadata", go, { once: true });
  }

  const api = {
    /** The mixes of the current genre (newest first), each { audio, songs, set, seed, genre, build }. */
    set(l) {
      list = l;
      sel = 0;
      window.dispatchEvent(new CustomEvent("mixlist"));
    },
    count: () => list.length,
    index: () => sel,
    current: () => list[sel] || null,
    playingIndex,
    isPlaying: () => playingIndex() >= 0,
    /** Choose another mix; keeps playing if one was playing. */
    select(i) {
      if (!list.length) return;
      // The knobs act on the selected mix: the previous one goes back to rest.
      if (list[sel] && window.TechnoMixKnobsReset) window.TechnoMixKnobsReset(list[sel].audio);
      const was = playingIndex() >= 0;
      i = ((i % list.length) + list.length) % list.length;
      if (i === sel) return;
      list.forEach((m) => m.audio.pause());
      sel = i;
      if (was) list[sel].audio.play().catch(() => {});
    },
    toggle() {
      const m = list[playingIndex() >= 0 ? playingIndex() : sel];
      if (!m) return;
      if (m.audio.paused) m.audio.play().catch(() => {});
      else m.audio.pause();
    },
    /** Jump to the next (+1) or previous (-1) song of the playing / selected mix. */
    skip(delta) {
      const m = list[playingIndex() >= 0 ? playingIndex() : sel];
      if (!m) return;
      const t = m.audio.currentTime || 0;
      const cur = shownIndex(m.songs, t);
      // "Previous" first returns to the start of the current song.
      const target = delta < 0 && t - m.songs[cur].start > 5 ? cur : cur + delta;
      const i = clamp(target, 0, m.songs.length - 1);
      seekTo(m, m.songs[i].start + (i > 0 ? 1 : 0));
    },
    /** Admin mode: jump to the middle of the next (+1) or previous (-1) section of the mix and
     *  play on from there. Sections count where their song is the one on display. */
    skipSection(delta) {
      const m = list[playingIndex() >= 0 ? playingIndex() : sel];
      if (!m || !m.songs.length) return;
      const mids = [];
      m.songs.forEach((s, i) => {
        const b = blendOf(s);
        const inBar = i > 0 ? b.inBar : 0;
        const from = settledAt(m.songs, i);
        const to = i + 1 < m.songs.length ? settledAt(m.songs, i + 1) : Infinity;
        for (const x of sectionsOf(s)) {
          const t0 = Math.max(s.start + (x.from - inBar) * b.bar, from);
          const t1 = Math.min(s.start + (x.from + x.bars - inBar) * b.bar, to);
          if (t1 > t0) mids.push((t0 + t1) / 2);
        }
      });
      mids.sort((a, b) => a - b);
      const t = m.audio.currentTime || 0;
      const target = delta > 0 ? mids.find((x) => x > t + 1) : [...mids].reverse().find((x) => x < t - 2);
      if (target !== undefined) seekTo(m, target);
      if (m.audio.paused) m.audio.play().catch(() => {});
    },
    seek(fraction) {
      const m = list[playingIndex() >= 0 ? playingIndex() : sel];
      if (m) seekTo(m, fraction * (m.set.duration || m.audio.duration || 0));
    },
    setVolume(v) { list.forEach((m) => { m.audio.volume = clamp(v); }); },
    /** Data for the turntables and the mixer (same shape as the live set's). */
    visual() {
      const m = list[playingIndex() >= 0 ? playingIndex() : sel];
      if (!m) return null;
      const v = compute(m);
      v.title = `Mix #${m.seed}`;
      v.mixIndex = list.indexOf(m);
      v.mixCount = list.length;
      return v;
    },
    /** Favourite heart for the song that is playing (or about to). */
    info() {
      const m = list[playingIndex() >= 0 ? playingIndex() : sel];
      if (!m) return null;
      const s = m.songs[shownIndex(m.songs, m.audio.currentTime || 0)];
      const root = NOTE_NAMES.indexOf(String(s.key).split(" ")[0]);
      if (root < 0) return null;
      // key code: + 12 major ring, + 24 minor ring (see live.js favInfo)
      const code = root + (/ major$/.test(String(s.key)) ? 12 : 24);
      return { genre: m.genre, seed: s.seed, root: code, bpm: s.bpm, title: s.title || "", artist: s.artist || "", key: s.key, build: m.build };
    },
    /** Like / dislike / idea for the playing moment: same dialog as the buttons of a mix card. */
    feedback(rating) {
      const m = list[playingIndex() >= 0 ? playingIndex() : sel];
      if (!m || !window.TechnoFeedback) return;
      const t = m.audio.currentTime || 0;
      const cur = shownIndex(m.songs, t);
      const s = m.songs[cur];
      const into = blendingInto(m.songs, t);
      window.TechnoFeedback.open({
        source: "Mix", genre: m.genre, mixSeed: m.seed, mixSongs: m.songs.length, songIndex: cur,
        blendInto: into >= 0 ? into : undefined, blendTitle: into >= 0 ? m.songs[into].title || undefined : undefined,
        songSeed: s.seed, build: m.build, key: s.key, camelot: s.camelot, bpm: m.set.bpm, time: mmss(t),
        title: s.artist ? `${s.artist} – ${s.title}` : undefined,
      }, rating);
    },
    isFavorite() {
      const i = api.info();
      return !!(i && window.TechnoFavs && window.TechnoFavs.has(i.genre, i.seed));
    },
    toggleFavorite() {
      const i = api.info();
      if (i && window.TechnoFavs) window.TechnoFavs.toggle(i);
    },
  };
  window.TechnoMixVisual = api;
})();
