// Radio voice worker (owner 11 Dec): text -> speech in the browser, without the system voice.
// piper-phonemize (espeak-ng) turns text into phonemes, the Piper voice model (ONNX Runtime) into
// audio. Runs off the main thread; files come from /voice/ (the service worker serves them from
// the voice cache once downloaded).
/* global ort, createPiperPhonemize */
const BASE = new URL("../voice/", self.location).href;
importScripts(BASE + "ort.wasm.min.js", BASE + "piper_phonemize.js");
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = BASE;

const sessions = {};
const configs = {};
let phonemizer = null;
let out = null;

async function voice(lang) {
  if (!sessions[lang]) {
    configs[lang] = await (await fetch(`${BASE}${lang}.onnx.json`)).json();
    sessions[lang] = await ort.InferenceSession.create(`${BASE}${lang}.onnx`, { executionProviders: ["wasm"] });
  }
  return { session: sessions[lang], cfg: configs[lang] };
}

// One phonemizer module for all calls (its main() can run again and again).
async function phonemes(text, espeakVoice) {
  if (!phonemizer) {
    phonemizer = await createPiperPhonemize({
      print: (line) => { if (out) out.push(line); },
      printErr: () => {},
      locateFile: (f) => BASE + f,
    });
  }
  out = [];
  phonemizer.callMain(["-l", espeakVoice, "--input", JSON.stringify([{ text }]), "--espeak_data", "/espeak-ng-data"]);
  const lines = out;
  out = null;
  const ids = [];
  for (const l of lines) {
    try { ids.push(...JSON.parse(l).phoneme_ids); } catch (_) {}
  }
  return ids;
}

async function synth(text, lang, tune) {
  const { session, cfg } = await voice(lang);
  const sr = cfg.audio.sample_rate;
  const inf = { ...cfg.inference, ...(tune || {}) };
  // radio.js sends one sentence per line (it knows abbreviations and numbers); plain text falls back
  // to splitting at sentence marks
  const sentences = (text.includes("\n") ? text.split(/\n+/) : text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [text])
    .map((s) => s.trim()).filter(Boolean);
  const pause = new Float32Array(Math.round(sr * 0.28));
  const parts = [];
  for (const s of sentences) {
    const ids = await phonemes(s, cfg.espeak.voice);
    if (!ids.length) continue;
    const feeds = {
      input: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
      input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
      scales: new ort.Tensor("float32", Float32Array.from([inf.noise_scale, inf.length_scale, inf.noise_w]), [3]),
    };
    if (cfg.num_speakers > 1) feeds.sid = new ort.Tensor("int64", BigInt64Array.from([0n]), [1]);
    const res = await session.run(feeds);
    parts.push(res.output.data, pause);
  }
  const n = parts.reduce((a, p) => a + p.length, 0);
  const pcm = new Float32Array(n);
  let o = 0;
  for (const p of parts) { pcm.set(p, o); o += p.length; }
  return { pcm, sr };
}

self.onmessage = async (ev) => {
  const { id, type, text, lang, tune } = ev.data;
  try {
    if (type === "warm") {
      await voice(lang);
      await phonemes("a", configs[lang].espeak.voice);
      self.postMessage({ id, ok: true });
    } else {
      const t0 = performance.now();
      const { pcm, sr } = await synth(text, lang, tune);
      self.postMessage({ id, ok: true, pcm, sr, ms: Math.round(performance.now() - t0) }, [pcm.buffer]);
    }
  } catch (e) {
    self.postMessage({ id, ok: false, error: String(e && e.message || e) });
  }
};
