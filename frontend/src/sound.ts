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

let white: AudioBuffer | null = null;

/**
 * Filtered noise burst from one cached white-noise buffer (no allocation per hit):
 * juicy splashes, crunches, blade swishes.
 */
function noise(
  dur: number, freq: number, q: number, gain: number,
  { sweepTo, type = "bandpass", delay = 0, attack = 0.003 }: { sweepTo?: number; type?: BiquadFilterType; delay?: number; attack?: number } = {},
) {
  const a = ac();
  if (!a) return;
  if (!white) {
    white = a.createBuffer(1, a.sampleRate, a.sampleRate);
    const d = white.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = a.currentTime + delay;
  const src = a.createBufferSource();
  src.buffer = white;
  const f = a.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, t0);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t0, Math.random() * 0.5);
  src.stop(t0 + dur + 0.02);
}

/** Pitched blip that slides from f0 to f1 (pops, thumps, the plum stone's knock). */
function slide(f0: number, f1: number, dur: number, type: OscillatorType, gain: number, delay = 0) {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

/** Each fruit sounds like itself when it is cut. v = loudness 0..1 (grows with how many were cut). */
const FRUIT_SFX: ((v: number) => void)[] = [
  // apple: crisp bite crunch, a few dry cracks and a short wet tail
  (v) => {
    [0, 0.022, 0.05].forEach((d, k) => noise(0.035, 2600 + k * 500, 1.2, 0.3 * v, { delay: d }));
    noise(0.16, 1400, 0.8, 0.14 * v, { delay: 0.03, sweepTo: 700 });
    slide(190, 120, 0.07, "sine", 0.08 * v);
  },
  // blueberry: a round wet pop
  (v) => {
    slide(950, 240, 0.07, "sine", 0.13 * v);
    noise(0.1, 1300, 2.2, 0.2 * v, { delay: 0.01, sweepTo: 600 });
  },
  // lemon: zesty spritz, a fine hiss with a little squeak
  (v) => {
    noise(0.22, 6500, 0.7, 0.2 * v, { type: "highpass", sweepTo: 3500, attack: 0.01 });
    slide(1500, 1900, 0.05, "triangle", 0.035 * v, 0.02);
    noise(0.12, 1800, 1.5, 0.12 * v, { delay: 0.02 });
  },
  // watermelon: deep crunching crack, a thump and a long juicy squelch
  (v) => {
    noise(0.09, 900, 0.6, 0.45 * v, { type: "lowpass" });
    [0, 0.018, 0.04, 0.07].forEach((d, k) => noise(0.03, 1800 + k * 350, 1.1, 0.25 * v, { delay: d }));
    slide(110, 48, 0.22, "sine", 0.22 * v);
    noise(0.34, 1100, 1.8, 0.24 * v, { delay: 0.06, sweepTo: 260, attack: 0.02 });
  },
  // plum: soft squelch, then the stone knocks
  (v) => {
    noise(0.2, 700, 1.6, 0.26 * v, { sweepTo: 240, attack: 0.012 });
    slide(1250, 900, 0.045, "triangle", 0.09 * v, 0.11);
    slide(620, 480, 0.06, "sine", 0.06 * v, 0.11);
  },
];

/*
 * Recorded fruit cuts (public/sfx, mixed from CC0 recordings, see CREDITS.md): two variants per fruit,
 * loaded once on the first sound and played with a small random pitch so repeats don't sound identical.
 * Until they are decoded (or if loading fails) the synthesized FRUIT_SFX above stand in.
 */
const FRUIT_SAMPLES = ["apple", "berry", "lemon", "melon", "plum"];
const SAMPLE_FILES: Record<string, string[]> = {
  ...Object.fromEntries(FRUIT_SAMPLES.map((n) => [n, [`${n}_0`, `${n}_1`]])),
  lance: ["sp_lance"],
  vortex: ["sp_vortex"],
  core: ["sp_core"],
  forge: ["forge"],
  comboCharge: ["combo_charge"],
};
const samples: Record<string, AudioBuffer[]> = {};
let samplesRequested = false;

function loadSamples(a: AudioContext) {
  if (samplesRequested) return;
  samplesRequested = true;
  const base = `${import.meta.env.BASE_URL}sfx/`;
  for (const [key, files] of Object.entries(SAMPLE_FILES))
    for (const f of files)
      void (async () => {
        try {
          const res = await fetch(`${base}${f}.mp3`);
          if (!res.ok) return;
          const buf = await a.decodeAudioData(await res.arrayBuffer());
          (samples[key] ??= []).push(buf);
        } catch {
          /* keep the synthesized fallback */
        }
      })();
}

/** Plays a recorded sample; false when it isn't loaded (yet), so the caller can fall back. */
function playSample(key: string, v: number, pitchJitter = 0.12): boolean {
  const a = ac();
  if (!a) return true; // sound off: nothing to play, no fallback either
  loadSamples(a);
  const ready = samples[key];
  if (!ready?.length) return false;
  const src = a.createBufferSource();
  src.buffer = ready[Math.floor(Math.random() * ready.length)];
  src.playbackRate.value = 1 - pitchJitter / 2 + Math.random() * pitchJitter;
  const g = a.createGain();
  g.gain.value = 0.55 * v;
  src.connect(g).connect(a.destination);
  src.start();
  return true;
}

/** Start loading the recorded sounds early (call on the first user gesture). */
export function warmSounds() {
  const a = ac();
  if (a) loadSamples(a);
}

export const sfx = {
  splash: (n: number) => {
    noise(0.22, 700 + Math.min(n, 8) * 60, 0.9, 0.35);
    tone(220, 0.08, "sine", 0.05);
  },
  /** A cut of `n` fruits of kind `i`. */
  fruit: (i: number, n: number, delay = 0) => {
    const v = Math.min(1, 0.55 + n * 0.09);
    const play = () => playSample(FRUIT_SAMPLES[i], v) || FRUIT_SFX[i]?.(v);
    if (delay > 0) setTimeout(play, delay);
    else play();
  },
  swish: () => noise(0.14, 2500, 1.4, 0.18, { sweepTo: 6000 }),
  land: () => slide(260, 170, 0.05, "sine", 0.03),
  select: () => tone(660, 0.06, "triangle", 0.05),
  swap: () => tone(420, 0.08, "triangle", 0.06),
  invalid: () => tone(180, 0.12, "sawtooth", 0.04),
  match: (combo: number) => tone(520 + 80 * Math.min(combo, 8), 0.12, "sine", 0.07),
  /** A special goes off: kind is the engine's id (rh, rv, bomb, prism, or a combo like "rh+bomb"). */
  special: (kind = "") => {
    const key = kind.includes("prism") ? "core" : kind.includes("bomb") ? "vortex" : "lance";
    if (playSample(key, kind.includes("+") ? 1 : 0.85, 0.06)) return;
    tone(300, 0.25, "square", 0.04);
    tone(900, 0.2, "sine", 0.05, 0.05);
  },
  /** Fruit of a match squeezes into a new special. */
  forge: () => playSample("forge", 0.8) || tone(520, 0.12, "triangle", 0.05),
  /** Two specials slam together before a combo. */
  comboCharge: () => playSample("comboCharge", 1, 0.04) || tone(200, 0.2, "sawtooth", 0.04),
  gold: () => [0, 0.06, 0.12].forEach((d, i) => tone(1200 + i * 240, 0.09, "sine", 0.045, d)),
  turn: () => tone(740, 0.1, "triangle", 0.05),
  ability: () => [0, 0.08, 0.16].forEach((d, i) => tone(500 + i * 200, 0.2, "triangle", 0.06, d)),
  win: () => [0, 0.12, 0.24, 0.36].forEach((d, i) => tone(520 + i * 130, 0.25, "triangle", 0.07, d)),
  lose: () => [0, 0.15, 0.3].forEach((d, i) => tone(400 - i * 80, 0.3, "sine", 0.06, d)),
};
