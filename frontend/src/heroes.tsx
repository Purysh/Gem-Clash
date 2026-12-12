// Original hero emblems (simple vector art made for MATCH ARENA).
import type { JSX } from "react";

export const HERO_THEME: Record<string, { color: string; glow: string; title: string }> = {
  inferno: { color: "#ff4d6d", glow: "#ff9a5c", title: "Повелитель жару" },
  frost: { color: "#38b6ff", glow: "#a8e4ff", title: "Варта вічного льоду" },
  volt: { color: "#ffc93c", glow: "#fff3a0", title: "Шторм у пляшці" },
  forest: { color: "#2ee59d", glow: "#b6ffd9", title: "Серце гаю" },
  cosmos: { color: "#b57cff", glow: "#e2c9ff", title: "Мандрівник між зірок" },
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

export function HeroEmblem({ hero, size = 64 }: { hero: string; size?: number }) {
  const t = HERO_THEME[hero] ?? HERO_THEME.king;
  return (
    <div
      className="emblem"
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 35% 30%, ${t.glow}, ${t.color} 55%, #1a0f35 100%)`,
        boxShadow: `0 0 ${size / 4}px ${t.color}88`,
      }}
    >
      <svg viewBox="0 0 64 64" width={size * 0.62} height={size * 0.62} fill="#fff" color="#fff">
        {paths[hero]}
      </svg>
    </div>
  );
}
