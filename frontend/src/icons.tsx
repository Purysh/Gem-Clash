// Original GEM CLASH icon set: glossy, outlined, animated SVG (no emoji, no third-party art).
import { useId, type JSX } from "react";

const INK = "#1b0a3d";
const O = { stroke: INK, strokeWidth: 4, strokeLinejoin: "round" as const, strokeLinecap: "round" as const, paintOrder: "stroke" as const };

type Grad = [string, string];
/** Skill tile colours: dark rim → bright centre, chosen so the glyph always contrasts. */
const TILE: Record<string, Grad> = {
  volt: ["#2a2f9e", "#4f6bff"],
  inferno: ["#8a1430", "#ff4d3a"],
  frost: ["#0b3f8a", "#2fa4ff"],
  forest: ["#0d6a3a", "#2fd16e"],
  cosmos: ["#3a1180", "#9a4dff"],
  king: ["#7a1a6a", "#e0399a"],
};

function Bolt({ g }: { g: string }) {
  return (
    <g>
      <g className="ic-spark s1"><path d="M18 30l8 4-6 5 9 3" fill="none" stroke="#fff6a0" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></g>
      <g className="ic-spark s2"><path d="M82 62l-8-3 6-5-9-4" fill="none" stroke="#fff6a0" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></g>
      <path className="ic-bolt" d="M60 6 L24 54 H45 L36 94 L77 40 H55 L66 6 Z" fill={`url(#${g}b)`} {...O} />
      <path d="M58 12 L33 48 H42" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="3" strokeLinecap="round" />
    </g>
  );
}

function Flame({ g }: { g: string }) {
  return (
    <g className="ic-flicker">
      <path d="M50 8 C63 27 80 38 80 61 C80 80 66 92 50 92 C34 92 20 80 20 61 C20 46 29 37 35 29 C35 42 41 48 46 48 C42 33 46 19 50 8Z" fill={`url(#${g}b)`} {...O} />
      <path className="ic-flicker2" d="M50 46 C59 56 65 63 65 73 C65 82 58 88 50 88 C42 88 35 82 35 73 C35 65 41 59 46 53 C47 59 50 61 52 61 C50 57 49 51 50 46Z" fill="#fff3a0" />
      <ellipse cx="40" cy="40" rx="4" ry="8" fill="#fff" opacity=".55" transform="rotate(-20 40 40)" />
    </g>
  );
}

function Snow({ g }: { g: string }) {
  const arm = (r: number) => (
    <g key={r} transform={`rotate(${r} 50 50)`}>
      <path d="M50 12 V88 M50 22 l-9 -8 M50 22 l9 -8 M50 78 l-9 8 M50 78 l9 8" />
    </g>
  );
  return (
    <g className="ic-spin">
      <g fill="none" stroke={INK} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round">{[0, 60, 120].map(arm)}</g>
      <g fill="none" stroke={`url(#${g}b)`} strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round">{[0, 60, 120].map(arm)}</g>
      <polygon points="50,38 60,44 60,56 50,62 40,56 40,44" fill="#eaffff" {...O} />
    </g>
  );
}

function Bloom({ g }: { g: string }) {
  return (
    <g>
      <path className="ic-sway" d="M50 80 C40 86 24 84 16 72 C30 66 42 70 50 80Z" fill="#7dff9a" {...O} />
      <path className="ic-sway r" d="M50 80 C60 86 76 84 84 72 C70 66 58 70 50 80Z" fill="#7dff9a" {...O} />
      <g className="ic-bloom">
        {[0, 72, 144, 216, 288].map((r) => (
          <ellipse key={r} cx="50" cy="30" rx="13" ry="18" fill={`url(#${g}b)`} {...O} transform={`rotate(${r} 50 48)`} />
        ))}
        <circle cx="50" cy="48" r="11" fill="#ffe14d" {...O} />
        <circle cx="46" cy="44" r="3.5" fill="#fff" opacity=".8" />
      </g>
    </g>
  );
}

