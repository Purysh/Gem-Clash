import { useEffect, useRef, useState } from "react";
import { api, type HeroInfo, type Journey as JourneyData, type Me } from "../api";
import { haptic } from "../telegram";
import { Ava8, PlayerBar, ui } from "./MenuChrome";
import { BOSSES } from "./bosses";
import { Puppet } from "./Puppet";

/** Row height and stop centres on the 1024 px picture (the owner's GPT picture polish/gpt-menu/orig/journey.png). */
const ROW = 250, CX = { r: 690, l: 334 };

/** «Мандрівка»: the player's way through the fair, ten bosses one after another. The server decides which boss
 *  is open (/api/journey); the fight is a training match against the boss's strike. */
export function Journey({ me, heroes, online, onClose, onFight }: {
  me: Me;
  heroes: HeroInfo[];
  online: boolean;
  onClose: () => void;
  onFight: (boss: string, difficulty: string) => void;
}) {
  const [j, setJ] = useState<JourneyData | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => void api.journey().then((d) => { setJ(d); setSel(d.current ?? d.bosses[d.bosses.length - 1].id); }).catch(() => setFailed(true)), []);
  useEffect(() => {
    if (!j || !listRef.current) return;
    listRef.current.querySelector<HTMLElement>(".jn8.open, .jn8.last")?.scrollIntoView({ block: "center" });
  }, [j === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const n = j?.bosses.length ?? 0;
  const side = (i: number) => (i % 2 ? "r" : "l");
  const cy = (i: number) => (n - 1 - i) * ROW + ROW / 2 + 70;
  const H = n * ROW + 110;
  let d = "";
  for (let i = 0; i < n; i++) {
    const x = CX[side(i)], y = cy(i);
    d += i === 0 ? `M ${x} ${y + ROW * 0.5} L ${x} ${y}` : ` C ${CX[side(i - 1)]} ${cy(i - 1) - ROW * 0.55}, ${x} ${y + ROW * 0.55}, ${x} ${y}`;
  }
  const curI = j ? j.bosses.findIndex((b) => b.state === "open") : -1;
  const selI = j ? j.bosses.findIndex((b) => b.id === sel) : -1;
  const cur = j && selI >= 0 ? j.bosses[selI] : null;
  const art = (id: string) => BOSSES.find((b) => b.id === id);
  const strike = (id: string) => heroes.find((h) => h.id === id)?.ability_name ?? "";
  const ring = Math.round(Math.min(window.innerWidth, 520) * 0.2);

  return (
    <div className="road3 v8 rd8 jr8" role="dialog" aria-label="Мандрівка">
      <PlayerBar me={me} />
      <header className="rd8-top">
        <button className="back" aria-label="Назад" onClick={onClose}><img src={ui("back")} alt="" /></button>
        <h1 className="jt8"><img src={ui("laurel")} alt="" /><b><span>Мандрівка</span></b><img className="flip" src={ui("laurel")} alt="" /></h1>
        <span className="cups ts" title="Пройдено босів"><img src={ui("s_star")} alt="" />{j ? `${j.done}/${j.total}` : "…"}</span>
      </header>
      <div className="rd8-list" ref={listRef}>
        {failed && <p className="jr8-fail ts">Не вдалося завантажити мандрівку.</p>}
        {j && (
          <div className="rd8-in" style={{ height: `calc(${H} * var(--u))` }}>
            <svg viewBox={`0 0 1024 ${H}`} preserveAspectRatio="none" aria-hidden="true">
              <path d={d} fill="none" stroke="#1d0a55" strokeWidth="112" strokeLinecap="round" opacity=".5" transform="translate(0 12)" />
              <path d={d} fill="none" stroke="#b98a6a" strokeWidth="100" strokeLinecap="round" />
              <path d={d} fill="none" stroke="#e8c9a2" strokeWidth="80" strokeLinecap="round" />
              <path d={d} fill="none" stroke="#c9a27c" strokeWidth="80" strokeLinecap="butt" strokeDasharray="4 52" opacity=".7" />
            </svg>
            {j.bosses.map((b, i) => {
              const a = art(b.id);
              return (
                <button key={b.id} aria-label={b.name} className={`jn8 ${b.state} ${side(i)} ${b.id === sel ? "sel" : ""} ${curI < 0 && i === n - 1 ? "last" : ""}`}
                  style={{ top: `calc(${cy(i)} * var(--u))` }} onClick={() => { haptic("tap"); setSel(b.id); }}>
                  <span className="medal">{a && <img className="face" src={a.face} alt="" draggable={false} />}</span>
                  <b className="no ts">{i + 1}</b>
                  {b.state === "done" && <span className="stars"><img src={ui("s_star")} alt="" /><img src={ui("s_star")} alt="" /><img src={ui("s_star")} alt="" /></span>}
                  {b.state === "done" && <img className="ok" src={ui("done")} alt="Пройдено" />}
                  {b.state === "locked" && <img className="lock" src={ui("r_lock")} alt="Закрито" />}
                  {i === curI && <span className="pin"><Ava8 me={me} /></span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {j && cur && (
        <footer className="pan8 jf8">
          <div className="fig" key={cur.id}>{art(cur.id) && <Puppet who={art(cur.id)!.puppet} size={ring * 1.5} mood={cur.state === "locked" ? "idle" : "talk"} talkKey={cur.id} />}</div>
          <div className="info">
            <b className="nm ts">{cur.name}</b>
            <span className="rg ts"><img src={ui("laurel")} alt="" />{cur.region}<img className="flip" src={ui("laurel")} alt="" /></span>
            <span className="chip ts"><img className="sk" src={ui(`sk_${cur.hero}`)} alt="" />{strike(cur.hero)}</span>
            {cur.state === "done" ? <span className="chip ts"><img src={ui("done")} alt="" />Пройдено</span>
              : <span className="chip ts"><img src={ui("coin")} alt="монети" />{cur.reward.coins}<img src={ui("gem")} alt="кристали" />{cur.reward.crystals}</span>}
          </div>
          {cur.state === "locked" ? <div className="wait ts"><img src={ui("r_lock")} alt="" />Спершу переможи: {j.bosses[selI - 1].name}</div>
            : <button className="btn8 go" disabled={!online || starting} onClick={() => { haptic("tap"); setStarting(true); onFight(cur.id, cur.difficulty); window.setTimeout(() => setStarting(false), 1500); }}>{cur.state === "done" ? "Ще раз" : "БІЙ!"}</button>}
        </footer>
      )}
    </div>
  );
}
