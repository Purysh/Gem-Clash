// Small synthesized sound set (original, no external assets).
import { getPrefs } from "./telegram";

let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  if (!getPrefs().sound) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType = "sine", gain = 0.08, delay = 0) {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  o.frequency.exponentialRampToValueAtTime(freq * 1.5, t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

/** Filtered noise burst: juicy "splash" and blade "swish". */
function noise(dur: number, freq: number, q: number, gain: number, sweepTo?: number) {
  const a = ac();
  if (!a) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = q;
  const t0 = a.currentTime;
  f.frequency.setValueAtTime(freq, t0);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t0);
}

export const sfx = {
  splash: (n: number) => {
    noise(0.22, 700 + Math.min(n, 8) * 60, 0.9, 0.35);
    tone(220, 0.08, "sine", 0.05);
  },
  swish: () => noise(0.14, 2500, 1.4, 0.18, 6000),
  select: () => tone(660, 0.06, "triangle", 0.05),
  swap: () => tone(420, 0.08, "triangle", 0.06),
  invalid: () => tone(180, 0.12, "sawtooth", 0.04),
  match: (combo: number) => tone(520 + 80 * Math.min(combo, 8), 0.12, "sine", 0.07),
  special: () => {
    tone(300, 0.25, "square", 0.04);
    tone(900, 0.2, "sine", 0.05, 0.05);
  },
  gold: () => [0, 0.06, 0.12].forEach((d, i) => tone(1200 + i * 240, 0.09, "sine", 0.045, d)),
  turn: () => tone(740, 0.1, "triangle", 0.05),
  ability: () => [0, 0.08, 0.16].forEach((d, i) => tone(500 + i * 200, 0.2, "triangle", 0.06, d)),
  win: () => [0, 0.12, 0.24, 0.36].forEach((d, i) => tone(520 + i * 130, 0.25, "triangle", 0.07, d)),
  lose: () => [0, 0.15, 0.3].forEach((d, i) => tone(400 - i * 80, 0.3, "sine", 0.06, d)),
};
