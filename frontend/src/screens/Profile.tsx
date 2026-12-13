import { useState } from "react";
import { api, type Me, type Progress } from "../api";
import { Avatar } from "../heroes";
import { haptic } from "../telegram";
import { UiIcon } from "../icons";
import { PageTitle, PlayerBar, type PanelId } from "./MenuChrome";

const STATS: [string, string, "duel" | "trophy" | "fire" | "medal" | "skills" | "target"][] = [
  ["matches_played", "Бої", "duel"],
  ["pvp_wins", "Перемоги", "trophy"],
  ["pieces_destroyed", "Знищено фруктів", "target"],
  ["specials_made", "Спецфрукти", "fire"],
  ["abilities_used", "Суперудари", "skills"],
];

export function Profile({ me, progress, onChanged, onPanel }: {
  me: Me; progress: Progress; onChanged: () => Promise<void>; onPanel: (p: PanelId) => void;
}) {
  const [busy, setBusy] = useState(false);
  const titles = progress.inventory.filter((i) => i.kind === "title");
  const pct = me.level_xp_needed ? Math.round((100 * me.level_xp) / me.level_xp_needed) : 100;
  return (
    <div className="tab-page v7">
      <PlayerBar me={me} />
      <PageTitle>Профіль</PageTitle>
      <section className="pcard7 gpan">
        <button className="me7" aria-label="Змінити аватарку" onClick={() => onPanel("avatar")}>
          <Avatar url={me.avatar} name={me.first_name} size={92} ring="linear-gradient(180deg,#ffe98a,#ff9d00)" className="round" />
          <span className="me-edit">✎</span>
        </button>
        <div className="pc7">
          <h2>{me.first_name || "Гравець"}</h2>
          {me.title_name && <div className="ttl7">«{me.title_name}»</div>}
          <div className="lvl7"><b>Рівень {me.level}</b>
            <span className="bar7"><i style={{ width: `${pct}%` }} /><em>{me.level_xp_needed ? `${me.level_xp}/${me.level_xp_needed}` : "макс."}</em></span></div>
          <div className="chips7">
            <span className="lg7"><UiIcon name="medal" size={18} />Ліга: {me.league}</span>
            <span className="tr7"><UiIcon name="trophy" size={18} />{me.trophies}</span>
          </div>
        </div>
      </section>
      {progress.next_level_reward && (
        <p className="sub7">Нагорода за рівень {progress.level + 1}: {progress.next_level_reward.coins} монет
          {progress.next_level_reward.crystals ? ` і ${progress.next_level_reward.crystals} кристалів` : ""}</p>
      )}
      <section className="sec7 gpan">
        <h3 className="cap7">Статистика</h3>
        <div className="stats7">
          {STATS.map(([k, label, icon]) => (
            <div key={k} className="st7"><UiIcon name={icon} size={26} /><div><b>{String(progress.stats[k] ?? 0)}</b><span>{label}</span></div></div>
          ))}
          <div className="st7"><UiIcon name="fire" size={26} /><div><b>{me.best_streak ?? 0}</b><span>Найкраща серія</span></div></div>
        </div>
      </section>
      <section className="sec7 gpan">
        <h3 className="cap7">Титули</h3>
        {titles.length === 0 && <p className="hint">Титули дають за досягнення і майстерність ударів. Отримані залишаються назавжди.</p>}
        <div className="title-list">
          {titles.map((t) => (
            <button key={t.id} disabled={busy} className={`title-item ${me.selected_title === t.id ? "on" : ""}`}
              onClick={async () => {
                setBusy(true);
                haptic("tap");
                await api.prefs({ selected_title: me.selected_title === t.id ? "" : t.id }).catch(() => undefined);
                await onChanged();
                setBusy(false);
              }}>
              {me.selected_title === t.id && "✓ "}{t.name}
            </button>
          ))}
        </div>
      </section>
      <div className="row7">
        <button className="btn7 blue" onClick={() => onPanel("duel")}><UiIcon name="duel" size={20} />Запросити друга</button>
        <button className="btn7" onClick={() => onPanel("settings")}><UiIcon name="gear" size={20} />Налаштування</button>
      </div>
    </div>
  );
}
