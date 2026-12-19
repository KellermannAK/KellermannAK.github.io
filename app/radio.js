// Radio announcements (owner plan "Radio-Ansage: Nachrichten und Wetter", 11 Dec): every 30
// minutes a short spoken bulletin with new headlines and the local weather. No LLM: fixed
// templates + data. Everything runs in the listener's browser; the only server part is the
// RSS proxy (Cloudflare Worker, techno/radio/worker.js). Off by default.
//
// - English for everyone (owner 12 Dec; the German texts stay in the file, see LANG), BBC World.
// - Weather: Open-Meteo straight from the browser (15-minute values, the next 2 hours).
// - Never twice: every headline read is remembered for 7 days (fuzzy match on its words).
// - Live set: it waits for a breakdown, a transition or a section start (never a drop or a
//   build-up) and ducks the music; pre-mixed: at the due time, music turned down.
// - Voice: the browser's speech synthesis (system voice).

const PROXY = "https://radio-news.alexander-keller-hbg.workers.dev/?url=";
const KEY = "radio.v1";
const SEEN_KEY = "radio.seen.v1";
const WEEK = 7 * 24 * 3600 * 1000;

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ settings

function load(k, d) {
  try {
    const v = JSON.parse(localStorage.getItem(k));
    return v == null ? d : v;
  } catch (_) {
    return d;
  }
}
function save(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {}
}
const prefs = () => Object.assign({ on: false, every: 30, place: null }, load(KEY, {}));
const setPrefs = (p) => save(KEY, Object.assign(prefs(), p));

const germany = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone === "Europe/Berlin"; } catch (_) { return false; }
};
// Owner 12 Dec: the bulletins are English for everyone. To go back to German for German devices: `germany() ? "de" : "en"`.
const LANG = () => "en";

// ------------------------------------------------------------------ texts

const T = {
  de: {
    open: [
      "Es ist {zeit}. Die Nachrichten.",
      "{zeit}, hier sind die Nachrichten.",
      "Es ist {zeit}. Ein kurzer Blick auf die Nachrichten.",
      "{zeit}. Die Meldungen.",
      "Es ist {zeit}, Zeit für die Nachrichten.",
    ],
    openWeather: ["Es ist {zeit}.", "{zeit}, kurz das Wetter.", "Es ist {zeit}. Ein Blick aufs Wetter."],
    timeOnly: "Es ist {zeit}.",
    greet: { morning: "Guten Morgen. ", evening: "Guten Abend. ", night: "Zur späten Stunde. ", day: "" },
    first: ["{titel}.", "Laut {quelle}: {titel}.", "{quelle} meldet: {titel}."],
    next: ["Außerdem: {titel}.", "Und: {titel}.", "Weiter: {titel}.", "{titel}.", "Daneben: {titel}."],
    // the weather as a radio host says it, not a table (owner 11 Dec)
    nowHere: ["Bei Dir sind es gerade {temp} Grad, {zustand}.", "Draußen gerade {temp} Grad und {zustand}.", "Im Moment {zustand} bei {temp} Grad.", "Gerade {temp} Grad, {zustand}."],
    nowPlace: ["In {ort} sind es gerade {temp} Grad, {zustand}.", "{ort}: gerade {temp} Grad und {zustand}.", "In {ort} im Moment {zustand} bei {temp} Grad."],
    upTo: ["Heute wird's bis zu {max} Grad warm.", "Am Nachmittag bis zu {max} Grad.", "Höchstens {max} Grad heute.", "Heute klettert das Thermometer auf {max} Grad."],
    upToCold: ["Es bleibt frostig, höchstens {max} Grad.", "Heute kommt das Thermometer nicht über {max} Grad.", "Dick anziehen: höchstens {max} Grad."],
    upToHot: ["Heiß heute, bis zu {max} Grad.", "Heute wird's richtig warm, bis zu {max} Grad.", "Bis zu {max} Grad, viel trinken."],
    downTo: ["Heute Nacht geht es runter auf {min} Grad.", "In der Nacht kühlt es auf {min} Grad ab.", "Später sinken die Temperaturen auf {min} Grad."],
    downToFrost: ["Heute Nacht Frost, bis {min} Grad.", "In der Nacht friert es, bis {min} Grad, Vorsicht Glätte.", "Nachts bis {min} Grad, es wird glatt."],
    // outlook for the next 12 hours (owner 11 Dec: "the whole day sunny", "rain starts in 2 hours")
    art: { rain: ["Regen", "Der Regen"], snow: ["Schnee", "Der Schnee"], storm: ["ein Gewitter", "Das Gewitter"] },
    startsIn: "{Art} kommt in etwa {dauer}.",
    startsAt: "Ab etwa {uhr} kommt {art}.",
    stopsIn: "{Art} hört in etwa {dauer} auf.",
    stopsAt: "{Art} hört gegen {uhr} auf.",
    keeps: "{Art} hält die nächsten Stunden an.",
    dry: { sun: ["Heute den ganzen Tag Sonne.", "Bis zum Abend Sonne.", "Die Nacht bleibt klar und trocken."],
      mixed: ["Heute bleibt es trocken, mal Sonne, mal Wolken.", "Bis zum Abend trocken, mal Sonne, mal Wolken.", "Die Nacht bleibt trocken."],
      grey: ["Heute bleibt es grau, aber trocken.", "Bis zum Abend grau, aber trocken.", "Die Nacht bleibt trocken."] },
    hours: (n) => (n < 1 ? "einer halben Stunde" : n === 1 ? "einer Stunde" : `${n} Stunden`),
    warn: { 95: "Achtung, Gewitter möglich.", 96: "Achtung, Gewitter mit Hagel möglich.", 99: "Achtung, Gewitter mit Hagel möglich.", 75: "Achtung, starker Schneefall.", 65: "Achtung, Starkregen.", 67: "Achtung, gefrierender Regen, Glättegefahr.", 57: "Achtung, gefrierender Sprühregen, Glättegefahr." },
    close: ["Und jetzt weiter mit Musik.", "Weiter geht's.", "Das war's, weiter mit Musik.", "Und weiter im Set.", "Zurück zur Musik."],
    nothing: "Keine neuen Meldungen.",
    test: "Radio-Ansagen sind an.",
    minus: "minus ",
  },
  en: {
    open: [
      "It's {zeit}. Here's the news.",
      "{zeit}, the headlines.",
      "It's {zeit}. A quick look at the news.",
      "{zeit}. The news.",
      "It's {zeit}, time for the headlines.",
    ],
    openWeather: ["It's {zeit}.", "{zeit}, a quick weather check.", "It's {zeit}. The weather."],
    timeOnly: "It's {zeit}.",
    greet: { morning: "Good morning. ", evening: "Good evening. ", night: "Late night news. ", day: "" },
    first: ["{titel}.", "According to {quelle}: {titel}.", "{quelle} reports: {titel}."],
    next: ["Also: {titel}.", "And: {titel}.", "Meanwhile: {titel}.", "{titel}.", "In other news: {titel}."],
    nowHere: ["Where you are it's {temp} degrees and {zustand}.", "Outside right now: {temp} degrees, {zustand}.", "Right now it's {zustand} at {temp} degrees."],
    nowPlace: ["In {ort} it's {temp} degrees and {zustand}.", "{ort} right now: {temp} degrees, {zustand}.", "In {ort} it's {zustand} at {temp} degrees."],
    upTo: ["Today it gets up to {max} degrees.", "Up to {max} degrees this afternoon.", "A high of {max} degrees today.", "Temperatures climb to {max} degrees today."],
    upToCold: ["It stays freezing, {max} degrees at best.", "It won't get above {max} degrees today.", "Wrap up warm: {max} degrees at most."],
    upToHot: ["A hot one, up to {max} degrees.", "It gets really warm today, up to {max} degrees.", "Up to {max} degrees, stay hydrated."],
    downTo: ["Tonight it drops to {min} degrees.", "Overnight it cools down to {min} degrees.", "Later on, down to {min} degrees."],
    downToFrost: ["Frost tonight, down to {min} degrees.", "Freezing overnight, down to {min} degrees, watch for ice.", "Down to {min} degrees tonight, it gets icy."],
    art: { rain: ["rain", "The rain"], snow: ["snow", "The snow"], storm: ["thunderstorms", "The thunderstorms"] },
    startsIn: "{Art} arrives in about {dauer}.",
    startsAt: "From around {uhr}, {art}.",
    stopsIn: "{Art} stops in about {dauer}.",
    stopsAt: "{Art} stops around {uhr}.",
    keeps: "{Art} keeps going for the next few hours.",
    dry: { sun: ["Sunshine all day today.", "Sunshine until the evening.", "A clear, dry night ahead."],
      mixed: ["A dry day, sun and clouds.", "Dry until the evening, sun and clouds.", "A dry night ahead."],
      grey: ["A grey but dry day.", "Grey but dry until the evening.", "A dry night ahead."] },
    hours: (n) => (n < 1 ? "half an hour" : n === 1 ? "an hour" : `${n} hours`),
    warn: { 95: "Watch out, thunderstorms possible.", 96: "Watch out, thunderstorms with hail possible.", 99: "Watch out, thunderstorms with hail possible.", 75: "Watch out, heavy snowfall.", 65: "Watch out, heavy rain.", 67: "Watch out, freezing rain, roads may be icy.", 57: "Watch out, freezing drizzle, roads may be icy." },
    close: ["And now, back to the music.", "Back to the set.", "That's it, more music.", "On with the music.", "Back to the beat."],
    nothing: "No new headlines.",
    test: "Radio announcements are on.",
    minus: "minus ",
  },
};

