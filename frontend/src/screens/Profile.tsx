import { useState } from "react";
import { api, type Me, type Progress } from "../api";
import { haptic } from "../telegram";
import { UiIcon } from "../icons";
import { Ava8, PageTitle, PlayerBar, ui, type PanelId } from "./MenuChrome";
import { Shop } from "./Shop";

const STATS: [string, string, string][] = [
  ["matches_played", "Бої", "q_swords"],
  ["pvp_wins", "Перемоги", "s_trophy"],
  ["=streak", "Серія", "s_fire"],
  ["=best", "Найкраща серія", "s_crown"],
  ["abilities_used", "Суперудари", "s_star"],
  ["pieces_destroyed", "Знищено фруктів", "s_troph2"],
];

export function Profile({ me, progress, onChanged, onPanel }: {
  me: Me; progress: Progress; onChanged: () => Promise<void>; onPanel: (p: PanelId) => void;
}) {
  const [busy, setBusy] = useState(false);
  const titles = progress.inventory.filter((i) => i.kind === "title");
  const pct = me.level_xp_needed ? Math.round((100 * me.level_xp) / me.level_xp_needed) : 100;
  const stat = (k: string) => (k === "=streak" ? me.win_streak ?? 0 : k === "=best" ? me.best_streak ?? 0 : progress.stats[k] ?? 0);
  return (
    <div className="tab-page page8 v8 pf8">
      <PlayerBar me={me} />
      <PageTitle art="t_profile" w={575}>Профіль</PageTitle>
      <section className="pcard8 pan8">
        <button className="me" aria-label="Змінити аватарку" onClick={() => onPanel("avatar")}>
          <Ava8 me={me} />
          <img className="pen" src={ui("pencil")} alt="" />
        </button>
        <div className="pc">
          <h2 className="ts">{me.first_name || "Гравець"}</h2>
          {me.title_name && <div className="ttl"><img src={ui("s_crown")} alt="" /><span className="gold8">{me.title_name}</span></div>}
          <div className="lvl"><b className="ts">Рівень {me.level}</b>
            <span className="bar8"><i style={{ width: `${pct}%` }} /><em>{me.level_xp_needed ? `${me.level_xp}/${me.level_xp_needed}` : "макс."}</em></span></div>
          <div className="chips">
            <span className="lg ts"><img src={ui("league")} alt="" />Ліга: {me.league}</span>
            <span className="tr ts"><img src={ui("s_trophy")} alt="" />{me.trophies}</span>
          </div>
        </div>
      </section>
      <section className="sec8 pan8">
        <h3 className="cap8"><img src={ui("bars")} alt="" /><span className="gold8">Статистика</span></h3>
        <div className="stats8">
          {STATS.map(([k, label, icon]) => (
            <div key={k} className="st"><img src={ui(icon)} alt="" draggable={false} /><div><b className="ts">{String(stat(k))}</b><span className="ts">{label}</span></div></div>
          ))}
        </div>
      </section>
      <section className="sec8 pan8 tt8">
        <h3 className="cap8"><img src={ui("ribbon")} alt="" /><span className="gold8">Титули</span></h3>
        {titles.length === 0 && <p className="hint8 ts">Титули дають за досягнення і майстерність ударів. Отримані залишаються назавжди.</p>}
        <div className="medals8">
          {titles.map((t) => (
            <button key={t.id} disabled={busy} className={me.selected_title === t.id ? "on" : ""}
              onClick={async () => {
                setBusy(true);
                haptic("tap");
                await api.prefs({ selected_title: me.selected_title === t.id ? "" : t.id }).catch(() => undefined);
                await onChanged();
                setBusy(false);
              }}>
              <img src={ui(me.selected_title === t.id ? "r_medal" : "m2")} alt="" draggable={false} />
              <span className="ts">{t.name}</span>
              {me.selected_title === t.id && <i className="ok8"><img src={ui("done")} alt="" />Обрано</i>}
            </button>
          ))}
        </div>
      </section>
      <Shop onChanged={onChanged} />
      <div className="row8">
        <button className="btn8 blue" onClick={() => onPanel("invite")}><UiIcon name="duel" size={20} />Запросити друга</button>
        <button className="btn8 violet" onClick={() => onPanel("settings")}><UiIcon name="gear" size={20} />Налаштування</button>
      </div>
    </div>
  );
}
