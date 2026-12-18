import { useEffect, useState } from "react";
import { api, ApiError, type Me, type Progress, type Reward } from "../api";
import { fruitUrl } from "../game/fruitSprites";
import { PageTitle, PlayerBar, ui } from "./MenuChrome";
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
      <div key={key} className={`q8 pan8 ${claimed ? "claimed" : done ? "done" : ""}`}>
        <span className="ic"><QuestIcon text={text} /></span>
        <div className="main">
          <b className="ts">{text}{pvp && <em> PvP</em>}</b>
          <span className={`bar8 ${done ? "green" : ""}`}><i style={{ width: `${Math.min(100, (100 * prog) / target)}%` }} /><em>{Math.min(prog, target)}/{target}</em></span>
        </div>
        <div className="rew"><Reward8 r={reward} /></div>
        {claimed ? <span className="got8 ts"><img src={ui("done")} alt="" />Забрано</span> : done ? (
          <button className="btn8" disabled={busy !== null} onClick={() => claim(key, fn)}>Забрати</button>
        ) : null}
      </div>
    );
  };

  return (
    <div className="tab-page page8 v8 qs8">
      <PlayerBar me={me} />
      <PageTitle art="t_quests" w={672}>Завдання</PageTitle>
      <div className="seg8">
        <button className={`ts ${tab === "quests" ? "on" : ""}`} onClick={() => setTab("quests")}>Завдання</button>
        <button className={`ts ${tab === "achievements" ? "on" : ""}`} onClick={() => setTab("achievements")}><img src={ui("s_trophy")} alt="" />Досягнення</button>
      </div>
      {tab === "quests" &&
        groups.map((g) => (
          <section key={g.kind} className="qg8">
            <div className="qh8 ts"><img src={ui("calendar")} alt="" /><b>{g.title}</b> • оновлення через <i>{left(g.ends, now)}</i></div>
            {progress.quests.filter((q) => q.kind === g.kind).map((q) =>
              row(q.id, q.text, q.progress, q.target, q.claimed, q.reward, q.pvp_only, () => api.claimQuest(q.period, q.id)))}
          </section>
        ))}
      {tab === "quests" && progress.chest && (() => {
        const c = progress.chest;
        const ready = c.progress >= c.target && !c.claimed;
        return (
          <section className={`chest8 pan8 ${ready ? "ready" : ""} ${c.claimed ? "claimed" : ""}`}>
            <img className="box" src={ui("chest")} alt="" draggable={false} />
            <div className="main">
              <b className="gold8">Тижнева скриня</b>
              <span className={`bar8 ${c.progress >= c.target ? "green" : ""}`}><i style={{ width: `${Math.min(100, (100 * c.progress) / c.target)}%` }} /><em>{c.progress}/{c.target}</em></span>
              <small className="ts">{c.claimed ? "Забрано. Нова скриня з понеділка." : `Виконай ${c.target} завдань за тиждень`}</small>
            </div>
            {ready ? <button className="btn8" disabled={busy !== null} onClick={() => claim("chest", () => api.claimChest())}>Забрати</button>
              : <div className="rew"><Reward8 r={c.reward} /></div>}
          </section>
        );
      })()}
      {tab === "achievements" && (
        <section className="qg8">
          {progress.achievements.map((a) => row(a.id, a.text, a.progress, a.target, a.claimed, a.reward, false, () => api.claimAchievement(a.id)))}
        </section>
      )}
      {toast && <div className="floating-toast">{toast.text} {toast.reward && <RewardChips r={toast.reward} />}</div>}
    </div>
  );
}

/** What a task pays, as on the picture: a painted pile and a fat number. */
function Reward8({ r }: { r: Reward }) {
  const e = Object.entries(r).filter(([k, v]) => v && k !== "xp") as [string, number | string][];
  const xp = (r as Record<string, number>).xp;
  if (!e.length && xp) return <span className="rw"><b className="ts">+{xp} XP</b></span>;
  return (
    <>
      {e.slice(0, 2).map(([k, v]) => (
        <span key={k} className="rw">
          <img src={ui(k === "coins" ? "coins" : k === "crystals" ? "gemr" : k === "title" ? "ribbon" : "s_trophy")} alt="" draggable={false} />
          <b className="ts">{k === "title" ? "Титул" : v}</b>
        </span>
      ))}
    </>
  );
}

/** A picture for a task, guessed from its wording (the server sends text only). */
function QuestIcon({ text }: { text: string }) {
  const t = text.toLowerCase();
  const pic = (n: string) => <img src={ui(n)} alt="" draggable={false} />;
  const fruit = ["яблу", "ананас", "банан", "кавун", "слив"].findIndex((f) => t.includes(f));
  if (fruit === 0) return pic("q_apple");
  if (fruit > 0) return <img src={fruitUrl(`gem_${fruit}`)} alt="" draggable={false} />;
  if (/бомб/.test(t)) return pic("q_bomb");
  if (/ніж|кинжал|спец/.test(t)) return <img src={fruitUrl("knife_0")} alt="" draggable={false} />;
  if (/блискав/.test(t)) return <img src={fruitUrl("core3")} alt="" draggable={false} />;
  if (/удар|скіл|здібн/.test(t)) return pic("q_bolt");
  if (/вигра|перемо|троф/.test(t)) return pic("q_win");
  if (/сері/.test(t)) return pic("fire");
  return pic("q_swords");
}

export function claimableCount(p: Progress | null): number {
  if (!p) return 0;
  return p.quests.filter((q) => !q.claimed && q.progress >= q.target).length +
    p.achievements.filter((a) => !a.claimed && a.progress >= a.target).length;
}