// WMO weather codes -> speakable words.
const WMO = {
  de: [[0, "klar"], [1, "überwiegend klar"], [2, "teils bewölkt"], [3, "bedeckt"], [45, "neblig"], [48, "neblig mit Reif"],
    [51, "leichter Nieselregen"], [53, "Nieselregen"], [55, "starker Nieselregen"], [56, "gefrierender Nieselregen"], [57, "gefrierender Nieselregen"],
    [61, "leichter Regen"], [63, "Regen"], [65, "starker Regen"], [66, "gefrierender Regen"], [67, "gefrierender Regen"],
    [71, "leichter Schneefall"], [73, "Schneefall"], [75, "starker Schneefall"], [77, "Schneegriesel"],
    [80, "Regenschauer"], [81, "Regenschauer"], [82, "heftige Regenschauer"], [85, "Schneeschauer"], [86, "kräftige Schneeschauer"],
    [95, "Gewitter"], [96, "Gewitter mit Hagel"], [99, "Gewitter mit Hagel"]],
  en: [[0, "clear"], [1, "mostly clear"], [2, "partly cloudy"], [3, "overcast"], [45, "foggy"], [48, "freezing fog"],
    [51, "light drizzle"], [53, "drizzle"], [55, "heavy drizzle"], [56, "freezing drizzle"], [57, "freezing drizzle"],
    [61, "light rain"], [63, "rain"], [65, "heavy rain"], [66, "freezing rain"], [67, "freezing rain"],
    [71, "light snow"], [73, "snow"], [75, "heavy snow"], [77, "snow grains"],
    [80, "rain showers"], [81, "rain showers"], [82, "violent rain showers"], [85, "snow showers"], [86, "heavy snow showers"],
    [95, "thunderstorms"], [96, "thunderstorms with hail"], [99, "thunderstorms with hail"]],
};
const wmo = (lang, code) => {
  const list = WMO[lang];
  let w = list[0][1];
  for (const [c, word] of list) if (c <= code) w = word;
  return w;
};

