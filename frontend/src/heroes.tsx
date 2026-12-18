// Original hero emblems (simple vector art made for GEM CLASH).
import { useEffect, useState, type JSX } from "react";
import { SkillGlyph } from "./icons";

export const HERO_THEME: Record<string, { color: string; glow: string; title: string }> = {
  inferno: { color: "#ff6a3d", glow: "#ffb27a", title: "Повелитель жару" },
  frost: { color: "#45d4ff", glow: "#a8e4ff", title: "Варта вічного льоду" },
  volt: { color: "#ffd23a", glow: "#fff3a0", title: "Шторм у пляшці" },
  forest: { color: "#4fe38a", glow: "#b6ffd9", title: "Серце гаю" },
  cosmos: { color: "#c77dff", glow: "#e2c9ff", title: "Мандрівник між світів" },
  king: { color: "#ffd700", glow: "#fff1a8", title: "Володар арени" },
};

const paths: Record<string, JSX.Element> = {
  inferno: <path d="M32 6c4 10 14 14 14 28a14 14 0 0 1-28 0c0-7 4-11 7-14 0 6 3 9 6 9-3-8 1-16 1-23z" />,
  frost: (
    <g strokeWidth="5" strokeLinecap="round" fill="none" stroke="currentColor">
      <path d="M32 8v48M11 20l42 24M11 44l42-24M26 12l6 6 6-6M26 52l6-6 6 6" />
    </g>
  ),
  volt: <path d="M36 4L14 36h14l-4 24 26-36H36z" />,
  forest: <path d="M50 10C24 10 12 24 12 40c0 6 2 10 4 14 2-14 10-24 22-30-10 8-16 18-18 30 22 2 32-14 32-30 0-6-1-10-2-14z" />,
  cosmos: (
    <g>
      <circle cx="32" cy="32" r="13" />
      <ellipse cx="32" cy="32" rx="28" ry="9" fill="none" stroke="currentColor" strokeWidth="4" transform="rotate(-20 32 32)" />
    </g>
  ),
  king: <path d="M8 46l4-28 12 12 8-18 8 18 12-12 4 28zM10 50h44v6H10z" />,
};

export const HERO_ANIMAL: Record<string, string> = {
  volt: "Фенек", inferno: "Червона панда", frost: "Пінгвін", forest: "Жабка", cosmos: "Космокіт", king: "Левеня",
};

const BASE = import.meta.env.BASE_URL ?? "/";
export const heroImg = (hero: string) => `${BASE}heroes/${HERO_THEME[hero] ? hero : "king"}.webp`;
export const heroFace = (hero: string) => `${BASE}heroes/${HERO_THEME[hero] ? hero : "king"}-face.webp`;

/** Full-body 3D hero render. `mood` plays a short reaction animation (keyed by `moodKey`). */
export function HeroArt({ hero, size, flip, mood, moodKey, className }: {
  hero: string; size: number | string; flip?: boolean; mood?: "idle" | "joy" | "hit" | "power" | "sad" | "dance"; moodKey?: number; className?: string;
}) {
  return (
    <div className={`hero-art ${className ?? ""}`} style={{ width: size, height: size }}>
      <div key={moodKey} className={`hero-art-in mood-${mood ?? "idle"}`}>
        <img src={heroImg(hero)} alt="" draggable={false} style={flip ? { transform: "scaleX(-1)" } : undefined} />
      </div>
    </div>
  );
}

/** Hero head in a coloured frame (used where the old vector emblem was). */
export function HeroEmblem({ hero, size = 64 }: { hero: string; size?: number }) {
  const t = HERO_THEME[hero] ?? HERO_THEME.king;
  return (
    <div
      className="emblem"
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 50% 30%, ${t.glow}, ${t.color} 70%)`,
      }}
    >
      <img src={heroFace(hero)} alt="" draggable={false} width={size} height={size} />
    </div>
  );
}

/**
 * Player avatar: Telegram photo or uploaded picture; the first letter of the name when there
 * is none (or the image fails), a robot for bots. `skill` adds the chosen skill as a corner badge.
 */
export function Avatar({ url, name, skill, size, bot, className, ring }: {
  url?: string | null; name: string; skill?: string; size: number; bot?: boolean; className?: string; ring?: string;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  // without a photo a player is shown as the painted boy of the owner's pictures
  const fallback = !bot && (!url || broken);
  const photo = (!!url && !broken) || fallback;
  const letter = bot ? "🤖" : (name || "?").trim().slice(0, 1).toUpperCase();
  return (
    <div className={`pava ${className ?? ""}`} style={{ width: size, height: size, ["--ring" as string]: ring ?? "var(--me)" }}>
      <div className="pava-in">
        {photo ? (
          <img src={fallback ? `${BASE}ui/ava.webp` : url!} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        ) : (
          <span className="pava-letter ol1" style={{ fontSize: size * 0.48 }}>{letter}</span>
        )}
      </div>
      {skill && <SkillIcon skill={skill} size={Math.round(size * 0.46)} className="pava-skill" />}
    </div>
  );
}

/** Skill badge (animated SVG; `locked` greys it out). */
export function SkillIcon({ skill, size, className, locked, still }: { skill: string; size: number; className?: string; locked?: boolean; still?: boolean }) {
  return (
    <div className={`skill-ic ${locked ? "locked" : ""} ${className ?? ""}`} style={{ width: size, height: size }}>
      <SkillGlyph skill={skill} size={size} still={still || locked} />
    </div>
  );
}

/** Short flavour line under each skill. */
export const SKILL_TAG: Record<string, string> = {
  inferno: "Вогонь · вибухи", frost: "Лід · хрест через поле", volt: "Блискавка · списи",
  forest: "Природа · перефарбування", cosmos: "Космос · блискавка", king: "Корона · зайвий хід",
};

/** Kept for places that want the flat elemental symbol (small badges). */
export function ElementIcon({ hero, size = 18 }: { hero: string; size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} fill="#fff" color="#fff" aria-hidden="true">
      {paths[hero]}
    </svg>
  );
}