function Planet({ g }: { g: string }) {
  const ring = (clip?: string) => (
    <g transform="rotate(-22 50 50)" clipPath={clip}>
      <ellipse cx="50" cy="50" rx="42" ry="13" fill="none" stroke={INK} strokeWidth="10" />
      <ellipse cx="50" cy="50" rx="42" ry="13" fill="none" stroke="#ffd36b" strokeWidth="4.5" />
    </g>
  );
  return (
    <g>
      <clipPath id={`${g}front`}><rect x="0" y="50" width="100" height="50" /></clipPath>
      <g className="ic-twinkle">
        <path d="M18 20 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2z" fill="#fff" />
        <path d="M82 76 l1.5 4.5 4.5 1.5 -4.5 1.5 -1.5 4.5 -1.5 -4.5 -4.5 -1.5 4.5 -1.5z" fill="#fff" />
      </g>
      <g className="ic-orbit">
        {ring()}
        <circle cx="50" cy="50" r="23" fill={`url(#${g}b)`} {...O} />
        <path d="M33 46 a18 18 0 0 1 14 -14" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="4" strokeLinecap="round" />
        {ring(`url(#${g}front)`)}
      </g>
    </g>
  );
}

function Crown({ g }: { g: string }) {
  return (
    <g className="ic-bob">
      <path d="M16 72 L12 30 L33 48 L50 18 L67 48 L88 30 L84 72 Z" fill={`url(#${g}b)`} {...O} />
      <rect x="16" y="70" width="68" height="14" rx="5" fill="#ffb800" {...O} />
      <circle cx="50" cy="56" r="7" fill="#ff4d8d" {...O} />
      <circle cx="30" cy="62" r="5" fill="#40c4ff" {...O} />
      <circle cx="70" cy="62" r="5" fill="#4fe38a" {...O} />
      <path d="M22 40 L24 64" stroke="#fff" strokeOpacity=".7" strokeWidth="3.5" strokeLinecap="round" />
      <rect className="ic-shine" x="-30" y="10" width="16" height="90" fill="#fff" opacity=".45" transform="skewX(-20)" clipPath={`url(#${g}crown)`} />
      <clipPath id={`${g}crown`}><path d="M16 72 L12 30 L33 48 L50 18 L67 48 L88 30 L84 72 Z M16 70 h68 v14 h-68z" /></clipPath>
    </g>
  );
}

const GLYPH: Record<string, { el: (p: { g: string }) => JSX.Element; fill: Grad }> = {
  volt: { el: Bolt, fill: ["#fff7b0", "#ffc21a"] },
  inferno: { el: Flame, fill: ["#ffd23a", "#ff6a1a"] },
  frost: { el: Snow, fill: ["#ffffff", "#9fe8ff"] },
  forest: { el: Bloom, fill: ["#ffc2e0", "#ff6fb0"] },
  cosmos: { el: Planet, fill: ["#ffb3ff", "#c03cff"] },
  king: { el: Crown, fill: ["#fff3a0", "#ffb800"] },
};