// Abbreviations the system voices stumble over.
const SAY = {
  de: [[/\bUSA\b/g, "U S A"], [/\bEU\b/g, "E U"], [/\bCDU\b/g, "C D U"], [/\bCSU\b/g, "C S U"], [/\bSPD\b/g, "S P D"],
    [/\bFDP\b/g, "F D P"], [/\bAfD\b/g, "A f D"], [/\bBSW\b/g, "B S W"], [/\bUN\b/g, "U N"], [/\bDAX\b/g, "Dax"],
    [/\bMio\.\s?/g, "Millionen "], [/\bMrd\.\s?/g, "Milliarden "], [/\s?%/g, " Prozent"], [/\bNr\.\s?/g, "Nummer "],
    [/\bz\.\s?B\./g, "zum Beispiel"], [/\bBund-Länder\b/g, "Bund Länder"],
    [/\bbzw\.\s?/g, "beziehungsweise "], [/\bca\.\s?/g, "circa "], [/\bu\.\s?a\.\s?/g, "unter anderem "],
    [/\bd\.\s?h\.\s?/g, "das heißt "], [/\bProf\.\s?/g, "Professor "], [/\bDr\.\s?/g, "Doktor "],
    [/(\d)\s?€/g, "$1 Euro"], [/€\s?(\d[\d.,]*)/g, "$1 Euro"], [/\bEZB\b/g, "E Z B"], [/\bNATO\b/g, "Nato"]],
  en: [[/\bU\.S\.(?=\s|$)/g, "U S"], [/\bU\.K\.(?=\s|$)/g, "U K"], [/\bUS\b/g, "U S"], [/\bUK\b/g, "U K"],
    [/\bEU\b/g, "E U"], [/\bUN\b/g, "U N"], [/\s?%/g, " percent"],
    [/\$(\d[\d.,]*)\s?(bn|billion)\b/gi, "$1 billion dollars"], [/\$(\d[\d.,]*)\s?(m|million)\b/gi, "$1 million dollars"],
    [/£(\d[\d.,]*)\s?(bn|billion)\b/gi, "$1 billion pounds"], [/£(\d[\d.,]*)\s?(m|million)\b/gi, "$1 million pounds"],
    [/€(\d[\d.,]*)\s?(bn|billion)\b/gi, "$1 billion euros"], [/€(\d[\d.,]*)\s?(m|million)\b/gi, "$1 million euros"],
    [/\$(\d[\d.,]*)/g, "$1 dollars"], [/£(\d[\d.,]*)/g, "$1 pounds"], [/€(\d[\d.,]*)/g, "$1 euros"],
    [/\bDr\.\s?/g, "Doctor "], [/\bMr\.\s?/g, "Mister "], [/\bMrs\.\s?/g, "Missus "], [/\bvs\.?\s/g, "versus "],
    [/\bNATO\b/g, "Nato"]],
};

// Headlines that should never be read over a drop (default list, owner can extend).
const BLOCK = {
  de: ["tot", "tote", "toten", "getötet", "stirbt", "starb", "gestorben", "leiche", "mord", "ermordet", "missbrauch",
    "vergewaltig", "terror", "anschlag", "absturz", "suizid", "massaker", "kind", "kinder", "baby"],
  en: ["dead", "death", "deaths", "killed", "kill", "dies", "died", "murder", "body", "abuse", "rape", "terror", "attack",
    "crash", "suicide", "massacre", "child", "children", "baby"],
};

const SOURCES = {
  de: [
    { name: "der Tagesschau", url: "https://www.tagesschau.de/index~rss2.xml" },
    { name: "dem Deutschlandfunk", url: "https://www.deutschlandfunk.de/nachrichten-100.rss" },
  ],
  // Owner 13 Dec: "a German Tagesschau feed in English" -> Deutsche Welle English (Germany's
  // international broadcaster): top stories and the Germany page; BBC World as the third source.
  // The radio worker must allow rss.dw.com and feeds.bbci.co.uk (radio/worker.js).
  en: [
    { name: "D W", url: "https://rss.dw.com/rdf/rss-en-top" },
    { name: "D W", url: "https://rss.dw.com/rdf/rss-en-ger" },
    { name: "the BBC", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  ],
};

// ------------------------------------------------------------------ helpers

const lastPick = {};
function pick(key, list) {
  if (list.length === 1) return list[0];
  let i;
  do { i = Math.floor(Math.random() * list.length); } while (i === lastPick[key]);
  lastPick[key] = i;
  return list[i];
}
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => (v[k] == null ? "" : v[k]));

function speakTime(lang, d) {
  const h = d.getHours();
  const m = d.getMinutes();
  if (lang === "de") return m === 0 ? `${h} Uhr` : `${h} Uhr ${m}`;
  // Owner 14 Dec: "10 a.m." was read as "10 a ... m" (the dots split the sentence). Radio style
  // without dots: "10 in the morning", "3 15 in the afternoon", "noon", "midnight".
  if (m === 0 && h === 12) return "noon";
  if (m === 0 && h === 0) return "midnight";
  const h12 = h % 12 || 12;
  const part = h >= 5 && h < 12 ? "in the morning" : h >= 12 && h < 18 ? "in the afternoon" : h >= 18 && h < 22 ? "in the evening" : "at night";
  return m === 0 ? `${h12} ${part}` : `${h12} ${String(m).padStart(2, "0")} ${part}`;
}

