// Looping 5x5 mini-board that shows what a skill does (tutorial / skills tab). Pure CSS animation.
import type { JSX } from "react";
import { SkillGlyph } from "../icons";

const BASE = import.meta.env.BASE_URL ?? "/";
const img = (n: string) => `${BASE}fruits/${n}.png`;
// fixed, match-free layout (0 apple, 1 blueberry, 2 lemon, 3 watermelon, 4 plum)
const GRID = [
  [0, 1, 2, 4, 3],
  [2, 4, 1, 0, 1],
  [1, 3, 4, 2, 0],
  [4, 0, 1, 3, 2],
  [3, 2, 0, 4, 1],
];

type Fx = "hit" | "freeze" | "morph" | "suck" | "";
type Plan = { cell: (r: number, c: number) => Fx; overlay: JSX.Element | null };

const near = (r: number, c: number, R: number, C: number) => Math.abs(r - R) <= 1 && Math.abs(c - C) <= 1;
const BLOOM = new Set(["0,0", "0,3", "1,1", "2,4", "3,0", "3,2", "4,3"]);

const PLANS: Record<string, Plan> = {
  volt: {
    cell: (r, c) => (r === 1 || c === 3 ? "hit" : ""),
    overlay: <><i className="sd-streak row" style={{ top: "30%" }} /><i className="sd-streak col" style={{ left: "70%" }} /></>,
  },
  inferno: {
    cell: (r, c) => (near(r, c, 2, 2) ? "hit" : ""),
    overlay: <><i className="sd-ring" style={{ left: "50%", top: "50%" }} /><img className="sd-drop" src={img("vortex_0")} style={{ left: "90%", top: "10%" }} alt="" /></>,
  },
  frost: {
    cell: (r, c) => (r === 2 || c === 1 ? "freeze" : ""),
    overlay: <><i className="sd-ice row" style={{ top: "50%" }} /><i className="sd-ice col" style={{ left: "30%" }} /></>,
  },
  forest: {
    cell: (r, c) => (BLOOM.has(`${r},${c}`) ? "morph" : ""),
    overlay: <i className="sd-petals" />,
  },
  cosmos: {
    cell: (r, c) => (GRID[r][c] === 4 ? "suck" : ""),
    overlay: <i className="sd-orb" style={{ left: "50%", top: "50%" }} />,
  },
  king: {
    cell: (r, c) => (near(r, c, 2, 2) ? "hit" : ""),
    overlay: <><span className="sd-crown"><SkillGlyph skill="king" size={44} still /></span><i className="sd-ring" style={{ left: "50%", top: "50%" }} /><b className="sd-plus ol1">+1</b></>,
  },
};

export function SkillDemo({ skill, size = 230 }: { skill: string; size?: number }) {
  const plan = PLANS[skill] ?? PLANS.volt;
  return (
    <div className={`skill-demo sd-${skill}`} style={{ width: size, height: size }} aria-hidden="true">
      <div className="sd-grid">
        {GRID.map((row, r) => row.map((f, c) => {
          const fx = plan.cell(r, c);
          const d = { animationDelay: `${(r + c) * 0.03}s` };
          return (
            <div key={`${r}-${c}`} className={`sd-cell ${(r + c) % 2 ? "b" : "a"}`}>
              <img className={`sd-f ${fx}`} style={fx === "suck" ? { ...d, ["--dx" as string]: `${(2 - c) * 100}%`, ["--dy" as string]: `${(2 - r) * 100}%` } : d} src={img(`gem_${f}`)} alt="" />
              {fx === "morph" && <img className="sd-f morph-to" style={d} src={img("gem_3")} alt="" />}
            </div>
          );
        }))}
      </div>
      <div className="sd-fx">{plan.overlay}</div>
      <div className="sd-badge"><SkillGlyph skill={skill} size={52} /></div>
    </div>
  );
}
