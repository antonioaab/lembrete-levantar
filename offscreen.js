// Documento offscreen: sintetiza e toca o alarme com Web Audio.
// Padrão "bi-bó-bi-bó" em onda quadrada (alta e penetrante) seguido de pausa, em loop.

const TONE_A = 1400;
const TONE_B = 1850;
const PATTERN = [
  // [início (s), duração (s), frequência]
  [0.0, 0.14, TONE_A],
  [0.18, 0.14, TONE_B],
  [0.36, 0.14, TONE_A],
  [0.54, 0.14, TONE_B],
];
const LOOP_SECONDS = 1.1;
const FADE_SECONDS = 0.006;

let ctx = null;
let buffer = null;
let source = null;
let gain = null;
let stopTimer = null;

function buildBuffer(audioCtx) {
  const rate = audioCtx.sampleRate;
  const buf = audioCtx.createBuffer(1, Math.round(LOOP_SECONDS * rate), rate);
  const data = buf.getChannelData(0);
  for (const [start, duration, freq] of PATTERN) {
    const from = Math.round(start * rate);
    const len = Math.round(duration * rate);
    const fade = Math.round(FADE_SECONDS * rate);
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      // Quadrada suavizada: soma dos 4 primeiros harmônicos ímpares (evita aliasing).
      let v = 0;
      for (let k = 1; k <= 7; k += 2) v += Math.sin(2 * Math.PI * freq * k * t) / k;
      v *= 4 / Math.PI;
      const env = Math.min(1, i / fade, (len - i) / fade);
      data[from + i] = Math.max(-1, Math.min(1, v * env * 0.85));
    }
  }
  return buf;
}

async function play(volume, durationMs) {
  stop();
  if (!ctx) {
    ctx = new AudioContext();
    buffer = buildBuffer(ctx);
  }
  if (ctx.state === 'suspended') await ctx.resume();

  gain = ctx.createGain();
  gain.gain.value = Math.max(0, Math.min(100, Number(volume) || 0)) / 100;
  gain.connect(ctx.destination);

  source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(gain);
  source.start();

  if (durationMs) stopTimer = setTimeout(stop, durationMs);
}

function stop() {
  clearTimeout(stopTimer);
  stopTimer = null;
  if (source) {
    try {
      source.stop();
    } catch {
      // Já parado.
    }
    source.disconnect();
    source = null;
  }
  if (gain) {
    gain.disconnect();
    gain = null;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'offscreen') return;
  if (msg.type === 'play') {
    play(msg.volume, msg.durationMs).then(
      () => sendResponse({ ok: true }),
      (err) => sendResponse({ error: String(err) }),
    );
    return true;
  }
  if (msg.type === 'stop') {
    stop();
    sendResponse({ ok: true });
  }
});