// Sentences for the voices: split only at a real sentence end, never after a number ("3. Dezember",
// "14.12."), a single letter (initials, "U.S.") or a known abbreviation. One wrong split = one long
// pause in the middle of a sentence.
const ABBR = /(?:^|[\s(])(?:[A-Za-zÄÖÜäöü]|(?:\d{1,2}\.)?\d{1,2}|Dr|Prof|Mr|Mrs|Ms|St|Nr|No|vs|bzw|ca|etc|evtl|ggf|inkl|Jan|Feb|Aug|Sept?|Okt|Oct|Nov|Dez|Dec|Gen|Lt|Sen|Rep|Gov)\.$/;
function sentences(text) {
  const out = [];
  let cur = "";
  for (const piece of text.split(/(?<=[.!?])\s+/)) {
    cur = cur ? cur + " " + piece : piece;
    if (/[!?]$/.test(cur) || (/\.$/.test(cur) && !ABBR.test(cur))) { out.push(cur.trim()); cur = ""; }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}
// System voices: a few sentences per utterance after the first (fewer gaps between them), but short enough for
// Chrome on Android, which stops long utterances after about 15 s.
function chunks(text) {
  const out = [];
  for (const s of sentences(text)) {
    // the first sentence alone: a short first utterance starts faster
    if (out.length > 1 && out[out.length - 1].length + s.length < 160) out[out.length - 1] += " " + s;
    else out.push(s);
  }
  return out;
}
function greeting(lang, d) {
  const h = d.getHours();
  const g = T[lang].greet;
  if (h >= 5 && h < 10) return g.morning;
  if (h >= 18 && h < 23) return g.evening;
  if (h >= 23 || h < 5) return g.night;
  return g.day;
}
const temp = (lang, t) => {
  const r = Math.round(t);
  return r < 0 ? `${T[lang].minus}${-r}` : `${r}`;
};
// Times in the forecast to the nearest quarter hour.
function quarter(iso) {
  const d = new Date(iso);
  d.setMinutes(Math.round(d.getMinutes() / 15) * 15, 0, 0);
  return d;
}

const words = (s) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter((w) => w.length > 2));
function similar(a, b) {
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / Math.max(1, a.size + b.size - inter);
}

// ------------------------------------------------------------------ never twice

function seenList() {
  const now = Date.now();
  return load(SEEN_KEY, []).filter((e) => now - e.t < WEEK);
}
function isSeen(list, item) {
  const w = words(item.title);
  return list.some((e) => e.id === item.id || similar(new Set(e.w), w) >= 0.5);
}
function markSeen(items) {
  const list = seenList();
  for (const it of items) list.push({ id: it.id, w: [...words(it.title)], t: Date.now() });
  save(SEEN_KEY, list.slice(-400));
}

// ------------------------------------------------------------------ headlines

const SKIP = /(liveblog|live-blog|livestream|podcast|video|kommentar|meinung|interview|newsletter|quiz|watch:|live:|in pictures)/i;

function clean(title) {
  let t = title
    .replace(/&(apos|#0*39|rsquo);/gi, "'").replace(/&amp;/gi, "&")
    .replace(/&[a-z]+;|&#\d+;/gi, " ")
    .replace(/\+\+\+/g, " ")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+[-–—|]\s+/g, ": ")
    .replace(/[„“”"«»‚‘]/g, "")
    .replace(/…|\.\.\./g, ",")
    .replace(/\s+/g, " ")
    .trim();
  t = t.replace(/[:.]+$/, "");
  return t;
}

async function headlines(lang) {
  const block = BLOCK[lang];
  const out = [];
  for (const src of SOURCES[lang]) {
    try {
      const r = await fetch(PROXY + encodeURIComponent(src.url));
      if (!r.ok) continue;
      const xml = new DOMParser().parseFromString(await r.text(), "text/xml");
      for (const it of xml.querySelectorAll("item")) {
        const raw = (it.querySelector("title") || {}).textContent || "";
        if (!raw || SKIP.test(raw)) continue;
        const title = clean(raw);
        const n = title.split(" ").length;
        if (n < 3 || n > 20) continue;
        const ws = words(title);
        if (block.some((b) => [...ws].some((w) => w === b || (b.length > 5 && w.startsWith(b))))) continue;
        const id = ((it.querySelector("guid") || it.querySelector("link") || {}).textContent || title).trim();
        // RSS 2.0 pubDate, RSS 1.0 (DW) dc:date
        const when = it.querySelector("pubDate") || it.getElementsByTagName("dc:date")[0] || {};
        const date = Date.parse(when.textContent || "") || 0;
        out.push({ title, id, date, source: src.name, src: src.url });
      }
    } catch (_) { /* a source that fails is left out */ }
  }
  const seen = seenList();
  const fresh = [];
  // newest first, the sources taking turns (tagesschau, DLF, tagesschau, ...)
  const bySrc = SOURCES[lang].map((src) => out.filter((it) => it.src === src.url).sort((a, b) => b.date - a.date));
  const order = [];
  for (let i = 0; bySrc.some((l) => i < l.length); i++) for (const l of bySrc) if (l[i]) order.push(l[i]);
  for (const it of order) {
    if (isSeen(seen, it)) continue;
    const w = words(it.title);
    if (fresh.some((f) => similar(words(f.title), w) >= 0.5)) continue; // same story, two sources
    fresh.push(it);
    if (fresh.length >= 3) break;
  }
  return fresh;
}

// ------------------------------------------------------------------ weather

let weatherCache = null;

function locate() {
  const p = prefs();
  if (p.place) return Promise.resolve(p.place);
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const place = { lat: +pos.coords.latitude.toFixed(2), lon: +pos.coords.longitude.toFixed(2), name: null };
        ok(place);
      },
      () => ok(null),
      { timeout: 10000, maximumAge: 3600 * 1000 },
    );
  });
}

async function weather() {
  if (weatherCache && Date.now() - weatherCache.t < 15 * 60 * 1000) return weatherCache.v;
  const place = await locate();
  if (!place) return null;
  const q = new URLSearchParams({
    latitude: place.lat,
    longitude: place.lon,
    current: "temperature_2m,weather_code,precipitation",
    hourly: "precipitation,weather_code,is_day,temperature_2m",
    forecast_hours: "12",
    daily: "temperature_2m_min,temperature_2m_max,precipitation_probability_max",
    forecast_days: "1",
    timezone: "auto",
  });
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
    if (!r.ok) return null;
    const v = { place, data: await r.json() };
    weatherCache = { t: Date.now(), v };
    return v;
  } catch (_) {
    return null;
  }
}

const isWet = (code, mm) => mm >= 0.2 || code >= 51;
const artOf = (code) => (code >= 95 ? "storm" : (code >= 71 && code <= 77) || code === 85 || code === 86 ? "snow" : "rain");

