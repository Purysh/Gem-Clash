// A painted cast character as a cutout puppet: tail, two limbs, body and a head with swappable faces
// (the owner's painted part sheets, cut by scripts/cast2d). Joints come from castRig.json; the moves are CSS
// (theme.css "puppet"), the face is driven here: blinking when calm, beak/mouth flapping while talking.
import { useEffect, useState, type CSSProperties } from "react";
import RIG from "./castRig.json";

const BASE = import.meta.env.BASE_URL ?? "/";
export type PuppetMood = "idle" | "talk" | "cheer" | "sad" | "wow" | "point";
type Face = "head" | "blink" | "talk" | "laugh" | "wow" | "sad";
const FACES: Face[] = ["head", "blink", "talk", "laugh", "wow", "sad"];
type Part = { name: string; role: string; pivot: number[]; at: number[]; rot: number; scale: number };
type Rig = { w: number; h: number; foot: number; parts: Part[] };
export type PuppetWho = keyof typeof RIG;

/** `talkKey` restarts a short burst of talking (a new line in the bubble); `enter`: "fly" = a bird arrives on an arc flapping, "run" = a walker bounds in from the right edge. */
export function Puppet({ who, size, mood = "idle", talkKey, enter, flip, className }: {
  who: PuppetWho; size: number; mood?: PuppetMood; talkKey?: string | number; enter?: "fly" | "run"; flip?: boolean; className?: string;
}) {
  const rig = RIG[who] as Rig;
  const [face, setFace] = useState<Face>("head");
  const [burst, setBurst] = useState(false);

  // a new line: talk for a moment, then settle into the mood
  useEffect(() => {
    if (talkKey === undefined) return;
    setBurst(true);
    const t = window.setTimeout(() => setBurst(false), 1900);
    return () => window.clearTimeout(t);
  }, [talkKey]);

  const act: PuppetMood = burst && (mood === "idle" || mood === "point") ? "talk" : mood;
  const talking = act === "talk" || (burst && mood !== "sad");

  useEffect(() => {
    const rest: Face = act === "cheer" ? "laugh" : act === "sad" ? "sad" : act === "wow" ? "wow" : "head";
    setFace(rest);
    let t = 0;
    if (talking) {
      let open = false;
      const tick = () => {
        open = !open;
        setFace(open ? "talk" : rest);
        t = window.setTimeout(tick, open ? 110 + Math.random() * 90 : 70 + Math.random() * 110);
      };
      t = window.setTimeout(tick, 60);
    } else if (rest === "head") {
      const blink = () => {
        setFace("blink");
        t = window.setTimeout(() => {
          setFace("head");
          t = window.setTimeout(blink, 2200 + Math.random() * 2400);
        }, 120);
      };
      t = window.setTimeout(blink, 900 + Math.random() * 1800);
    }
    return () => window.clearTimeout(t);
  }, [act, talking]);

  const k = size / rig.w;
  return (
    <div className={`pp m-${act} ${enter ? `pp-enter-${enter}` : ""} ${className ?? ""}`} style={{ width: size, height: rig.h * k }} aria-hidden="true">
      <i className="pp-shadow" style={{ top: rig.foot * k - 9 * k, width: 230 * k, height: 34 * k, marginLeft: -115 * k }} />
      <div className="pp-rig" style={{ width: rig.w, height: rig.h, transform: `scale(${flip ? -k : k}, ${k})`, transformOrigin: flip ? "50% 0" : "0 0", left: flip ? (size - rig.w) / 2 : 0 }}>
        <div className="pp-all" style={{ transformOrigin: `50% ${rig.foot}px` }}>
          {rig.parts.map((p) => {
            const st = {
              left: p.at[0] - p.pivot[0] * p.scale, top: p.at[1] - p.pivot[1] * p.scale,
              transformOrigin: `${p.pivot[0] * p.scale}px ${p.pivot[1] * p.scale}px`,
              ["--r" as string]: `${p.rot}deg`, ["--d" as string]: p.role === "limbR" ? -1 : 1,
            } as CSSProperties;
            const src = (n: string) => `${BASE}cast2d/${who}/${n}.webp`;
            const sc: CSSProperties = { position: "absolute", left: 0, top: 0, transform: `scale(${p.scale})`, transformOrigin: "0 0" };
            if (p.role !== "head")
              return <div key={p.name} className={`pp-part pp-${p.role}`} style={st}><img style={sc} src={src(p.name)} alt="" draggable={false} /></div>;
            return (
              <div key="head" className="pp-part pp-head" style={st}>
                {FACES.map((f) => <img key={f} src={src(f)} alt="" draggable={false} style={{ ...sc, opacity: f === face ? 1 : 0 }} />)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
