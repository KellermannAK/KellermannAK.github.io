// Deck knobs (visuals / DJ mode): filter, echo and reverb on the whole live set (the engine
// could also target track groups; the page keeps it simple and uses "all"). Like an old telephone dial every knob springs back on its own: from full deflection it
// takes 10 seconds to return to rest. A short tap resets it at once. The knobs only colour the
// sound on this device; the song itself stays the same.

const TARGETS = [
  { id: 0, name: "All" },
  { id: 1, name: "Drums" },
  { id: 2, name: "Bass" },
  { id: 3, name: "Melody" },
  { id: 4, name: "Atmo" },
];
const FX = [
  { id: 0, name: "Filter", bipolar: true, hint: "left: dark, right: thin" },
  { id: 1, name: "Echo", bipolar: false, hint: "echo throw" },
  { id: 2, name: "Reverb", bipolar: false, hint: "reverb wash" },
];
const RETURN_SECONDS = 10; // full deflection back to rest
const SPEED = 1 / RETURN_SECONDS; // units per second (full deflection = 1)
const SWEEP = 135; // degrees either side of the top

// values[target][fx]
const values = TARGETS.map(() => FX.map(() => 0));
const sent = TARGETS.map(() => FX.map(() => 0));
let held = null; // [target, fx] while a knob is dragged
let current = 0; // selected target
let send = () => {};
let root = null;
let lastSend = 0;
let raf = 0;
let lastT = 0;

const clamp = (v, fx) => Math.max(FX[fx].bipolar ? -1 : 0, Math.min(1, v));

function arcPath(from, to, r = 19, c = 24) {
  const p = (deg) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [c + r * Math.cos(a), c + r * Math.sin(a)];
  };
  const [x0, y0] = p(from);
  const [x1, y1] = p(to);
  const large = Math.abs(to - from) > 180 ? 1 : 0;
  const sweep = to > from ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} ${sweep} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function knobSvg() {
  return `<svg viewBox="0 0 48 48" aria-hidden="true">
    <path class="kn-track" d="${arcPath(-SWEEP, SWEEP)}"/>
    <path class="kn-val" d=""/>
    <circle class="kn-cap" cx="24" cy="24" r="13"/>
    <line class="kn-ptr" x1="24" y1="24" x2="24" y2="13"/>
  </svg>`;
}

function angleOf(v, fx) {
  return FX[fx].bipolar ? v * SWEEP : -SWEEP + v * 2 * SWEEP;
}

function draw() {
  if (!root) return;
  root.querySelectorAll(".kn").forEach((el) => {
    const fx = Number(el.dataset.fx);
    const v = values[current][fx];
    const a = angleOf(v, fx);
    const start = FX[fx].bipolar ? 0 : -SWEEP;
    el.querySelector(".kn-val").setAttribute("d", Math.abs(a - start) < 0.5 ? "" : arcPath(Math.min(start, a), Math.max(start, a)));
    el.querySelector(".kn-ptr").setAttribute("transform", `rotate(${a.toFixed(1)} 24 24)`);
    el.classList.toggle("on", v !== 0);
    el.setAttribute("aria-valuenow", v.toFixed(2));
  });
  root.querySelectorAll(".kn-tgt").forEach((b) => {
    const t = Number(b.dataset.t);
    b.setAttribute("aria-pressed", String(t === current));
    b.classList.toggle("live", values[t].some((v) => v !== 0));
  });
}

function push(force) {
  const now = performance.now();
  if (!force && now - lastSend < 33) return;
  lastSend = now;
  for (const t of TARGETS) {
    for (const f of FX) {
      const v = values[t.id][f.id];
      if (v !== sent[t.id][f.id]) {
        sent[t.id][f.id] = v;
        send(t.id, f.id, v);
      }
    }
  }
}

/** Spring back: every knob that is not held moves towards rest at a constant speed. */
function tick(t) {
  raf = 0;
  const dt = lastT ? Math.min((t - lastT) / 1000, 0.1) : 0;
  lastT = t;
  let moving = false;
  for (const tg of TARGETS) {
    for (const f of FX) {
      if (held && held[0] === tg.id && held[1] === f.id) {
        moving = true;
        continue;
      }
      const v = values[tg.id][f.id];
      if (v !== 0) {
        const step = SPEED * dt;
        values[tg.id][f.id] = Math.abs(v) <= step ? 0 : v - Math.sign(v) * step;
        moving = true;
      }
    }
  }
  draw();
  push(!moving);
  if (moving) raf = requestAnimationFrame(tick);
  else lastT = 0;
}

const wake = () => {
  if (!raf) {
    lastT = 0;
    raf = requestAnimationFrame(tick);
  }
};

function bindKnob(el) {
  const fx = Number(el.dataset.fx);
  let y0 = 0;
  let x0 = 0;
  let v0 = 0;
  let t0 = 0;
  let moved = false;
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    held = [current, fx];
    y0 = e.clientY;
    x0 = e.clientX;
    v0 = values[current][fx];
    t0 = performance.now();
    moved = false;
    wake();
  });
  el.addEventListener("pointermove", (e) => {
    if (!held || held[1] !== fx) return;
    // Up or right turns it up; 140 px for the full range.
    const d = (y0 - e.clientY + (e.clientX - x0)) / 140;
    if (Math.abs(y0 - e.clientY) + Math.abs(e.clientX - x0) > 4) moved = true;
    const range = FX[fx].bipolar ? 2 : 1;
    values[held[0]][fx] = clamp(v0 + d * range, fx);
    draw();
    push(false);
  });
  const up = (e) => {
    if (!held || held[1] !== fx) return;
    const tap = !moved && performance.now() - t0 < 350;
    if (tap) values[held[0]][fx] = 0; // a short tap resets at once
    held = null;
    try { el.releasePointerCapture(e.pointerId); } catch (_) {}
    draw();
    push(true);
    wake();
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  // Keyboard: arrows turn, Escape / Delete / Home reset.
  el.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 0.2 : 0.05;
    let v = values[current][fx];
    if (e.key === "ArrowUp" || e.key === "ArrowRight") v += step;
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") v -= step;
    else if (["Escape", "Delete", "Backspace", "Home"].includes(e.key)) v = 0;
    else return;
    e.preventDefault();
    values[current][fx] = clamp(v, fx);
    draw();
    push(true);
    wake();
  });
}

/** Build the knob panel into `el`; `sendFn(target, fx, value)` talks to the engine. */
export function mountKnobs(el, sendFn) {
  root = el;
  send = sendFn;
  el.innerHTML = `
    <div class="kn-row">
      ${FX.map((f) => `
        <div class="kn" data-fx="${f.id}" role="slider" tabindex="0" aria-label="${f.name} (${f.hint})"
             aria-valuemin="${f.bipolar ? -1 : 0}" aria-valuemax="1" aria-valuenow="0" title="${f.name}: drag, tap to reset">
          ${knobSvg()}<span>${f.name}</span>
        </div>`).join("")}
    </div>`;
  el.querySelectorAll(".kn").forEach(bindKnob);
  draw();
}

/** All knobs back to rest at once (e.g. when the source changes). */
export function resetKnobs() {
  for (const t of TARGETS) for (const f of FX) values[t.id][f.id] = 0;
  draw();
  push(true);
}

export const knobState = () => values.map((r) => r.slice());