// The next 12 hours in one sentence: when rain (snow, thunderstorms) starts or stops, or what
// the dry hours look like.
function outlook(lang, data) {
  const L = T[lang];
  const h = data.hourly;
  const c = data.current;
  if (!h || !h.time || !h.time.length) return "";
  const n = h.time.length;
  const wetAt = (i) => isWet(h.weather_code[i], h.precipitation[i]);
  const nowWet = isWet(c.weather_code, c.precipitation || 0) || wetAt(0);
  const start = new Date(h.time[0]).getTime();
  const nowT = Date.now();
  const say = (i, tplIn, tplAt, art) => {
    const at = new Date(h.time[i]);
    const ahead = Math.max(0, Math.round((at.getTime() - Math.max(nowT, start)) / 3600000));
    const [a, A] = L.art[art];
    const v = { art: a, Art: A, dauer: L.hours(ahead), uhr: speakTime(lang, at) };
    return fill(ahead <= 3 ? tplIn : tplAt, v);
  };
  if (nowWet) {
    const stop = (() => { for (let i = 1; i < n; i++) if (!wetAt(i)) return i; return -1; })();
    const art = artOf(c.weather_code >= 51 ? c.weather_code : h.weather_code[0]);
    if (stop < 0) return fill(L.keeps, { Art: L.art[art][1] });
    return say(stop, L.stopsIn, L.stopsAt, art);
  }
  for (let i = 0; i < n; i++) if (wetAt(i)) return say(i, L.startsIn, L.startsAt, artOf(h.weather_code[i]));
  // dry: sunny, mixed or grey (daylight hours count; at night: the night stays dry)
  const day = [];
  for (let i = 0; i < n; i++) if (h.is_day == null || h.is_day[i]) day.push(h.weather_code[i]);
  const hour = new Date().getHours();
  const k = day.length < 2 ? 2 : hour < 15 ? 0 : 1;
  const kind = day.length < 2 ? "mixed"
    : day.filter((x) => x <= 1).length >= day.length * 0.7 ? "sun"
    : day.filter((x) => x >= 3).length >= day.length * 0.7 ? "grey" : "mixed";
  return L.dry[kind][k];
}

function weatherText(lang, w) {
  const L = T[lang];
  const c = w.data.current;
  if (!c) return "";
  const parts = [];
  const v = { ort: w.place.name, temp: temp(lang, c.temperature_2m), zustand: wmo(lang, c.weather_code) };
  parts.push(fill(w.place.name ? pick("np", L.nowPlace) : pick("nh", L.nowHere), v));
  const o = outlook(lang, w.data);
  if (o) parts.push(o);
  // the temperature still to come: the day's high until mid-afternoon, then the night's low
  const d = w.data.daily;
  const h = w.data.hourly;
  const hour = new Date().getHours();
  if (hour < 15 && d && d.temperature_2m_max) {
    const max = Math.round(d.temperature_2m_max[0]);
    const list = max <= 0 ? L.upToCold : max >= 28 ? L.upToHot : L.upTo;
    if (max > Math.round(c.temperature_2m) + 1) parts.push(fill(pick("up", list), { max: temp(lang, max) }));
  } else if (h && h.temperature_2m && h.temperature_2m.length) {
    const min = Math.round(Math.min(...h.temperature_2m));
    if (min < Math.round(c.temperature_2m) - 1) {
      parts.push(fill(pick("down", min <= 0 ? L.downToFrost : L.downTo), { min: temp(lang, min) }));
    }
  }
  // warnings first: the strongest code in the next hours
  const codes = [c.weather_code, ...((h && h.weather_code) || [])];
  const worst = codes.find((x) => L.warn[x]);
  if (worst != null) parts.unshift(L.warn[worst]);
  return parts.join(" ");
}

// ------------------------------------------------------------------ the bulletin

async function bulletin(test) {
  const lang = LANG();
  const L = T[lang];
  const [news, w] = await Promise.all([headlines(lang), weather()]);
  const now = new Date();
  const zeit = speakTime(lang, now);
  const out = [];
  if (news.length) {
    out.push(greeting(lang, now) + fill(pick("open", L.open), { zeit }));
    news.forEach((it, i) => {
      out.push(fill(i === 0 ? pick("first", L.first) : pick("next", L.next), { titel: it.title, quelle: it.source }));
    });
  } else if (w) {
    out.push(greeting(lang, now) + fill(pick("ow", L.openWeather), { zeit }));
  } else if (!test) {
    return null; // nothing new and no weather: the slot is skipped
  } else {
    out.push(fill(L.timeOnly, { zeit }), L.nothing);
  }
  if (w) {
    const t = weatherText(lang, w);
    if (t) out.push(t);
  }
  out.push(pick("close", L.close));
  let text = out.join(" ");
  for (const [re, s] of SAY[lang]) text = text.replace(re, s);
  text = text.replace(/\.\.+/g, ".").replace(/:\./g, ".");
  return { text, lang, news };
}

// ------------------------------------------------------------------ speech + ducking

function voiceFor(lang) {
  const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  const want = lang === "de" ? "de" : "en";
  const ok = vs.filter((v) => v.lang && v.lang.toLowerCase().startsWith(want));
  const good = /natural|neural|online|google|premium|enhanced/i;
  return ok.find((v) => good.test(v.name)) || ok.find((v) => v.localService) || ok[0] || null;
}

const DUCK = 0.3; // about -10 dB
let mixVol = null;
let rampTimer = null;

function duck(on) {
  const f = on ? DUCK : 1;
  const live = window.TechnoLive;
  if (live && live.status && live.status()) live.duck(f, on ? 0.3 : 0.8);
  const MV = window.TechnoMixVisual;
  if (MV && MV.isPlaying && MV.isPlaying()) {
    const base = parseFloat(($("mx-vol") || $("lv-vol") || { value: 0.85 }).value);
    if (mixVol == null) mixVol = base;
    const from = on ? base : base * DUCK;
    const to = base * f;
    const steps = 12;
    let k = 0;
    clearInterval(rampTimer);
    rampTimer = setInterval(() => {
      k++;
      MV.setVolume(from + ((to - from) * k) / steps);
      if (k >= steps) clearInterval(rampTimer);
    }, (on ? 300 : 800) / steps);
  }
}

