// Looping skill showcase: the big skill icon charges up, fires into a 5x5 mini-board, and the
// effect plays out; every loop targets a different spot. Pure CSS animation, restarted by key.
import { useEffect, useState, type CSSProperties, type JSX } from "react";
import { SkillGlyph } from "../icons";

const BASE = import.meta.env.BASE_URL ?? "/";
const img = (n: string) => `${BASE}fruits/${n}.png`;
const LOOP_MS = 5200;
// fixed, match-free layout (0 apple, 1 blueberry, 2 lemon, 3 watermelon, 4 plum)
const GRID = [
  [0, 1, 2, 4, 3],
  [2, 4, 1, 0, 1],
  [1, 3, 4, 2, 0],
  [4, 0, 1, 3, 2],
  [3, 2, 0, 4, 1],
];
type Fx = "hit" | "freeze" | "morph" | "suck" | "";
type Plan = { cell: (r: number, c: number) => Fx; overlay: JSX.Element | null; aim: [number, number] };
const pc = (i: number) => `${i * 20 + 10}%`;
const near = (r: number, c: number, R: number, C: number) => Math.abs(r - R) <= 1 && Math.abs(c - C) <= 1;

const VARIANTS: Record<string, (v: number) => Plan> = {
  volt: (v) => {
    const [R, C] = [[1, 3], [3, 1], [0, 2], [4, 4], [2, 0]][v % 5];
    return {
      aim: [R, C], cell: (r, c) => (r === R || c === C ? "hit" : ""),
      overlay: <><i className="sd-streak row" style={{ top: pc(R) }} /><i className="sd-streak col" style={{ left: pc(C) }} /></>,
    };
  },
  inferno: (v) => {
    const [R, C] = [[2, 2], [1, 3], [3, 1]][v % 3];
    const [dr, dc] = [[0, 4], [4, 0], [0, 0]][v % 3];
    return {
      aim: [R, C], cell: (r, c) => (near(r, c, R, C) ? "hit" : ""),
      overlay: <><i className="sd-ring" style={{ left: pc(C), top: pc(R) }} /><img className="sd-drop" src={img("vortex_0")} style={{ left: pc(dc), top: pc(dr) }} alt="" /></>,
    };
  },
  frost: (v) => {
    const [R, C] = [[2, 1], [1, 3], [3, 2]][v % 3];
    return {
      aim: [R, C], cell: (r, c) => (r === R || c === C ? "freeze" : ""),
      overlay: <><i className="sd-ice row" style={{ top: pc(R) }} /><i className="sd-ice col" style={{ left: pc(C) }} /></>,
    };
  },
  forest: (v) => {
    const sets = [["0,0", "0,3", "1,1", "2,4", "3,0", "3,2", "4,3"], ["0,1", "1,3", "2,0", "2,2", "3,4", "4,1", "4,4"], ["0,4", "1,0", "1,2", "2,3", "3,1", "4,0", "4,2"]];
    const s = new Set(sets[v % 3]);
    return { aim: [2, 2], cell: (r, c) => (s.has(`${r},${c}`) && GRID[r][c] !== 3 ? "morph" : ""), overlay: <i className="sd-petals" /> };
  },
  cosmos: (v) => {
    const color = [4, 1, 2][v % 3];
    return { aim: [2, 2], cell: (r, c) => (GRID[r][c] === color ? "suck" : ""), overlay: <i className="sd-orb" style={{ left: "50%", top: "50%" }} /> };
  },
  king: (v) => {
    const [R, C] = [[2, 2], [1, 1], [3, 3]][v % 3];
    return {
      aim: [R, C], cell: (r, c) => (near(r, c, R, C) ? "hit" : ""),
      overlay: <><i className="sd-ring gold" style={{ left: pc(C), top: pc(R) }} /><b className="sd-plus ol1">+1 хід</b></>,
    };
  },
};

export function SkillDemo({ skill, size = 230 }: { skill: string; size?: number }) {
  const [cycle, setCycle] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setCycle((c) => c + 1), LOOP_MS);
    return () => window.clearInterval(t);
  }, []);
  const plan = (VARIANTS[skill] ?? VARIANTS.volt)(cycle);
  const [ar, ac] = plan.aim;
  const fly = { ["--tx" as string]: `${(ac - 2) * 36}%`, ["--ty" as string]: `${(ar - 2) * 36}%` } as CSSProperties;
  return (
    <div key={cycle} className={`skill-demo sd-${skill}`} style={{ width: size, height: size }} aria-hidden="true">
      <div className="sd-grid">
        {GRID.map((row, r) => row.map((f, c) => {
          const fx = plan.cell(r, c);
          const d: CSSProperties = { animationDelay: `${2 + (r + c) * 0.03}s` };
          if (fx === "suck") Object.assign(d, { ["--dx"]: `${(2 - c) * 100}%`, ["--dy"]: `${(2 - r) * 100}%` });
          return (
            <div key={`${r}-${c}`} className={`sd-cell ${(r + c) % 2 ? "b" : "a"}`}>
              <img className={`sd-f ${fx}`} style={d} src={img(`gem_${f}`)} alt="" />
              {fx === "morph" && <img className="sd-f morph-to" style={d} src={img("gem_3")} alt="" />}
            </div>
          );
        }))}
      </div>
      <div className="sd-fx">{plan.overlay}</div>
      <div className="sd-intro"><div className="sd-big" style={fly}><SkillGlyph skill={skill} size={Math.round(size * 0.56)} /></div></div>
    </div>
  );
}
