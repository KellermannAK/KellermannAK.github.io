// The deck knobs for a mix (a finished MP3): the same filter / echo / reverb as in the live set,
// built from Web Audio nodes around the mix's <audio> element. The chain is attached the first
// time a knob is turned on that element (it stays attached afterwards: an element can feed
// Web Audio only once); at rest it is transparent.

let ctx = null;
const chains = new WeakMap();

function impulse(c, seconds) {
  const n = Math.floor(c.sampleRate * seconds);
  const buf = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6);
  }
  return buf;
}

function chain(audio, bpm) {
  if (chains.has(audio)) return chains.get(audio);
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaElementSource(audio);
  // Two filters in series: the low-pass rests at 20 kHz, the high-pass at 10 Hz.
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 20000;
  lp.Q.value = 0.9;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 10;
  hp.Q.value = 0.9;
  src.connect(lp).connect(hp).connect(ctx.destination);
  // Echo: a dotted 8th at the mix tempo, with feedback through a soft low-pass.
  const echoSend = ctx.createGain();
  echoSend.gain.value = 0;
  const delay = ctx.createDelay(2);
  delay.delayTime.value = Math.min(1.9, (60 / (bpm || 125)) * 0.75);
  const fb = ctx.createGain();
  fb.gain.value = 0.45;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 4500;
  hp.connect(echoSend).connect(delay).connect(tone).connect(fb).connect(delay);
  tone.connect(ctx.destination);
  // Reverb: a generated room.
  const revSend = ctx.createGain();
  revSend.gain.value = 0;
  const conv = ctx.createConvolver();
  conv.buffer = impulse(ctx, 2.6);
  hp.connect(revSend).connect(conv).connect(ctx.destination);
  const c = { lp, hp, echoSend, revSend };
  chains.set(audio, c);
  return c;
}

/** Turn a knob on a mix: `fx` 0 filter (-1..1), 1 echo (0..1), 2 reverb (0..1). */
export function setMixKnob(audio, bpm, fx, value) {
  if (!audio) return;
  if (!chains.has(audio) && value === 0) return; // nothing to undo, keep the plain element
  const c = chain(audio, bpm);
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  const t = ctx.currentTime;
  const k = 0.02; // smoothing time constant
  if (fx === 0) {
    const lpF = value < 0 ? 20000 * Math.exp(-value * Math.log(250 / 20000)) : 20000;
    const hpF = value > 0 ? 20 * Math.exp(value * Math.log(3000 / 20)) : 10;
    c.lp.frequency.setTargetAtTime(lpF, t, k);
    c.hp.frequency.setTargetAtTime(hpF, t, k);
  } else if (fx === 1) {
    c.echoSend.gain.setTargetAtTime(value * 0.6, t, k);
  } else if (fx === 2) {
    c.revSend.gain.setTargetAtTime(value * 0.8, t, k);
  }
}

/** All knobs of a mix element back to rest. */
export function resetMix(audio) {
  if (!audio || !chains.has(audio)) return;
  for (const fx of [0, 1, 2]) setMixKnob(audio, 0, fx, 0);
}