let speaking = false;
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// A short line under the buttons when the voice fails (owner 11 Dec: on the phone only two
// clicks, no voice), so the reason is visible instead of silence.
function status(msg) {
  const el = $("rd-status");
  if (!el) return;
  el.textContent = msg || "";
  el.hidden = !msg;
}
const SAY_ERR = {
  de: { none: "Keine deutsche Stimme auf diesem Gerät gefunden (Einstellungen > Sprachausgabe).", fail: "Sprachausgabe-Fehler", news: "Gerade keine Nachrichten erreichbar." },
  en: { none: "No English voice found on this device (settings > text-to-speech).", fail: "Speech error", news: "No news reachable right now." },
};

// iOS only speaks when speech was started inside a tap: the first tap "unlocks" the voice once
// with a silent utterance. Elsewhere (Chrome, Android) one tap on the page is enough, and extra
// utterances only got in the way of the real one.
let unlocked = false;
function unlock() {
  if (actx && actx.state === "suspended") actx.resume().catch(() => {});
  if (unlocked || !IOS || !window.speechSynthesis || !prefs().on) return;
  unlocked = true;
  try {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    speechSynthesis.speak(u);
  } catch (_) {}
}
for (const ev of ["pointerdown", "touchend", "keydown"]) document.addEventListener(ev, unlock, { capture: true, passive: true });

// One utterance per sentence: long utterances stop after ~15 s in some browsers (Chrome on
// Android), and a short first sentence starts faster. The music ducks only once the voice really
// starts (before, a failing voice left two clicks: down and up again). If the chosen voice fails,
// once more with the system default voice for the language.
function systemSpeak(text, lang, retry, diag) {
  retry = retry === true ? 1 : retry || 0;
  return new Promise((done) => {
    if (!window.speechSynthesis) {
      return done(false);
    }
    const synth = speechSynthesis;
    const parts = chunks(text);
    const v = retry ? null : voiceFor(lang);
    const all = synth.getVoices();
    // What happened, for the line under the buttons after a test (owner 11 Dec: Android, two
    // clicks, no voice, no error): voices, chosen voice, events with times.
    const log = [`try ${retry + 1}`, `${all.length} voices`, v ? `${v.name} (${v.lang}${v.localService ? "" : ", online"})` : "default voice"];
    const t0 = performance.now();
    const ms = () => Math.round(performance.now() - t0);
    let ended = false;
    let started = false;
    let startedAt = 0;
    let timer = null;
    const stop = () => {
      ended = true;
      speaking = false;
      clearTimeout(timer);
      if (started) setTimeout(() => duck(false), 250);
    };
    const again = (why) => {
      log.push(why);
      try { synth.cancel(); } catch (_) {}
      const prev = typeof diag === "string" ? diag + " | " : "";
      systemSpeak(text, lang, retry + 1, diag ? prev + log.join(" · ") : null).then(done);
    };
    speaking = true;
    // Chrome on Android drops an utterance queued right after cancel(): cancel only if busy.
    if (synth.speaking || synth.pending) synth.cancel();
    parts.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      // Attempts (owner 11 Dec: Android "synthesis-failed" although the phone's own voice works):
      // 0 the picked voice, 1 the default voice for de-DE / en-GB, 2 only the bare language,
      // 3 nothing set at all (the phone's default voice and language).
      if (retry < 2) u.lang = lang === "de" ? "de-DE" : "en-GB";
      else if (retry === 2) u.lang = lang;
      if (v) u.voice = v;
      if (retry < 3) {
        u.rate = 1.0;
        u.pitch = 1.0;
        u.volume = 1.0;
      }
      if (i === 0) {
        u.onstart = () => {
          started = true;
          startedAt = performance.now();
          log.push(`start ${ms()} ms`);
          duck(true);
        };
      }
      if (i === parts.length - 1) {
        u.onend = () => {
          if (ended) return;
          const dur = performance.now() - startedAt;
          log.push(`end after ${Math.round(dur)} ms`);
          stop();
          // A voice that "speaks" a long text in a blink said nothing (seen on Android): once
          // more with the default voice of the language. Only when really nothing came out
          // (#274: on some phones the end arrives early although the voice is speaking, and the
          // bulletin started again from the top, up to three times).
          if (retry < 3 && dur < 150) return again("too short");
          done(true);
        };
      }
      u.onerror = (e) => {
        const err = e.error || "error";
        if (err === "interrupted" || err === "canceled") return;
        if (ended) return;
        log.push(`error ${err} ${ms()} ms`);
        const heard = started;
        stop();
        // #274: an error in a later sentence restarted the whole bulletin; once the voice has
        // started, it is never read again (the rest of it is dropped instead).
        if (heard) {
          try { synth.cancel(); } catch (_) {}
          return done(true);
        }
        if (retry < 3) return again("retry");
        done(false);
      };
      synth.speak(u);
    });
    // Chrome sometimes pauses the queue after a while in the background
    if (synth.paused) synth.resume();
    timer = setTimeout(() => {
      if (ended) return;
      log.push("timeout");
      stop();
      done(started);
    }, 15000 + text.length * 120);
  });
}


// ------------------------------------------------------------------ own voice
// Owner 11 Dec: the system voice fails on many phones ("synthesis-failed" on Android although the
// phone's own text-to-speech works). The radio's own voice (Piper, see app/voice-worker.js and
// scripts/fetch_voice.sh) is downloaded once with the button under the radio and kept in its own
// cache (the service worker serves /voice/ from it and never deletes it on a site update).

const VOICE_CACHE = "techno-voice-v1";
const SHARED = [
  ["ort.wasm.min.js", 49026], ["ort-wasm-simd-threaded.mjs", 24618], ["ort-wasm-simd-threaded.wasm", 11246032],
  ["piper_phonemize.js", 120714], ["piper_phonemize.wasm", 635212], ["piper_phonemize.data", 18077249],
];
// the small config file last: the voice counts as downloaded only when everything is there
const MODEL = { de: [["de.onnx", 63221984], ["de.onnx.json", 6455]], en: [["en.onnx", 63531379], ["en.onnx.json", 4972]] };
const voiceFiles = (l) => [...SHARED, ...MODEL[l]];
const voiceUrl = (f) => new URL(`voice/${f}`, document.baseURI).href;
const voiceMB = (l) => Math.round(voiceFiles(l).reduce((a, f) => a + f[1], 0) / 1e6);
const MIME = { js: "text/javascript", mjs: "text/javascript", wasm: "application/wasm", json: "application/json" };

