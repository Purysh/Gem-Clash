// Looping skill showcase: the big skill icon charges up, fires into a 5x5 mini-board, and the
// effect plays out (fruit split into halves, juice, skill-specific visuals); every loop targets
// a different spot. Pure CSS animation, restarted by key.
import { useEffect, useState, type CSSProperties, type JSX } from "react";
import { SkillGlyph } from "../icons";

const BASE = import.meta.env.BASE_URL ?? "/";
const img = (n: string) => `${BASE}fruits/${n}.png`;
const LOOP_MS = 5600;
const JUICE = ["#ff3b4e", "#ffa21a", "#ffd23a", "#ff5d7a", "#b04dff"];
// fixed, match-free layout (0 apple, 1 pineapple, 2 banana, 3 watermelon, 4 plum)
const GRID = [
  [0, 1, 2, 4, 3],
  [2, 4, 1, 0, 1],
  [1, 3, 4, 2, 0],
  [4, 0, 1, 3, 2],
  [3, 2, 0, 4, 1],
];
type Fx = "hit" | "freeze" | "morph" | "suck" | "";
type Plan = { cell: (r: number, c: number) => Fx; order?: (r: number, c: number) => number; overlay: JSX.Element | null; aim: [number, number] };
const pc = (i: number) => `${i * 20 + 10}%`;
const near = (r: number, c: number, R: number, C: number) => Math.abs(r - R) <= 1 && Math.abs(c - C) <= 1;
const at = (r: number, c: number): CSSProperties => ({ left: pc(c), top: pc(r) });

/** Electric arc along a row or column (jagged polyline that re-draws itself). */
function Arc({ vertical, pos }: { vertical?: boolean; pos: number }) {
  const pts = (seed: number) => Array.from({ length: 11 }, (_, i) => {
    const j = ((i * 37 + seed * 11) % 7) - 3;
    return vertical ? `${pos + j * 1.6},${i * 10}` : `${i * 10},${pos + j * 1.6}`;
  }).join(" ");
  return (
    <svg className={`sd-arc ${vertical ? "v" : "h"}`} viewBox="0 0 100 100" preserveAspectRatio="none">
      <polyline className="a1" points={pts(1)} />
      <polyline className="a2" points={pts(4)} />
      <polyline className="core" points={pts(1)} />
    </svg>
  );
}

/** The Core: a golden pulsing star-stone with juice drops on orbit. */
function Core({ style }: { style?: CSSProperties }) {
  return (
    <div className="sd-core" style={style}>
      <svg viewBox="0 0 100 100">
        <defs>
          <radialGradient id="sdcore" cx="38%" cy="32%" r="70%"><stop offset="0" stopColor="#fff7c2" /><stop offset=".45" stopColor="#ffb21a" /><stop offset="1" stopColor="#d2462a" /></radialGradient>
        </defs>
        <g className="orbit">{[0, 72, 144, 216, 288].map((a) => <circle key={a} cx="50" cy="10" r="7" fill="#ff5da2" stroke="#1b0a3d" strokeWidth="3" transform={`rotate(${a} 50 50)`} />)}</g>
        <g className="heart">
          <circle cx="50" cy="50" r="25" fill="url(#sdcore)" stroke="#1b0a3d" strokeWidth="4" />
          <path d="M50 30 L56 44 L70 50 L56 56 L50 70 L44 56 L30 50 L44 44Z" fill="#fff4b0" opacity=".9" />
          <circle cx="50" cy="50" r="5" fill="#fff" />
          <path d="M37 38 C40 33 45 31 50 31" stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" opacity=".85" />
        </g>
      </svg>
    </div>
  );
}

