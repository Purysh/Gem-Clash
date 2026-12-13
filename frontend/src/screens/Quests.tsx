import { useEffect, useState } from "react";
import { api, ApiError, type Me, type Progress, type Reward } from "../api";
import { UiIcon } from "../icons";
import { fruitUrl } from "../game/fruitSprites";
import { PageTitle, PlayerBar } from "./MenuChrome";
import { haptic } from "../telegram";
import { sfx } from "../sound";
import { ERR, RewardChips } from "./RewardChips";

function left(ts: number, now: number) {
  const s = Math.max(0, ts - Math.floor(now / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} д ${h} год` : `${h} год ${m} хв`;
}

export function Quests({ me, progress, onChanged }: { me: Me; progress: Progress; onChanged: () => Promise<void> }) {
  const [tab, setTab] = useState<"quests" | "achievements">("quests");
  const [toast, setToast] = useState<{ text: string; reward?: Reward } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  async function claim(key: string, fn: () => Promise<{ granted: Reward }>) {
    setBusy(key);
    try {
      const r = await fn();
      haptic("success");
      sfx.reward();
      setToast({ text: "Нагороду отримано!", reward: r.granted });
      await onChanged();
    } catch (e) {
      haptic("error");
      setToast({ text: ERR[(e as ApiError).code] ?? "Не вдалося отримати нагороду." });
      await onChanged();
    } finally {
      setBusy(null);
      window.setTimeout(() => setToast(null), 2500);
    }
  }

  const groups = [
    { kind: "daily", title: "Щоденні", ends: progress.period_ends.daily },
    { kind: "weekly", title: "Щотижневі", ends: progress.period_ends.weekly },
  ] as const;

  const row = (key: string, text: string, prog: number, target: number, claimed: boolean, reward: Reward, pvp: boolean, fn: () => Promise<{ granted: Reward }>) => {
    const done = prog >= target;
    return (
      <div key={key} className={`quest q7 ${claimed ? "claimed" : done ? "done" : ""}`}>
        <span className="q7-ic"><QuestIcon text={text} /></span>
        <div className="q-main">
          <div className="q-text">{text}{pvp && <em> PvP</em>}</div>
          <div className="bar7"><i style={{ width: `${Math.min(100, (100 * prog) / target)}%` }} /><em>{Math.min(prog, target)}/{target}</em></div>
        </div>
        <div className="q7-rew"><RewardChips r={reward} /></div>
        {claimed ? <span className="q7-got">✓</span> : done ? (
          <button className="btn7 green" disabled={busy !== null} onClick={() => claim(key, fn)}>Забрати</button>
        ) : null}
      </div>
    );
  };

  return (
    <div className="tab-page v7">
      <PlayerBar me={me} />
      <PageTitle>Завдання</PageTitle>
      <div className="seg seg7">
        <button className={tab === "quests" ? "on" : ""} onClick={() => setTab("quests")}>Завдання</button>
        <button className={tab === "achievements" ? "on" : ""} onClick={() => setTab("achievements")}>Досягнення</button>
      </div>
      {tab === "quests" &&
        groups.map((g) => (
          <section key={g.kind} className="quest-group qg7">
            <div className="qhead7"><b>{g.title}</b> • оновлення через <i>{left(g.ends, now)}</i></div>
            {progress.quests.filter((q) => q.kind === g.kind).map((q) =>
              row(q.id, q.text, q.progress, q.target, q.claimed, q.reward, q.pvp_only, () => api.claimQuest(q.period, q.id)))}
          </section>
        ))}
      {tab === "achievements" && (
        <section className="quest-group qg7">
          {progress.achievements.map((a) => row(a.id, a.text, a.progress, a.target, a.claimed, a.reward, false, () => api.claimAchievement(a.id)))}
        </section>
      )}
      {toast && <div className="floating-toast">{toast.text} {toast.reward && <RewardChips r={toast.reward} />}</div>}
    </div>
  );
}

/** A picture for a task, guessed from its wording (the server sends text only). */
function QuestIcon({ text }: { text: string }) {
  const t = text.toLowerCase();
  const fruit = ["яблу", "ананас", "банан", "кавун", "слив"].findIndex((f) => t.includes(f));
  if (fruit >= 0) return <img src={fruitUrl(`gem_${fruit}`)} alt="" draggable={false} />;
  if (/бомб/.test(t)) return <img src={fruitUrl("bomb3_0")} alt="" draggable={false} />;
  if (/ніж|кинжал|спец/.test(t)) return <img src={fruitUrl("knife_0")} alt="" draggable={false} />;
  if (/блискав/.test(t)) return <img src={fruitUrl("core3")} alt="" draggable={false} />;
  const name = /вигра|перемо|троф/.test(t) ? "trophy" : /удар|скіл|здібн/.test(t) ? "skills" : /рейтинг|pvp|дуел/.test(t) ? "duel" : /сері/.test(t) ? "fire" : "target";
  return <UiIcon name={name} size={34} />;
}

export function claimableCount(p: Progress | null): number {
  if (!p) return 0;
  return p.quests.filter((q) => !q.claimed && q.progress >= q.target).length +
    p.achievements.filter((a) => !a.claimed && a.progress >= a.target).length;
}