/** Full skill badge: glossy tile + animated glyph. */
export function SkillGlyph({ skill, size, still }: { skill: string; size: number; still?: boolean }) {
  const g = "s" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const tile = TILE[skill] ?? TILE.king;
  const gl = GLYPH[skill] ?? GLYPH.king;
  const El = gl.el;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={`skill-svg ${still ? "still" : ""}`} aria-hidden="true">
      <defs>
        <radialGradient id={`${g}t`} cx="50%" cy="40%" r="65%">
          <stop offset="0" stopColor={tile[1]} />
          <stop offset="1" stopColor={tile[0]} />
        </radialGradient>
        <linearGradient id={`${g}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={gl.fill[0]} />
          <stop offset="1" stopColor={gl.fill[1]} />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="94" height="94" rx="26" fill={`url(#${g}t)`} stroke={INK} strokeWidth="5" />
      <path d="M14 34 C14 18 22 12 36 12 H64 C78 12 86 18 86 30 C70 26 32 26 14 34Z" fill="#fff" opacity=".22" />
      <g transform="translate(9 9) scale(.82)"><El g={g} /></g>
      <rect x="3" y="3" width="94" height="94" rx="26" fill="none" stroke="#fff" strokeOpacity=".25" strokeWidth="2" transform="translate(3 3) scale(.94)" />
    </svg>
  );
}

// ------------------------------------------------------------- UI icons
type UiName = "help" | "target" | "duel" | "chat" | "skills" | "arena" | "quests" | "profile" | "fire" | "sun" | "gear" | "flag" | "medal" | "lock" | "trophy";

const UI: Record<UiName, () => JSX.Element> = {
  help: () => (
    <g>
      <circle cx="50" cy="50" r="38" fill="url(#uib)" {...O} />
      <path d="M38 40 a12 12 0 1 1 18 10 c-5 3 -6 5 -6 10" fill="none" stroke={INK} strokeWidth="13" strokeLinecap="round" />
      <path d="M38 40 a12 12 0 1 1 18 10 c-5 3 -6 5 -6 10" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" />
      <circle cx="50" cy="74" r="6" fill="#fff" {...O} />
    </g>
  ),
  target: () => (
    <g>
      <circle cx="50" cy="50" r="38" fill="#fff" {...O} />
      <circle cx="50" cy="50" r="28" fill="#ff4d6d" stroke={INK} strokeWidth="3" />
      <circle cx="50" cy="50" r="18" fill="#fff" stroke={INK} strokeWidth="3" />
      <circle cx="50" cy="50" r="8" fill="#ff4d6d" stroke={INK} strokeWidth="3" />
      <g className="ui-dart"><path d="M52 48 L86 14" stroke={INK} strokeWidth="9" strokeLinecap="round" /><path d="M52 48 L86 14" stroke="#ffd23a" strokeWidth="4.5" strokeLinecap="round" /><path d="M80 10 l10 2 -2 10z" fill="#4fd1ff" {...O} /></g>
    </g>
  ),
  duel: () => (
    <g>
      {[-1, 1].map((d) => (
        <g key={d} transform={`rotate(${d * 45} 50 50)`}>
          <path d="M46 10 h8 v54 h-8z" fill="#e8f2ff" {...O} />
          <path d="M34 64 h32 v7 h-32z" fill="#ffb800" {...O} />
          <path d="M45 71 h10 v16 h-10z" fill="#8a4b20" {...O} />
        </g>
      ))}
    </g>
  ),
  chat: () => (
    <g>
      <path d="M14 22 h72 a8 8 0 0 1 8 8 v34 a8 8 0 0 1 -8 8 H44 L26 88 V72 H14 a8 8 0 0 1 -8 -8 V30 a8 8 0 0 1 8 -8z" fill="url(#uib)" {...O} />
      <g className="ui-dots">{[30, 50, 70].map((x, i) => <circle key={x} cx={x} cy="47" r="6" fill="#fff" style={{ animationDelay: `${i * 0.15}s` }} />)}</g>
    </g>
  ),
  skills: () => <path className="ic-bolt" d="M60 6 L24 54 H45 L36 94 L77 40 H55 L66 6 Z" fill="#ffd23a" {...O} />,
  arena: () => (
    <g>
      <path d="M22 78 L72 18 l10 -6 -6 10 L26 82z" fill="#e8f2ff" {...O} />
      <path d="M78 78 L28 18 l-10 -6 6 10 L74 82z" fill="#e8f2ff" {...O} />
      <circle cx="24" cy="80" r="7" fill="#ffb800" {...O} /><circle cx="76" cy="80" r="7" fill="#ffb800" {...O} />
    </g>
  ),
  quests: () => (
    <g>
      <path d="M24 14 h50 a8 8 0 0 1 8 8 v58 a8 8 0 0 1 -8 8 H26 a8 8 0 0 1 -8 -8 V22z" fill="#fff1d1" {...O} />
      <path d="M32 34 h36 M32 50 h36 M32 66 h22" stroke="#c48a3a" strokeWidth="5" strokeLinecap="round" />
      <path d="M58 60 l7 7 14 -16" fill="none" stroke={INK} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M58 60 l7 7 14 -16" fill="none" stroke="#4fe38a" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  profile: () => (
    <g>
      <circle cx="50" cy="34" r="18" fill="#6fd7ff" {...O} />
      <path d="M16 88 c0 -22 16 -32 34 -32 s34 10 34 32z" fill="#6fd7ff" {...O} />
      <circle cx="44" cy="28" r="5" fill="#fff" opacity=".7" />
    </g>
  ),
  fire: () => (
    <g className="ic-flicker">
      <path d="M50 8 C63 27 80 38 80 61 C80 80 66 92 50 92 C34 92 20 80 20 61 C20 46 29 37 35 29 C35 42 41 48 46 48 C42 33 46 19 50 8Z" fill="#ff7a1a" {...O} />
      <path d="M50 46 C59 56 65 63 65 73 C65 82 58 88 50 88 C42 88 35 82 35 73 C35 65 41 59 46 53 C47 59 50 61 52 61 C50 57 49 51 50 46Z" fill="#ffe14d" />
    </g>
  ),
  sun: () => (
    <g>
      <g className="ic-spin slow">{Array.from({ length: 8 }, (_, i) => <path key={i} d="M50 4 l7 14 h-14z" fill="#ffb800" {...O} transform={`rotate(${i * 45} 50 50)`} />)}</g>
      <circle cx="50" cy="50" r="24" fill="#ffe14d" {...O} />
      <circle cx="42" cy="44" r="6" fill="#fff" opacity=".6" />
    </g>
  ),
  gear: () => (
    <g className="ic-spin slow">
      {Array.from({ length: 8 }, (_, i) => <rect key={i} x="43" y="6" width="14" height="20" rx="3" fill="#fff" {...O} transform={`rotate(${i * 45} 50 50)`} />)}
      <circle cx="50" cy="50" r="28" fill="#fff" {...O} />
      <circle cx="50" cy="50" r="11" fill="#7a5cff" {...O} />
    </g>
  ),
  flag: () => (
    <g>
      <path d="M26 10 v82" stroke={INK} strokeWidth="11" strokeLinecap="round" />
      <path d="M26 10 v82" stroke="#d9ccff" strokeWidth="5" strokeLinecap="round" />
      <path className="ui-wave" d="M30 14 C46 8 58 22 80 14 V52 C58 60 46 46 30 52z" fill="#fff" {...O} />
    </g>
  ),
  medal: () => (
    <g>
      <path d="M30 6 h14 l10 34 h-14z" fill="#ff4d6d" {...O} /><path d="M70 6 h-14 l-10 34 h14z" fill="#40c4ff" {...O} />
      <circle cx="50" cy="64" r="26" fill="#ffd23a" {...O} />
      <path d="M50 48 l5 10 11 1 -8 7 3 11 -11 -6 -11 6 3 -11 -8 -7 11 -1z" fill="#fff3a0" stroke="#c27800" strokeWidth="2.5" strokeLinejoin="round" />
    </g>
  ),
  lock: () => (
    <g>
      <path d="M32 44 v-12 a18 18 0 0 1 36 0 v12" fill="none" stroke={INK} strokeWidth="13" />
      <path d="M32 44 v-12 a18 18 0 0 1 36 0 v12" fill="none" stroke="#cfd6e6" strokeWidth="6" />
      <rect x="20" y="42" width="60" height="46" rx="10" fill="#ffc21a" {...O} />
      <circle cx="50" cy="62" r="6" fill={INK} /><path d="M50 64 v12" stroke={INK} strokeWidth="5" strokeLinecap="round" />
    </g>
  ),
  trophy: () => (
    <g>
      <path d="M28 12 h44 v22 a22 22 0 0 1 -44 0z" fill="#ffd23a" {...O} />
      <path d="M28 18 H14 a14 14 0 0 0 16 20 M72 18 h14 a14 14 0 0 1 -16 20" fill="none" stroke={INK} strokeWidth="6" />
      <path d="M44 54 h12 v14 h-12z" fill="#ffb800" {...O} />
      <path d="M30 70 h40 v16 h-40z" fill="#c27800" {...O} />
      <path d="M36 18 v16" stroke="#fff" strokeOpacity=".7" strokeWidth="4" strokeLinecap="round" />
    </g>
  ),
};

export function UiIcon({ name, size = 28, className }: { name: UiName; size?: number; className?: string }) {
  const Draw = UI[name];
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={`ui-ic ${className ?? ""}`} aria-hidden="true">
      <defs>
        <linearGradient id="uib" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8fe3ff" /><stop offset="1" stopColor="#2f8dff" /></linearGradient>
      </defs>
      <Draw />
    </svg>
  );
}
