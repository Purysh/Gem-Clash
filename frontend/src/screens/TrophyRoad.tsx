import { useEffect, useRef, useState } from "react";
import { api, type ApiError, type HeroInfo, type RoadReward, type Me, type TrophyRoad as Road } from "../api";
import { SkillIcon } from "../heroes";
import { Ava8, PageTitle, ui } from "./MenuChrome";
import { haptic } from "../telegram";
import { sfx } from "../sound";
import { ERR, RewardChips } from "./RewardChips";

/** League floors, mirroring LEAGUES on the server; shown as gates on the road. */
const LEAGUE_GATES: Record<number, string> = {
  100: "Бронза", 300: "Срібло", 600: "Золото", 1000: "Платина", 1500: "Діамант",
  2100: "Майстер", 2800: "Легенда", 3600: "Чемпіон",
};

function rewardArt(r: RoadReward) {
  return r.hero ? `sk_${r.hero}` : r.title ? "r_medal" : r.crystals ? "r_gems" : "r_coins";
}

/** Row height and stop centres on the 1024 px picture. */
const ROW = 168, CX = { r: 566, l: 458 };

export function TrophyRoad({ me, heroes, onClose, onChanged }: {
  me: Me;
  heroes: HeroInfo[];
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const [road, setRoad] = useState<Road | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [toast, setToast] = useState<{ text: string; reward?: RoadReward } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const load = () => api.trophyRoad().then(setRoad).catch(() => setToast({ text: "Не вдалося завантажити шлях." }));
  useEffect(() => void load(), []);
  // scroll so the next milestone is in view
  useEffect(() => {
    if (!road || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(".pin8");
    el?.scrollIntoView({ block: "center" });
  }, [road === null]); // eslint-disable-line react-hooks/exhaustive-deps

  async function claim(n: number) {
    setBusy(n);
    try {
      const r = await api.claimRoad(n);
      haptic("success");
      sfx.reward();
      setToast({ text: r.granted.hero ? "Новий скіл!" : "Нагороду отримано!", reward: r.granted });
      await Promise.all([load(), onChanged()]);
    } catch (e) {
      haptic("error");
      setToast({ text: ERR[(e as ApiError).code] ?? "Не вдалося отримати нагороду." });
      await load();
    } finally {
      setBusy(null);
      window.setTimeout(() => setToast(null), 2600);
    }
  }

  const heroName = (id: string) => heroes.find((h) => h.id === id)?.ability_name ?? id;
  const nextIdx = road ? road.items.findIndex((i) => !i.reached) : -1;
  const toNext = road && nextIdx >= 0 ? road.items[nextIdx].trophies - road.best : 0;
  const prevT = road && nextIdx > 0 ? road.items[nextIdx - 1].trophies : 0;
  const frac = road && nextIdx >= 0 ? Math.max(0, Math.min(1, (road.best - prevT) / (road.items[nextIdx].trophies - prevT))) : 1;
  const nextPct = Math.max(4, 100 * frac);

  // the road is drawn top down: the highest stop first
  const n = road?.items.length ?? 0;
  const side = (i: number) => (i % 2 ? "l" : "r");
  const cy = (i: number) => (n - 1 - i) * ROW + ROW / 2 + 40;
  const H = n * ROW + 190;
  let d = "";
  for (let i = 0; i < n; i++) {
    const x = CX[side(i)], y = cy(i);
    d += i === 0 ? `M ${x} ${y + ROW * 0.6} L ${x} ${y}` : ` C ${CX[side(i - 1)]} ${cy(i - 1) - ROW * 0.55}, ${x} ${y + ROW * 0.55}, ${x} ${y}`;
  }
  // gold reaches the player's place on the road
  const reached = nextIdx < 0 ? n : nextIdx;
  const goldY = n === 0 ? H : reached === 0 ? cy(0) + ROW * 0.6 * (1 - frac) : nextIdx < 0 ? cy(n - 1) : cy(reached - 1) - ROW * frac * 0.85;
  const pinI = nextIdx < 0 ? n - 1 : nextIdx;

  return (
    <div className="road3 v8 rd8" role="dialog" aria-label="Шлях трофеїв">
      <header className="rd8-top">
        <button className="back" aria-label="Назад" onClick={onClose}><img src={ui("back")} alt="" /></button>
        <PageTitle art="t_road" w={606}>Шлях трофеїв</PageTitle>
        <span className="cups ts" title="Трофеї"><img src={ui("s_trophy")} alt="" />{road?.trophies ?? "…"}</span>
      </header>
      <div className="rd8-list" ref={listRef}>
        {road && (
          <div className="rd8-in" style={{ height: `calc(${H} * var(--u))` }}>
            <svg viewBox={`0 0 1024 ${H}`} preserveAspectRatio="none" aria-hidden="true">
              <defs><clipPath id="rd8gold"><rect x="0" y={goldY} width="1024" height={H} /></clipPath></defs>
              <path d={d} fill="none" stroke="#2a1070" strokeWidth="122" strokeLinecap="round" opacity=".55" transform="translate(0 10)" />
              <path d={d} fill="none" stroke="#9a68ee" strokeWidth="112" strokeLinecap="round" />
              <path d={d} fill="none" stroke="#6a35d0" strokeWidth="94" strokeLinecap="round" />
              <g clipPath="url(#rd8gold)">
                <path d={d} fill="none" stroke="#ff9d00" strokeWidth="112" strokeLinecap="round" />
                <path d={d} fill="none" stroke="#ffd83a" strokeWidth="94" strokeLinecap="round" />
                <path d={d} fill="none" stroke="#fff3a0" strokeWidth="18" strokeLinecap="round" strokeDasharray="6 46" opacity=".8" />
              </g>
            </svg>
            {road.items.map((it, i) => {
              const r = it.reward;
              const state = it.claimed ? "done" : it.reached ? "claim" : "locked";
              return (
                <div key={it.trophies} className={`rn8 ${state} ${side(i)}`} style={{ top: `calc(${cy(i) - ROW / 2} * var(--u))` }}>
                  <div className="stop"><img src={ui("r_cup")} alt="" /><b className="ts">{it.trophies}</b></div>
                  <div className="card">
                    <img className={`art ${r.hero ? "tile" : ""}`} src={ui(rewardArt(r))} alt="" draggable={false} />
                    <div className="tx ts">
                      {r.hero ? <b>Суперудар:<br />{heroName(r.hero)}</b> : r.title ? <b>Титул:<br />{r.title}</b>
                        : <b>{r.crystals ? "Кристали" : "Монети"}<br /><em>×{r.crystals || r.coins}</em></b>}
                      {LEAGUE_GATES[it.trophies] && state === "locked" && <small>Ліга «{LEAGUE_GATES[it.trophies]}»</small>}
                      {state === "done" && <i className="ok8"><img src={ui("done")} alt="" />Отримано</i>}
                      {state === "claim" && <button className="btn8" disabled={busy !== null} onClick={() => claim(it.trophies)}>Забрати</button>}
                    </div>
                    {state === "locked" && <img className="lock" src={ui("r_lock")} alt="" />}
                  </div>
                  {i === pinI && (
                    <div className={`pin8 ${nextIdx < 0 ? "top" : ""}`}>
                      <Ava8 me={me} />
                      <span className="ts">Ти тут • <i>{road.trophies}</i></span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {road && (
        <footer className="rf8 pan8" title="Рахується найбільша кількість трофеїв, поразки нагород не забирають.">
          <img src={ui("f_trophy")} alt="" draggable={false} />
          <div>
            <b className="ts">{nextIdx >= 0 ? <>До наступної нагороди: <i>{toNext}</i> трофеїв</> : "Усі нагороди шляху відкрито!"}</b>
            <span className="bar8"><i style={{ width: `${nextPct}%` }} />{nextIdx >= 0 && <em>{road.best}/{road.items[nextIdx].trophies}</em>}</span>
          </div>
          <img src={ui("f_gift")} alt="" draggable={false} />
        </footer>
      )}
      {toast && (
        <div className="toast road-toast">
          <b>{toast.text}</b>
          {toast.reward?.hero && <SkillIcon skill={toast.reward.hero} size={72} />}
          {toast.reward && <RewardChips r={Object.fromEntries(Object.entries(toast.reward).filter(([k]) => k !== "hero")) as RoadReward} />}
        </div>
      )}
    </div>
  );
}