let voiceOk = null;
async function voiceReady(l) {
  if (voiceOk !== null) return voiceOk;
  try {
    const c = await caches.open(VOICE_CACHE);
    for (const [f] of voiceFiles(l)) if (!(await c.match(voiceUrl(f)))) return (voiceOk = false);
    return (voiceOk = true);
  } catch (_) {
    return (voiceOk = false);
  }
}

async function downloadVoice(l, progress) {
  const c = await caches.open(VOICE_CACHE);
  const total = voiceFiles(l).reduce((a, f) => a + f[1], 0);
  let got = 0;
  for (const [f, size] of voiceFiles(l)) {
    const url = voiceUrl(f);
    if (await c.match(url)) { got += size; progress(got / total); continue; }
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`${f}: ${res.status}`);
    const reader = res.body.getReader();
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      progress(Math.min(1, got / total));
    }
    const ext = f.split(".").pop();
    await c.put(url, new Response(new Blob(chunks), { headers: { "Content-Type": MIME[ext] || "application/octet-stream" } }));
  }
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (_) {}
  voiceOk = true;
}

// The worker holds the model (~150 MB of memory): started on demand, stopped after a minute idle.
let worker = null;
let workerIdle = null;
let jobId = 0;
const waiting = new Map();
function synthesize(text, lang) {
  clearTimeout(workerIdle);
  if (!worker) {
    worker = new Worker("app/voice-worker.js");
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.ok) w.ok({ pcm: e.data.pcm, sr: e.data.sr });
      else w.fail(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.fail(new Error(e.message || "voice worker"));
      waiting.clear();
      worker = null;
    };
  }
  const id = ++jobId;
  const job = new Promise((ok, fail) => waiting.set(id, { ok, fail }));
  // one sentence per line: the worker splits there (see sentences())
  worker.postMessage({ id, type: "speak", text: sentences(text).join("\n"), lang });
  const idle = () => {
    clearTimeout(workerIdle);
    workerIdle = setTimeout(() => {
      if (worker && !waiting.size) { worker.terminate(); worker = null; }
    }, 60000);
  };
  job.then(idle, idle);
  return job;
}

// Played through the page's own audio context (opened by a tap, kept running with the music).
let actx = null;
function audioCtx() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
  }
  if (actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
function playPcm({ pcm, sr }) {
  return new Promise((done) => {
    const ctx = audioCtx();
    if (!ctx || !pcm.length) return done(false);
    const buf = ctx.createBuffer(1, pcm.length, sr);
    buf.getChannelData(0).set(pcm);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // a little louder and evened out, so it sits clearly over the ducked music
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.ratio.value = 3;
    const gain = ctx.createGain();
    gain.gain.value = 1.6;
    src.connect(comp).connect(gain).connect(ctx.destination);
    speaking = true;
    duck(true);
    src.onended = () => {
      speaking = false;
      setTimeout(() => duck(false), 250);
      done(true);
    };
    // the duck needs 300 ms to come down
    src.start(ctx.currentTime + 0.35);
  });
}

// One entry point: the own voice when it is downloaded, otherwise the system voice; if that
// fails, no error text, only the hint to load the radio voice (owner 11 Dec).
async function speak(text, lang, opts = {}) {
  if (await voiceReady(lang)) {
    try {
      if (opts.test) status(VOICE_UI[lang].preparing);
      const audio = opts.audio || (await synthesize(text, lang));
      status("");
      return await playPcm(audio);
    } catch (_) {
      status("");
    }
  }
  const ok = await systemSpeak(text, lang, 0, null);
  if (!ok) {
    status(VOICE_UI[lang].need);
    showVoiceButton(true);
  }
  return ok;
}

// ------------------------------------------------------------------ schedule

let nextDue = 0;
let prepared = null;
let preparing = false;

// Owner 13 Dec (#273 / #274): a fixed schedule for everyone, on the hour and the half hour (local
// time), not every 30 minutes counted from each listener's start.
function slotAfter(t) {
  const d = new Date(t);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60);
  return d.getTime();
}
// One bulletin per slot, across tabs and reloads (#274: the same bulletin up to three times).
const SLOT_KEY = "radio.slot.v1";
const slotDone = (slot) => load(SLOT_KEY, 0) === slot;
function musicPlaying() {
  const live = window.TechnoLive;
  if (live && live.status && live.status()) return "live";
  const MV = window.TechnoMixVisual;
  if (MV && MV.isPlaying && MV.isPlaying()) return "mix";
  return null;
}
// Live set: a good moment = breakdown, a transition between songs, or the start of a section
// that is not a drop / build-up.
function goodMoment(late) {
  const s = window.TechnoLive && window.TechnoLive.status && window.TechnoLive.status();
  if (!s) return true;
  if (s.section === "Drop" || s.section === "Build-up") return false;
  if (s.section === "Breakdown" || s.inTransition) return true;
  return late && s.secBar === 0;
}

