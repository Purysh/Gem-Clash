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
type Rig = { w: number; h: number; foot: number; parts: Part[]; hold?: { part: string; name: string; at: number[]; w: number } };
export type PuppetWho = keyof typeof RIG;

const castDone = new Set<string>();
const castWarm = new Map<string, Promise<void>>();
/** Download every picture of a character (parts, faces, held prop), so a puppet never shows up half-assembled. */
export function warmCast(who: PuppetWho): Promise<void> {
  let p = castWarm.get(who);
  if (!p) {
    const rig = RIG[who] as Rig;
    const names = [...rig.parts.map((x) => x.name), ...FACES.filter((f) => f !== "head"), ...(rig.hold ? [rig.hold.name] : [])];
    p = Promise.all([...new Set(names)].map((n) => new Promise<void>((res) => {
      const im = new Image();
      im.onload = im.onerror = () => res();
      im.src = `${BASE}cast2d/${who}/${n}.webp`;
    }))).then(() => void castDone.add(who));
    castWarm.set(who, p);
  }
  return p;
}

/** `talkKey` restarts a short burst of talking (a new line in the bubble); `enter`: "fly" = a bird arrives on an arc flapping, "run" = a walker bounds in from the right edge. */
export function Puppet({ who, size, mood = "idle", talkKey, enter, flip, className }: {
  who: PuppetWho; size: number; mood?: PuppetMood; talkKey?: string | number; enter?: "fly" | "run" | "magic" | "fire"; flip?: boolean; className?: string;
}) {
  const rig = RIG[who] as Rig;
  const [face, setFace] = useState<Face>("head");
  const [burst, setBurst] = useState(false);
  // the character walks on only when all of its pictures are in (its entrance starts at that moment)
  const [ready, setReady] = useState(castDone.has(who));
  useEffect(() => {
    if (castDone.has(who)) return setReady(true);
    let live = true;
    setReady(false);
    void warmCast(who).then(() => live && setReady(true));
    return () => { live = false; };
  }, [who]);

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
  if (!ready) return <div className={`pp ${className ?? ""}`} style={{ width: size, height: rig.h * k }} aria-hidden="true" />;
  return (
    <div className={`pp m-${act} ${enter ? `pp-enter-${enter}` : ""} ${className ?? ""}`} style={{ width: size, height: rig.h * k }} aria-hidden="true">
      <i className="pp-shadow" style={{ top: rig.foot * k - 9 * k, width: 230 * k, height: 34 * k, marginLeft: -115 * k }} />
      {/* "magic" = appears out of a burst of sparkles, "fire" = leaps out of a pillar of flame */}
      {enter === "fire" && (
        <div className="pp-fx fire" style={{ top: rig.foot * k }}>
          <i className="fx-glow" />
          {Array.from({ length: 5 }, (_, i) => <img key={i} className="fx-flame" src={`${BASE}cast2d/zharko/flame.webp`} alt="" style={{ ["--i" as string]: i, ["--x" as string]: `${(i - 2) * 9}%`, ["--s" as string]: i === 2 ? 0.8 : 0.5 + (i % 2) * 0.12 } as CSSProperties} />)}
          {Array.from({ length: 8 }, (_, i) => <i key={i} className="fx-ember" style={{ ["--i" as string]: i, ["--x" as string]: `${((i * 37) % 100) - 50}px` } as CSSProperties} />)}
        </div>
      )}
      {enter === "magic" && (
        <div className="pp-fx magic" style={{ top: rig.h * k * 0.58 }}>
          <i className="fx-glow" /><i className="fx-ring" /><i className="fx-ring r2" />
          {Array.from({ length: 16 }, (_, i) => <i key={i} className="fx-star" style={{ ["--a" as string]: `${i * 22.5 + (i % 2) * 9}deg`, ["--i" as string]: i, ["--d" as string]: `${90 + ((i * 53) % 70)}px` } as CSSProperties} />)}
        </div>
      )}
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
              return (
                <div key={p.name} className={`pp-part pp-${p.role}`} style={st}>
                  <img style={sc} src={src(p.name)} alt="" draggable={false} />
                  {rig.hold?.part === p.name && <img className="pp-hold" style={{ left: rig.hold.at[0], top: rig.hold.at[1], width: rig.hold.w }} src={src(rig.hold.name)} alt="" draggable={false} />}
                </div>
              );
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
