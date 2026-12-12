import { useEffect, useRef, useState } from "react";
import { UiIcon } from "../icons";
import { api, type ApiError, type HeroInfo, type RoadReward, type TrophyRoad as Road } from "../api";
import { SkillIcon } from "../heroes";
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

export function TrophyRoad({ heroes, onClose, onChanged }: {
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
    const el = listRef.current.querySelector<HTMLElement>(".rn.claim, .rn.next");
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

  return (
    <div className="road3" role="dialog" aria-label="Шлях трофеїв">
      <header className="road-top">
        <button className="icon-btn" aria-label="Назад" onClick={onClose}>‹</button>
        <h2 className="ol">Шлях трофеїв</h2>
        <span className="pill3 ol1" title="Трофеї"><UiIcon name="trophy" size={20} /> {road?.trophies ?? "…"}</span>
      </header>
      <p className="road-hint ol1">Нагороди відкриваються за найбільшу кількість трофеїв, тож поразки їх не забирають.</p>
      <div className="road-list" ref={listRef}>
        {road?.items.map((it, i) => {
          const r = it.reward;
          const state = it.claimed ? "done" : it.reached ? "claim" : i === nextIdx ? "next" : "locked";
          const prev = i === 0 ? 0 : road.items[i - 1].trophies;
          const fill = it.reached ? 100 : i === nextIdx ? Math.max(0, Math.min(100, (100 * (road.best - prev)) / (it.trophies - prev))) : 0;
          return (
            <div key={it.trophies} className={`rn ${state}`}>
              {LEAGUE_GATES[it.trophies] && <div className="gate ol1">Ліга «{LEAGUE_GATES[it.trophies]}»</div>}
              <div className="rn-row">
                <div className="track"><i style={{ height: `${fill}%` }} /></div>
                <div className="rn-badge ol1">{it.trophies}</div>
                <div className="rn-card panel3">
                  <RewardIcon r={r} />
                  <div className="rn-text">
                    {r.hero ? (
                      <b className="ol1">Скіл «{heroName(r.hero)}»</b>
                    ) : (
                      <RewardChips r={r} />
                    )}
                    {r.hero && <small className="muted">або кристали, якщо вже є</small>}
                  </div>
                  {state === "done" && <span className="q-state">✓</span>}
                  {state === "claim" && (
                    <button className="btn primary small" disabled={busy !== null} onClick={() => claim(it.trophies)}>Забрати</button>
                  )}
                  {(state === "locked" || state === "next") && <span className="lock"><UiIcon name="lock" size={26} /></span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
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