async function tick() {
  const p = prefs();
  if (!p.on || speaking) return;
  const now = Date.now();
  if (!nextDue) nextDue = slotAfter(now);
  const where = musicPlaying();
  if (!where) return;
  // prepare up to 3 minutes early
  if (!prepared && !preparing && now > nextDue - 3 * 60 * 1000) {
    preparing = true;
    try { prepared = await bulletin(false); } catch (_) { prepared = null; }
    // the own voice renders the announcement now, so it plays right on time
    if (prepared && (await voiceReady(prepared.lang))) {
      try { prepared.audio = await synthesize(prepared.text, prepared.lang); } catch (_) {}
    }
    preparing = false;
    if (!prepared) { nextDue = slotAfter(now + 60 * 1000); return; }
  }
  if (!prepared || now < nextDue - 3 * 60 * 1000) return;
  const late = now > nextDue + 3 * 60 * 1000;
  if (now > nextDue + 10 * 60 * 1000) { prepared = null; nextDue = slotAfter(now); return; } // missed
  if (slotDone(nextDue)) { prepared = null; nextDue = slotAfter(now + 60 * 1000); return; } // another tab
  if (where === "live" ? goodMoment(late) : now >= nextDue) {
    const b = prepared;
    prepared = null;
    save(SLOT_KEY, nextDue);
    nextDue = slotAfter(Date.now() + 60 * 1000);
    markSeen(b.news);
    await speak(b.text, b.lang, { audio: b.audio });
  }
}

async function test(btn) {
  if (speaking) return;
  unlock(); // inside the tap, before waiting for the news
  if (btn) btn.disabled = true;
  try {
    const b = await bulletin(true);
    if (b) {
      markSeen(b.news);
      await speak(b.text, b.lang, { test: true });
    } else {
      status(SAY_ERR[LANG()].news);
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ------------------------------------------------------------------ UI

const VOICE_UI = {
  de: { load: (mb) => `⬇ Radio-Stimme laden (ca. ${mb} MB, einmalig)`, loading: (pc) => `Radio-Stimme lädt … ${pc} %`, ready: "Radio-Stimme ist bereit.", failed: "Download unterbrochen, bitte noch einmal tippen.", preparing: "Ansage wird vorbereitet …", need: "Für die Ansagen bitte die Radio-Stimme laden (Knopf unten)." },
  en: { load: (mb) => `⬇ Load the radio voice (about ${mb} MB, once)`, loading: (pc) => `Radio voice loading … ${pc} %`, ready: "The radio voice is ready.", failed: "Download interrupted, please tap again.", preparing: "Preparing the announcement …", need: "For the announcements, please load the radio voice (button below)." },
};
function showVoiceButton(on) {
  const b = $("rd-voice");
  if (b) b.hidden = !on;
}

const UI = {
  de: { on: "Radio: an", off: "Radio: aus", test: "Ansage testen", city: "Stadt für das Wetter", set: "OK", credit: "Nachrichten & Wetter alle 30 Minuten. Wetter: Open-Meteo.com" },
  en: { on: "Radio: on", off: "Radio: off", test: "Test announcement", city: "City for the weather", set: "OK", credit: "News & weather on the hour and half past. Weather data by Open-Meteo.com" },
};

async function geocode(name, lang) {
  const q = new URLSearchParams({ name, count: "1", language: lang });
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${q}`);
  const j = await r.json();
  const g = j.results && j.results[0];
  return g ? { lat: +g.latitude.toFixed(2), lon: +g.longitude.toFixed(2), name: g.name } : null;
}

function mount(el) {
  if (!el || el.dataset.radio) return;
  el.dataset.radio = "1";
  const lang = LANG();
  const U = UI[lang];
  el.innerHTML = `
    <button class="btn" id="rd-toggle" aria-pressed="false"></button>
    <button class="btn" id="rd-test" hidden>${U.test}</button>
    <span id="rd-cityrow" hidden><input id="rd-city" placeholder="${U.city}" aria-label="${U.city}" size="14"><button class="btn" id="rd-cityok">${U.set}</button></span>
    <div class="rd-credit" id="rd-credit" hidden>${U.credit}</div>
    <div class="rd-credit rd-status" id="rd-status" hidden></div>
    <button class="btn rd-voice" id="rd-voice" hidden>${VOICE_UI[lang].load(voiceMB(lang))}</button>`;
  const render = () => {
    const p = prefs();
    $("rd-toggle").textContent = `📻 ${p.on ? U.on : U.off}`;
    $("rd-toggle").setAttribute("aria-pressed", String(p.on));
    $("rd-test").hidden = !p.on;
    $("rd-credit").hidden = !p.on;
  };
  $("rd-toggle").addEventListener("click", async () => {
    const on = !prefs().on;
    setPrefs({ on });
    render();
    if (!on) { prepared = null; nextDue = 0; return; }
    nextDue = 0;
    audioCtx();
    // a short voice test right away (inside the click: browsers allow speech after a gesture)
    speak(T[lang].test, lang);
    // ask for the location once; without it the city field appears
    const place = await locate();
    $("rd-cityrow").hidden = !!place;
  });
  $("rd-test").addEventListener("click", () => { audioCtx(); test($("rd-test")); });
  // Owner 11 Dec: a button under the radio for everyone to load the voice; gone once it is there.
  voiceReady(lang).then((ok) => showVoiceButton(!ok));
  $("rd-voice").addEventListener("click", async () => {
    const btn = $("rd-voice");
    if (btn.disabled) return;
    btn.disabled = true;
    audioCtx();
    try {
      await downloadVoice(lang, (f) => { btn.textContent = VOICE_UI[lang].loading(Math.floor(f * 100)); });
      showVoiceButton(false);
      status(VOICE_UI[lang].ready);
      setTimeout(() => { if ($("rd-status").textContent === VOICE_UI[lang].ready) status(""); }, 6000);
    } catch (_) {
      btn.textContent = VOICE_UI[lang].load(voiceMB(lang));
      status(VOICE_UI[lang].failed);
    } finally {
      btn.disabled = false;
    }
  });
  $("rd-cityok").addEventListener("click", async () => {
    const name = $("rd-city").value.trim();
    if (!name) return;
    try {
      const place = await geocode(name, lang);
      if (place) {
        setPrefs({ place });
        weatherCache = null;
        $("rd-cityrow").hidden = true;
      }
    } catch (_) {}
  });
  render();
}

window.TechnoRadio = { mount, test, bulletin, weatherText };
mount($("mx-radio"));
// voices load asynchronously in some browsers
if (window.speechSynthesis) speechSynthesis.getVoices();
setInterval(() => { tick().catch(() => {}); }, 5000);
