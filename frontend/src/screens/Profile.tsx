import { useState } from "react";
import { api, type Me, type Progress } from "../api";
import { Avatar } from "../heroes";
import { haptic } from "../telegram";

const STAT_NAMES: [string, string][] = [
  ["matches_played", "Матчів зіграно"],
  ["pvp_wins", "Перемог у PvP"],
  ["ranked_played", "Рейтингових боїв"],
  ["ranked_won", "Рейтингових перемог"],
  ["pieces_destroyed", "Знищено фігур"],
  ["specials_made", "Створено спецфігур"],
  ["abilities_used", "Використано здібностей"],
  ["trophies", "Трофеї"],
];

export function Profile({ me, progress, onChanged }: { me: Me; progress: Progress; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const titles = progress.inventory.filter((i) => i.kind === "title");
  const pct = me.level_xp_needed ? Math.round((100 * me.level_xp) / me.level_xp_needed) : 100;
  return (
    <div className="tab-page">
      <h1 className="page-title">Профіль</h1>
      <section className="profile-card">
        <Avatar url={me.avatar} name={me.first_name} skill={me.selected_hero} size={76} />
        <div className="pc-main">
          <h2>{me.first_name || "Гравець"}</h2>
          {me.title_name && <div className="title-badge">«{me.title_name}»</div>}
          <div className="muted small">Рівень {me.level} · {me.league}</div>
          <div className="bar"><div style={{ width: `${pct}%` }} /></div>
          <div className="muted small">{me.level_xp_needed ? `${me.level_xp}/${me.level_xp_needed} XP` : "Максимальний рівень"}</div>
        </div>
      </section>
      {progress.next_level_reward && (
        <p className="muted small">Нагорода за рівень {progress.level + 1}: {progress.next_level_reward.coins} монет
          {progress.next_level_reward.crystals ? ` і ${progress.next_level_reward.crystals} кристалів` : ""}</p>
      )}
      <section>
        <h3>Статистика</h3>
        <div className="stats-grid">
          {STAT_NAMES.map(([k, label]) => (
            <div key={k} className="stat"><b>{String(progress.stats[k] ?? 0)}</b><span>{label}</span></div>
          ))}
        </div>
      </section>
      <section>
        <h3>Титули</h3>
        <p className="hint">Титул показується у вашому профілі. Отримані титули залишаються назавжди.</p>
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
              {t.name}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
