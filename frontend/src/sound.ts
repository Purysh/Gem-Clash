// Game sounds: every one is a real recording (CC0 packs, mixed for GEM CLASH; see public/sfx/CREDITS.md).
// Nothing is synthesized. Files load once on the first gesture; a sound that isn't decoded yet is skipped.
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

const FRUIT_SAMPLES = ["apple", "berry", "lemon", "melon", "plum"];
const SKILLS = ["volt", "inferno", "frost", "forest", "cosmos", "king"];
const SAMPLE_FILES: Record<string, string[]> = {
  ...Object.fromEntries(FRUIT_SAMPLES.map((n) => [n, [`${n}_0`, `${n}_1`]])),
  ...Object.fromEntries(SKILLS.map((s) => [`sk_${s}`, [`sk_${s}`]])),
  lance: ["sp_lance"],
  vortex: ["sp_vortex"],
  core: ["sp_core"],
  forge: ["forge"],
  comboCharge: ["combo_charge"],
  tap: ["tap"],
  select: ["select"],
  swap: ["swap"],
  swish: ["swish"],
  invalid: ["invalid"],
  land: ["land"],
  combo: ["combo"],
  gold: ["gold"],
  turn: ["turn"],
  win: ["win"],
  lose: ["lose"],
  reward: ["reward"],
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
          /* a missing file just stays silent */
        }
      })();
}

/**
 * Plays a recorded sample at volume `v` (0..1) with a small random pitch so repeats don't sound identical.
 * `rate` shifts the pitch on purpose (combo chimes climb). Returns false when the sample isn't loaded yet.
 */
function play(key: string, v = 1, pitchJitter = 0.1, rate = 1, delayMs = 0): boolean {
  const a = ac();
  if (!a) return true;
  loadSamples(a);
  const ready = samples[key];
  if (!ready?.length) return false;
  const start = () => {
    const src = a.createBufferSource();
    src.buffer = ready[Math.floor(Math.random() * ready.length)];
    src.playbackRate.value = rate * (1 - pitchJitter / 2 + Math.random() * pitchJitter);
    const g = a.createGain();
    g.gain.value = 0.6 * v;
    src.connect(g).connect(a.destination);
    src.start();
  };
  if (delayMs > 0) window.setTimeout(start, delayMs);
  else start();
  return true;
}

/** Start loading the recorded sounds early (call on the first user gesture). */
export function warmSounds() {
  const a = ac();
  if (a) loadSamples(a);
}

let lastTap = 0;
/** A soft recorded click on every button press across the app (one listener, respects the sound setting). */
export function installTapSound() {
  document.addEventListener(
    "pointerdown",
    (e) => {
      const el = (e.target as Element | null)?.closest?.("button, .btn, [role='button'], [role='radio'], [role='tab']");
      if (!el || (el as HTMLButtonElement).disabled) return;
      const now = performance.now();
      if (now - lastTap < 60) return;
      lastTap = now;
      play("tap", 0.7, 0.08);
    },
    { capture: true, passive: true },
  );
}

export const sfx = {
  /** Cleared cells with no fruit kind (e.g. blockers): a generic wet cut. */
  splash: (n: number) => play("berry", Math.min(1, 0.5 + n * 0.06)),
  /** A cut of `n` fruits of kind `i`. */
  fruit: (i: number, n: number, delay = 0) => {
    play(FRUIT_SAMPLES[i] ?? "berry", Math.min(1, 0.55 + n * 0.09), 0.12, 1, delay);
  },
  swish: () => play("swish", 0.7),
  land: () => play("land", 0.45, 0.2),
  select: () => play("select", 0.7),
  swap: () => play("swap", 0.75),
  invalid: () => play("invalid", 0.8, 0.04),
  /** Cascades chime higher with each step of the combo (first match is carried by the fruit cut itself). */
  match: (combo: number) => {
    if (combo >= 2) play("combo", 0.55 + Math.min(combo, 6) * 0.05, 0.02, Math.pow(2, (Math.min(combo, 8) - 2) * 2 / 12));
  },
  /** A special goes off: kind is the engine's id (rh, rv, bomb, prism, or a combo like "rh+bomb"). */
  special: (kind = "") => {
    const key = kind.includes("prism") ? "core" : kind.includes("bomb") ? "vortex" : "lance";
    play(key, kind.includes("+") ? 1 : 0.85, 0.06);
  },
  /** Fruit of a match squeezes into a new special. */
  forge: () => play("forge", 0.8),
  /** Two specials slam together before a combo. */
  comboCharge: () => play("comboCharge", 1, 0.04),
  gold: () => play("gold", 0.8),
  turn: () => play("turn", 0.55, 0),
  /** A skill is cast: each skill has its own recorded sound. */
  ability: (skill = "") => play(`sk_${SKILLS.includes(skill) ? skill : "volt"}`, 1, 0.04),
  win: () => play("win", 0.9, 0),
  lose: () => play("lose", 0.8, 0),
  /** A reward is claimed (quests, trophy road). */
  reward: () => play("reward", 0.8, 0.04),
};
