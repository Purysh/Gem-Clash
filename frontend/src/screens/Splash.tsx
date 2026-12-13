// The loading screen: the logo is built on stage, not just shown. A blade flashes across, the letters of GEM
// drop in one by one, CLASH slams up from below, the five fruit jump out and keep a running wave, and a juice
// bar fills with the real loading progress (sign-in, profile, pictures).
import { useEffect, useState, type CSSProperties } from "react";

const BASE = import.meta.env.BASE_URL ?? "/";
const LINES = ["Миємо фрукти…", "Точимо ножі…", "Розкладаємо ятки…", "Кличемо суперників…"];

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className={`lg ${small ? "small" : ""}`} aria-label="GEM CLASH">
      <i className="lg-rays" aria-hidden="true" />
      <div className="lg-w lg-gem" aria-hidden="true">
        {"GEM".split("").map((ch, i) => <b key={i} style={{ ["--i" as string]: i } as CSSProperties}>{ch}</b>)}
      </div>
      <div className="lg-w lg-clash" aria-hidden="true">
        {"CLASH".split("").map((ch, i) => <b key={i} style={{ ["--i" as string]: i } as CSSProperties}>{ch}</b>)}
      </div>
      <i className="lg-slash" aria-hidden="true" />
      <i className="lg-spark s1" aria-hidden="true" />
      <i className="lg-spark s2" aria-hidden="true" />
      <i className="lg-spark s3" aria-hidden="true" />
    </div>
  );
}

/** `progress` 0..1 is the real loading state; at 1 the bar bursts and the screen may leave. */
export function Splash({ progress }: { progress: number }) {
  const [line, setLine] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setLine((l) => (l + 1) % LINES.length), 1100);
    return () => window.clearInterval(t);
  }, []);
  const done = progress >= 1;
  return (
    <div className={`splash ${done ? "done" : ""}`}>
      <div className="sp-bokeh" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <i key={i} style={{ ["--i" as string]: i } as CSSProperties} />)}</div>
      <Logo />
      <div className="sp-fruits" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} style={{ ["--i" as string]: i } as CSSProperties}><img src={`${BASE}fruits/gem_${i}.png`} alt="" /></span>
        ))}
      </div>
      <div className="sp-load" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <div className="sp-track">
          <i className="sp-fill" style={{ width: `${Math.max(6, progress * 100)}%` }}><u /><u /><u /></i>
        </div>
        <div className="sp-line" key={done ? "go" : line}>{done ? "Готово!" : LINES[line]}</div>
      </div>
    </div>
  );
}
