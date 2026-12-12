import { useEffect, useState } from "react";
import { api, ApiError, type Progress, type Reward } from "../api";
import { haptic } from "../telegram";
import { sfx } from "../sound";
import { ERR, RewardChips } from "./RewardChips";

function left(ts: number, now: number) {
  const s = Math.max(0, ts - Math.floor(now / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} д ${h} год` : `${h} год ${m} хв`;
}

export function Quests({ progress, onChanged }: { progress: Progress; onChanged: () => Promise<void> }) {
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

  return (
    <div className="tab-page">
      <h1 className="page-title">Завдання</h1>
      <div className="seg">
        <button className={tab === "quests" ? "on" : ""} onClick={() => setTab("quests")}>Завдання</button>
        <button className={tab === "achievements" ? "on" : ""} onClick={() => setTab("achievements")}>Досягнення</button>
      </div>
      {tab === "quests" &&
        groups.map((g) => (
          <section key={g.kind} className="quest-group">
            <div className="row-between"><h3>{g.title}</h3><span className="muted small">оновлення через {left(g.ends, now)}</span></div>
            {progress.quests.filter((q) => q.kind === g.kind).map((q) => {
              const done = q.progress >= q.target;
              return (
                <div key={q.id} className={`quest ${q.claimed ? "claimed" : done ? "done" : ""}`}>
                  <div className="q-main">
                    <div className="q-text">{q.text}{q.pvp_only && <em> PvP</em>}</div>
                    <div className="bar"><div style={{ width: `${(100 * q.progress) / q.target}%` }} /></div>
                    <div className="row-between small"><span className="muted">{q.progress}/{q.target}</span><RewardChips r={q.reward} /></div>
                  </div>
                  {q.claimed ? <span className="q-state">✓</span> : (
                    <button className="btn primary small-btn" disabled={!done || busy !== null}
                      onClick={() => claim(q.id, () => api.claimQuest(q.period, q.id))}>Забрати</button>
                  )}
                </div>
              );
            })}
          </section>
        ))}
      {tab === "achievements" && (
        <section className="quest-group">
          {progress.achievements.map((a) => {
            const done = a.progress >= a.target;
            return (
              <div key={a.id} className={`quest ${a.claimed ? "claimed" : done ? "done" : ""}`}>
                <div className="q-main">
                  <div className="q-text">{a.text}</div>
                  <div className="bar"><div style={{ width: `${(100 * a.progress) / a.target}%` }} /></div>
                  <div className="row-between small"><span className="muted">{a.progress}/{a.target}</span><RewardChips r={a.reward} /></div>
                </div>
                {a.claimed ? <span className="q-state">✓</span> : (
                  <button className="btn primary small-btn" disabled={!done || busy !== null}
                    onClick={() => claim(a.id, () => api.claimAchievement(a.id))}>Забрати</button>
                )}
              </div>
            );
          })}
        </section>
      )}
      {toast && <div className="floating-toast">{toast.text} {toast.reward && <RewardChips r={toast.reward} />}</div>}
    </div>
  );
}

export function claimableCount(p: Progress | null): number {
  if (!p) return 0;
  return p.quests.filter((q) => !q.claimed && q.progress >= q.target).length +
    p.achievements.filter((a) => !a.claimed && a.progress >= a.target).length;
}