const VARIANTS: Record<string, (v: number) => Plan> = {
  volt: (v) => {
    const [R, C] = [[1, 3], [3, 1], [0, 2], [4, 4], [2, 0]][v % 5];
    const l1: [number, number] = [R, (C + 2) % 5], l2: [number, number] = [(R + 3) % 5, C];
    return {
      aim: l1, cell: (r, c) => (r === R || c === C ? "hit" : ""),
      order: (r, c) => (r === R ? Math.abs(c - l1[1]) : Math.abs(r - l2[0])) * 0.05,
      overlay: (
        <>
          <img className="sd-lance h" src={img(`lance_${GRID[l1[0]][l1[1]]}`)} style={at(...l1)} alt="" />
          <img className="sd-lance v" src={img(`lance_${GRID[l2[0]][l2[1]]}`)} style={at(...l2)} alt="" />
          <Arc pos={R * 20 + 10} />
          <Arc vertical pos={C * 20 + 10} />
          <i className="sd-flash" />
        </>
      ),
    };
  },
  inferno: (v) => {
    const [R, C] = [[2, 2], [1, 3], [3, 1]][v % 3];
    const [dr, dc] = [[0, 4], [4, 0], [0, 0]][v % 3];
    return {
      aim: [R, C], cell: (r, c) => (near(r, c, R, C) ? "hit" : ""),
      order: (r, c) => (Math.abs(r - R) + Math.abs(c - C)) * 0.06,
      overlay: (
        <>
          <img className="sd-vortex" src={img(`vortex_${GRID[R][C]}`)} style={at(R, C)} alt="" />
          <i className="sd-fire" style={at(R, C)} />
          <i className="sd-ring fire" style={at(R, C)} />
          {Array.from({ length: 10 }, (_, i) => <i key={i} className="sd-ember" style={{ ...at(R, C), ["--a" as string]: `${i * 36}deg`, animationDelay: `${2.15 + (i % 3) * 0.05}s` }} />)}
          <img className="sd-drop" src={img(`vortex_${GRID[dr][dc]}`)} style={at(dr, dc)} alt="" />
        </>
      ),
    };
  },
  frost: (v) => {
    const [R, C] = [[2, 1], [1, 3], [3, 2]][v % 3];
    return {
      aim: [R, C], cell: (r, c) => (r === R || c === C ? "freeze" : ""),
      order: (r, c) => (Math.abs(r - R) + Math.abs(c - C)) * 0.07,
      overlay: (
        <>
          <i className="sd-frost-burst" style={at(R, C)} />
          {Array.from({ length: 12 }, (_, i) => <i key={i} className="sd-shard" style={{ ...at(i < 6 ? R : (i * 7) % 5, i < 6 ? (i * 3) % 5 : C), ["--a" as string]: `${i * 53}deg` }} />)}
        </>
      ),
    };
  },
  forest: (v) => {
    const sets = [["0,0", "0,3", "1,1", "2,4", "3,0", "3,2", "4,3"], ["0,1", "1,3", "2,0", "2,2", "3,4", "4,1", "4,4"], ["0,4", "1,0", "1,2", "2,3", "3,1", "4,0", "4,2"]];
    const s = new Set(sets[v % 3]);
    return {
      aim: [2, 2], cell: (r, c) => (s.has(`${r},${c}`) && GRID[r][c] !== 3 ? "morph" : ""),
      order: (r, c) => (Math.abs(r - 2) + Math.abs(c - 2)) * 0.08,
      overlay: (
        <>
          <i className="sd-bloom-wave" style={at(2, 2)} />
          {[...s].map((k) => { const [r, c] = k.split(",").map(Number); return <i key={k} className="sd-leaf" style={{ ...at(r, c), animationDelay: `${2.2 + (Math.abs(r - 2) + Math.abs(c - 2)) * 0.08}s` }} />; })}
        </>
      ),
    };
  },
  cosmos: (v) => {
    const color = [4, 1, 2][v % 3];
    const [R, C] = [[2, 2], [1, 2], [3, 2]][v % 3];
    const targets: [number, number][] = [];
    GRID.forEach((row, r) => row.forEach((f, c) => f === color && !(r === R && c === C) && targets.push([r, c])));
    return {
      aim: [R, C], cell: (r, c) => (r === R && c === C ? "hit" : GRID[r][c] === color ? "suck" : ""),
      order: (r, c) => (Math.abs(r - R) + Math.abs(c - C)) * 0.05,
      overlay: (
        <>
          <i className="sd-swirl" style={at(R, C)} />
          <svg className="sd-beams" viewBox="0 0 100 100" preserveAspectRatio="none">
            {targets.map(([r, c], i) => <line key={i} x1={C * 20 + 10} y1={R * 20 + 10} x2={c * 20 + 10} y2={r * 20 + 10} style={{ animationDelay: `${2.8 + i * 0.04}s` }} />)}
          </svg>
          <Core style={at(R, C)} />
          <i className="sd-ring cosmic" style={at(R, C)} />
        </>
      ),
    };
  },
  king: (v) => {
    const [R, C] = [[2, 2], [1, 1], [3, 3]][v % 3];
    return {
      aim: [R, C], cell: (r, c) => (near(r, c, R, C) ? "hit" : ""),
      order: (r, c) => (Math.abs(r - R) + Math.abs(c - C)) * 0.06,
      overlay: (
        <>
          <span className="sd-crown" style={at(R, C)}><SkillGlyph skill="king" size={46} still /></span>
          <i className="sd-ring gold" style={at(R, C)} />
          {Array.from({ length: 8 }, (_, i) => <i key={i} className="sd-coin" style={{ ...at(R, C), ["--a" as string]: `${i * 45}deg` }} />)}
          <b className="sd-plus ol1">+1 хід</b>
        </>
      ),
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
          const delay = 2.1 + (plan.order?.(r, c) ?? 0);
          const d: CSSProperties = { animationDelay: `${delay}s` };
          // frozen fruit holds as ice for a moment, then shatters
          const d2: CSSProperties = { animationDelay: `${delay + (fx === "freeze" ? 0.85 : 0)}s` };
          const cellStyle = { ["--j" as string]: JUICE[f], ["--dx" as string]: `${(ac - c) * 100}%`, ["--dy" as string]: `${(ar - r) * 100}%` } as CSSProperties;
          return (
            <div key={`${r}-${c}`} className={`sd-cell ${(r + c) % 2 ? "b" : "a"}`} style={cellStyle}>
              <img className={`sd-f ${fx}`} style={d} src={img(`gem_${f}`)} alt="" />
              {(fx === "hit" || fx === "freeze") && (
                <>
                  <i className="sd-splash" style={d2} />
                  <img className="sd-half l" style={d2} src={img(`half_l_${f}`)} alt="" />
                  <img className="sd-half r" style={d2} src={img(`half_r_${f}`)} alt="" />
                </>
              )}
              {fx === "freeze" && <i className="sd-icecube" style={d} />}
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
