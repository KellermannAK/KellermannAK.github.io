// Record labels for the visuals mode: every song gets its own look, drawn from its seed, so
// the same song always has the same label. A label is a layout of artist and title (curved
// along the rim, straight, on a diagonal band, split in two halves ...), a colour scheme (a quarter fixed, the rest rolled from the seed: gradients, stripes, rings, soft clouds), a
// type style and sometimes a cheap, simple decoration (rings, dots, bars, a triangle ...).
// Coordinates are those of the 220 x 220 turntable drawing; the label is a circle of radius 58
// around (110, 110). The caller puts the result into a group that spins with the record.

const C = 110;
const R = 58;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const f = (n) => Number(n).toFixed(2);
const pt = (r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
};

// Small seeded generator (mulberry32).
function rng(seed) {
  let a = (Math.imul(Number(seed) || 1, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
const pickW = (r, list) => {
  const total = list.reduce((a, x) => a + x[1], 0);
  let x = r() * total;
  for (const [v, w] of list) {
    if ((x -= w) < 0) return v;
  }
  return list[0][0];
};

// ---- colours (owner 14 Dec: "the colours are always fixed, just roll them"; "gradients, stripes,
// concentric circles, maybe a blur: a washed-out transition")
const hsl = (h, s, l) => `hsl(${Math.round(((h % 360) + 360) % 360)},${Math.round(s)}%,${Math.round(l)}%)`;
/** Relative luminance 0..1 of an hsl() colour made by `hsl`. */
function lum(h, s, l) {
  s /= 100;
  l /= 100;
  const a = s * Math.min(l, 1 - l);
  const k = (n) => (n + h / 30) % 12;
  const ch = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(ch(0)) + 0.7152 * lin(ch(8)) + 0.0722 * lin(ch(4));
}
const DARK_INK = "#16161b";
const LIGHT_INK = "#f6f6fa";

/**
 * A rolled colour scheme: three or four palette colours of one tone (all dark, all light or all
 * mid, so the text stays readable on whatever the backdrop mixes), an accent for bands and
 * shapes, and the inks. `cols` are the backdrop colours.
 */
function rolledScheme(r) {
  const h = r() * 360;
  const harmony = pick(r, [
    [0, 0, 0],
    [0, 28, -28],
    [0, 150, 210],
    [0, 120, 240],
    [0, 180, 160],
    [0, 40, 80],
  ]);
  const tone = pickW(r, [["dark", 4], ["light", 3], ["mid", 1.5]]);
  const sat = 30 + r() * 55;
  const base = tone === "dark" ? 25 : tone === "light" ? 84 : 50;
  const cols = harmony.map((d, k) => ({ h: h + d + (r() - 0.5) * 10, s: sat * (0.75 + r() * 0.4), l: base + (r() - 0.5) * (tone === "mid" ? 12 : 12) + (k === 1 ? 4 : 0) }));
  cols.push({ h: h + harmony[1] + 15, s: sat, l: base + (r() - 0.5) * 14 });
  const mean = cols.reduce((a, c) => a + lum(c.h, c.s, c.l), 0) / cols.length;
  const darkBg = mean < 0.3;
  const ink = darkBg ? LIGHT_INK : DARK_INK;
  // an accent that stands out from the backdrop: the opposite tone of the second hue
  const ah = h + harmony[1] + (harmony[1] === 0 ? 150 : 0);
  const accent = { h: ah, s: 65 + r() * 25, l: darkBg ? 62 : 36 };
  const onAccent = lum(accent.h, accent.s, accent.l) > 0.3 ? DARK_INK : LIGHT_INK;
  return {
    cols: cols.map((c) => hsl(c.h, c.s, c.l)),
    ink,
    halo: darkBg ? "rgba(10,10,14,.55)" : "rgba(255,255,255,.55)",
    accent: hsl(accent.h, accent.s, accent.l),
    onAccent,
  };
}

// [background, ink, accent shape, ink on the accent shape]. "var(...)" colours follow the
// genre theme.
const SCHEMES = [
  ["var(--accent)", "var(--label-ink)", "var(--accent2)", "#1b1b20"],
  ["var(--accent2)", "#1b1b20", "var(--accent)", "#1b1b20"],
  ["#f1e6c8", "#2b2217", "#c0462f", "#ffffff"],
  ["#e9e9ee", "#18181d", "#3a6ea5", "#ffffff"],
  ["#2b2b33", "#f1f1f6", "#ffb13d", "#1b1b20"],
  ["#2f8f83", "#ffffff", "#f1e6c8", "#2b2217"],
  ["#d9a521", "#2a1f00", "#2b2b33", "#ffffff"],
  ["#d9482b", "#ffffff", "#f1e6c8", "#2b2217"],
  ["#7a5aa6", "#ffffff", "#ffd36b", "#2a1f00"],
];

const FONTS = [
  { family: "system-ui, sans-serif", weight: 700, style: "normal", spacing: 0, caps: false },
  { family: "system-ui, sans-serif", weight: 800, style: "normal", spacing: 1.2, caps: true },
  { family: "Georgia, 'Times New Roman', serif", weight: 700, style: "italic", spacing: 0, caps: false },
  { family: "Georgia, 'Times New Roman', serif", weight: 400, style: "normal", spacing: 0.6, caps: true },
  { family: "ui-monospace, Menlo, Consolas, monospace", weight: 700, style: "normal", spacing: 0, caps: false },
  { family: "system-ui, sans-serif", weight: 300, style: "normal", spacing: 2, caps: true },
];

// Soft outline round the text on a backdrop with more than one colour (set per label).
let halo = "";

/** Text style as an inline CSS string. */
const css = (font, size, ink, weight = font.weight) =>
  `font-family:${font.family};font-weight:${weight};font-style:${font.style};font-size:${size}px;letter-spacing:${font.spacing}px;fill:${ink}${halo}`;

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Straight text, squeezed to the chord of the label at height y. */
function line(text, y, size, font, ink, extra = "") {
  const t = esc(font.caps ? text.toUpperCase() : text);
  const avail = 2 * Math.sqrt(Math.max(R * R - (y - C) * (y - C), 0)) - 12;
  const natural = (font.caps ? 0.68 : 0.56) * size * text.length + font.spacing * text.length;
  const fit = natural > avail ? ` textLength="${f(avail)}" lengthAdjust="spacingAndGlyphs"` : "";
  return `<text x="${C}" y="${f(y)}" text-anchor="middle" style="${css(font, size, ink)}"${fit}${extra}>${t}</text>`;
}

/** Text along an arc of the label: top (reads clockwise) or bottom (reads left to right). */
function arc(id, text, radius, span, bottom, size, font, ink) {
  const [x0, y0] = bottom ? pt(radius, 180 + span) : pt(radius, -span);
  const [x1, y1] = bottom ? pt(radius, 180 - span) : pt(radius, span);
  const length = ((radius * span * 2) / 180) * Math.PI;
  const t = esc(font.caps ? text.toUpperCase() : text);
  const natural = (font.caps ? 0.68 : 0.56) * size * text.length + font.spacing * text.length;
  const fit = natural > length ? ` textLength="${f(length)}" lengthAdjust="spacingAndGlyphs"` : "";
  return `<path id="${id}" d="M${f(x0)} ${f(y0)} A${radius} ${radius} 0 ${span > 90 ? 1 : 0} ${bottom ? 0 : 1} ${f(x1)} ${f(y1)}" fill="none"/>
    <text style="${css(font, size, ink)}"><textPath href="#${id}" startOffset="50%" text-anchor="middle"${fit}>${t}</textPath></text>`;
}

/** Cheap, simple decorations. They stay away from the text areas. */
function decoration(kind, ink, accent) {
  switch (kind) {
    case "ring":
      return `<circle cx="${C}" cy="${C}" r="52" fill="none" stroke="${ink}" stroke-width="0.8" opacity="0.55"/>
        <circle cx="${C}" cy="${C}" r="17" fill="none" stroke="${ink}" stroke-width="0.8" opacity="0.55"/>`;
    case "dots": {
      let d = "";
      for (let k = 0; k < 16; k++) {
        const [x, y] = pt(53.5, k * 22.5);
        d += `<circle cx="${f(x)}" cy="${f(y)}" r="1.3" fill="${ink}" opacity="0.7"/>`;
      }
      return d;
    }
    case "bars":
      return [-1, 1].map((s) => [0, 1, 2].map((k) => `<rect x="${C + s * 34 - (s < 0 ? 16 : 0)}" y="${C - 5 + k * 4.5}" width="16" height="1.8" fill="${ink}" opacity="0.6"/>`).join("")).join("");
    case "triangle":
      return `<path d="M${C} ${C - 22} L${C + 8} ${C - 9} L${C - 8} ${C - 9} Z" fill="${accent}"/>`;
    case "diamond":
      return `<path d="M${C} ${C - 16} L${C + 16} ${C} L${C} ${C + 16} L${C - 16} ${C} Z" fill="none" stroke="${ink}" stroke-width="1.1" opacity="0.7"/>`;
    case "square":
      return `<rect x="${C - 12}" y="${C - 12}" width="24" height="24" fill="none" stroke="${accent}" stroke-width="1.6" transform="rotate(18 ${C} ${C})"/>`;
    case "stripe":
      return `<rect x="${C - 54}" y="${C - 1}" width="108" height="2" fill="${accent}" opacity="0.9"/>`;
    default:
      return "";
  }
}

/** `n` colours picked in turn from the scheme's backdrop colours. */
const cycle = (cols, n, start = 0) => Array.from({ length: n }, (_, k) => cols[(k + start) % cols.length]);

/**
 * The label's backdrop. Gradients are plain SVG gradients with many stops (no blur filter: that
 * would be re-rendered on every frame of the spinning record).
 *  solid, linear, radial: smooth colour transitions
 *  stripes / softStripes: parallel stripes at an angle, hard edges or washed out
 *  rings / softRings: concentric circles, hard or washed out
 *  blobs: soft coloured clouds on a base colour
 * `haze` lays soft light and dark clouds over stripes, rings and gradients (a blurred overlay).
 */
function backdrop(kind, cols, haze, uid, r) {
  const id = (n) => `lb-${uid}-${n}`;
  const full = `x="${C - R}" y="${C - R}" width="${2 * R}" height="${2 * R}"`;
  const angle = Math.round(r() * 180);
  let defs = "";
  let body = "";
  switch (kind) {
    case "linear": {
      const stops = cycle(cols, 2 + Math.floor(r() * 2), Math.floor(r() * 2));
      defs = `<linearGradient id="${id("g")}" gradientTransform="rotate(${angle} .5 .5)">${stops
        .map((c, k) => `<stop offset="${f(k / (stops.length - 1))}" stop-color="${c}"/>`)
        .join("")}</linearGradient>`;
      body = `<rect ${full} fill="url(#${id("g")})"/>`;
      break;
    }
    case "radial": {
      const stops = cycle(cols, 3, Math.floor(r() * 2));
      const fx = f(0.25 + r() * 0.5);
      const fy = f(0.25 + r() * 0.5);
      defs = `<radialGradient id="${id("g")}" cx=".5" cy=".5" r=".75" fx="${fx}" fy="${fy}">${stops
        .map((c, k) => `<stop offset="${f(k / (stops.length - 1))}" stop-color="${c}"/>`)
        .join("")}</radialGradient>`;
      body = `<rect ${full} fill="url(#${id("g")})"/>`;
      break;
    }
    case "stripes":
    case "softStripes": {
      const n = 3 + Math.floor(r() * 7);
      const w = (2 * R * 1.6) / n;
      const x0 = C - R * 1.6;
      const stops = cycle(cols, n, Math.floor(r() * cols.length));
      if (kind === "stripes") {
        body = stops.map((c, k) => `<rect x="${f(x0 + k * w)}" y="${C - R * 1.6}" width="${f(w + 0.4)}" height="${f(R * 3.2)}" fill="${c}"/>`).join("");
      } else {
        defs = `<linearGradient id="${id("g")}" x1="0" x2="1" y1="0" y2="0">${stops
          .map((c, k) => `<stop offset="${f((k + 0.5) / n)}" stop-color="${c}"/>`)
          .join("")}</linearGradient>`;
        body = `<rect x="${f(x0)}" y="${C - R * 1.6}" width="${f(w * n)}" height="${f(R * 3.2)}" fill="url(#${id("g")})"/>`;
      }
      body = `<g transform="rotate(${angle} ${C} ${C})">${body}</g>`;
      break;
    }
    case "rings":
    case "softRings": {
      const n = 3 + Math.floor(r() * 6);
      const stops = cycle(cols, n, Math.floor(r() * cols.length));
      const ox = (r() - 0.5) * (r() < 0.3 ? 40 : 0);
      const oy = (r() - 0.5) * (r() < 0.3 ? 40 : 0);
      if (kind === "rings") {
        body = stops
          .map((c, k) => `<circle cx="${f(C + ox)}" cy="${f(C + oy)}" r="${f(R * 1.5 * (1 - k / n))}" fill="${c}"/>`)
          .join("");
        body = `<rect ${full} fill="${stops[0]}"/>${body}`;
      } else {
        defs = `<radialGradient id="${id("g")}" gradientUnits="userSpaceOnUse" cx="${f(C + ox)}" cy="${f(C + oy)}" r="${f(R * 1.5)}">${stops
          .map((c, k) => `<stop offset="${f(1 - (k + 0.5) / n)}" stop-color="${c}"/>`)
          .reverse()
          .join("")}</radialGradient>`;
        body = `<rect ${full} fill="url(#${id("g")})"/>`;
      }
      break;
    }
    case "blobs": {
      const n = 3 + Math.floor(r() * 3);
      body = `<rect ${full} fill="${cols[0]}"/>`;
      for (let k = 0; k < n; k++) {
        const c = cols[(k + 1) % cols.length];
        const x = C + (r() - 0.5) * 80;
        const y = C + (r() - 0.5) * 80;
        const rad = 32 + r() * 36;
        defs += `<radialGradient id="${id("b" + k)}"><stop offset="0" stop-color="${c}" stop-opacity=".95"/><stop offset=".55" stop-color="${c}" stop-opacity=".55"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
        body += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rad)}" fill="url(#${id("b" + k)})"/>`;
      }
      break;
    }
    default:
      body = `<rect ${full} fill="${cols[0]}"/>`;
  }
  if (haze) {
    // soft light and dark clouds over the backdrop (the blurred overlay)
    for (const [k, c] of [["l", "#ffffff"], ["d", "#000000"]]) {
      const x = C + (r() - 0.5) * 90;
      const y = C + (r() - 0.5) * 90;
      const rad = 40 + r() * 35;
      defs += `<radialGradient id="${id("h" + k)}"><stop offset="0" stop-color="${c}" stop-opacity="${k === "l" ? 0.4 : 0.32}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
      body += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rad)}" fill="url(#${id("h" + k)})"/>`;
    }
  }
  return `<defs>${defs}</defs>${body}`;
}

const BACKDROPS = [
  ["solid", 1.5],
  ["linear", 3],
  ["radial", 2],
  ["stripes", 2.5],
  ["softStripes", 2.5],
  ["rings", 2.5],
  ["softRings", 2.5],
  ["blobs", 3],
];

const DECORATIONS = ["none", "none", "ring", "dots", "bars", "triangle", "diamond", "square", "stripe"];
const LAYOUTS = ["arcs", "arcs", "straight", "titleArc", "band", "split", "minimal"];

/**
 * SVG for the label of one song. `uid` keeps the path ids unique (one per deck).
 * Empty artist / title give a plain label.
 */
export function labelSvg(uid, seed, artist, title) {
  const r = rng(seed);
  // a quarter of the labels keep the fixed schemes (the genre colours among them), the rest are rolled
  const fixed = r() < 0.25;
  let bg, ink, accent, onAccent, back;
  halo = "";
  if (fixed) {
    [bg, ink, accent, onAccent] = pick(r, SCHEMES);
    back = `<circle cx="${C}" cy="${C}" r="${R}" style="fill:${bg}"/>`;
  } else {
    const sc = rolledScheme(r);
    ({ ink, accent, onAccent } = sc);
    const kind = pickW(r, BACKDROPS);
    const haze = kind !== "solid" && kind !== "blobs" && r() < 0.35;
    back = backdrop(kind, sc.cols, haze, `${uid}`, r);
    if (kind !== "solid") halo = `;paint-order:stroke;stroke:${sc.halo};stroke-width:1.5px;stroke-linejoin:round`;
  }
  const font = pick(r, FONTS);
  const layout = pick(r, LAYOUTS);
  let deco = pick(r, DECORATIONS);
  // Straight lines through the middle would clash with a stripe or bars of their own.
  if ((layout === "straight" || layout === "split") && (deco === "stripe" || deco === "bars")) deco = "ring";
  const a = clip(String(artist || ""), 34);
  const t = clip(String(title || ""), 34);
  if (!a && !t) return `<clipPath id="lc-${uid}"><circle cx="${C}" cy="${C}" r="${R}"/></clipPath><g clip-path="url(#lc-${uid})">${back}</g>`;
  let body = "";
  const id = (n) => `lb-${uid}-${n}`;
  switch (layout) {
    case "straight": {
      const tilt = (r() - 0.5) * 28;
      body = `<g transform="rotate(${f(tilt)} ${C} ${C})">
        ${line(a, C - 13, 8.5, font, ink, ' opacity="0.9"')}
        <rect x="${C - 24}" y="${C - 3}" width="48" height="1.4" fill="${ink}" opacity="0.7"/>
        ${line(t, C + 17, 12, font, ink)}</g>`;
      break;
    }
    case "titleArc":
      body = `${arc(id(1), t, 45, 100, false, 11, font, ink)}${line(a, C + 30, 8.5, font, ink, ' opacity="0.9"')}`;
      break;
    case "band": {
      const angle = pick(r, [-24, -16, 16, 24]);
      body = `<g transform="rotate(${angle} ${C} ${C})">
          <rect x="${C - R}" y="${C - 34}" width="${2 * R}" height="24" style="fill:${accent}"/>
          ${line(t, C - 18, 11, font, onAccent)}</g>
        ${arc(id(1), a, 46, 80, true, 8.5, font, ink)}`;
      break;
    }
    case "split": {
      const [x0, y0] = pt(R, -90);
      const [x1, y1] = pt(R, 90);
      body = `<path d="M${f(x0)} ${f(y0)} A${R} ${R} 0 0 1 ${f(x1)} ${f(y1)} Z" style="fill:${accent}" opacity="0.9"/>
        ${line(a, C - 22, 9, font, onAccent)}
        ${line(t, C + 30, 10.5, font, ink)}`;
      break;
    }
    case "minimal":
      body = `${line(t, C + 24, 14, font, ink)}${arc(id(1), a, 47, 60, false, 8, font, ink)}`;
      break;
    default: // "arcs"
      body = `${arc(id(1), a, 43, 85, false, 9.5, font, ink)}${arc(id(2), t, 46, 85, true, 9.5, font, ink)}`;
  }
  // Everything stays inside the label (bands and halves are cut at its edge).
  return `<clipPath id="lc-${uid}"><circle cx="${C}" cy="${C}" r="${R}"/></clipPath>
    <g clip-path="url(#lc-${uid})">${back}${decoration(deco, ink, accent)}${body}</g>`;
}
