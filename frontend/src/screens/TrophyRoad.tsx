import { useEffect, useRef, useState } from "react";
import { UiIcon } from "../icons";
import { api, type ApiError, type HeroInfo, type RoadReward, type Me, type TrophyRoad as Road } from "../api";
import { Avatar, SkillIcon } from "../heroes";
import { PageTitle } from "./MenuChrome";
import { haptic } from "../telegram";
import { sfx } from "../sound";
import { ERR, RewardChips } from "./RewardChips";

/** League floors, mirroring LEAGUES on the server; shown as gates on the road. */
const LEAGUE_GATES: Record<number, string> = {
  100: "Бронза", 300: "Срібло", 600: "Золото", 1000: "Платина", 1500: "Діамант",
  2100: "Майстер", 2800: "Легенда", 3600: "Чемпіон",
};

function RewardIcon({ r }: { r: RoadReward }) {
  if (r.hero) return <SkillIcon skill={r.hero} size={46} />;
  if (r.title) return <span className="rr-ic"><UiIcon name="medal" size={44} /></span>;
  if (r.crystals) return <i className="ic-gem big" />;
  return <i className="ic-coin big" />;
}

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
    const el = listRef.current.querySelector<HTMLElement>(".pin7");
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
  const nextPct = road && nextIdx >= 0 ? Math.max(4, Math.min(100, (100 * (road.best - prevT)) / (road.items[nextIdx].trophies - prevT))) : 100;
  // the player's pin stands right before the next milestone (after the last one when the road is finished)
  const pinAt = road ? (nextIdx >= 0 ? nextIdx : road.items.length) : -1;
  const pin = road && (
    <div className="pin7" key="pin">
      <Avatar url={me.avatar} name={me.first_name} size={46} ring="linear-gradient(180deg,#ffe98a,#ff9d00)" className="round" />
      <span>Ти тут • {road.trophies}</span>
    </div>
  );

  return (
    <div className="road3 v7 road7s" role="dialog" aria-label="Шлях трофеїв">
      <header className="road-top">
        <button className="m5-btn" aria-label="Назад" onClick={onClose}>‹</button>
        <PageTitle>Шлях трофеїв</PageTitle>
        <span className="pb-pill" title="Трофеї"><UiIcon name="trophy" size={20} /> {road?.trophies ?? "…"}</span>
      </header>
      <div className="road-list rl7" ref={listRef}>
        {road?.items.flatMap((it, i) => {
          const r = it.reward;
          const state = it.claimed ? "done" : it.reached ? "claim" : i === nextIdx ? "next" : "locked";
          const node = (
            <div key={it.trophies} className={`rn rn7 ${state} ${i % 2 ? "r" : "l"}`}>
              {LEAGUE_GATES[it.trophies] && <div className="gate7">Ліга «{LEAGUE_GATES[it.trophies]}»</div>}
              <div className="rn7-badge"><UiIcon name="trophy" size={20} /><b>{it.trophies}</b></div>
              <div className="rn7-card gpan">
                <RewardIcon r={r} />
                <div className="rn-text">
                  {r.hero ? <b>Удар «{heroName(r.hero)}»</b> : <RewardChips r={r} />}
                  {state === "done" && <i className="got7">✓ Отримано</i>}
                  {state === "claim" && (
                    <button className="btn7 green" disabled={busy !== null} onClick={() => claim(it.trophies)}>Забрати</button>
                  )}
                </div>
                {(state === "locked" || state === "next") && <span className="lock"><UiIcon name="lock" size={16} /></span>}
              </div>
            </div>
          );
          return i === pinAt ? [pin, node] : [node];
        })}
        {road && pinAt === road.items.length && pin}
      </div>
      {road && (
        <footer className="rfoot7 gpan">
          <UiIcon name="trophy" size={30} />
          <div>
            <b>{nextIdx >= 0 ? <>До наступної нагороди: <i>{toNext}</i> трофеїв</> : "Усі нагороди шляху відкрито!"}</b>
            <span className="bar7"><i style={{ width: `${nextPct}%` }} />{nextIdx >= 0 && <em>{road.best}/{road.items[nextIdx].trophies}</em>}</span>
            <small>Рахується найбільша кількість трофеїв, поразки нагород не забирають.</small>
          </div>
          <span className="gift7" aria-hidden="true" />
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
