import { FRUIT_NAMES } from "../game/fruitArt";
import { useState } from "react";
import { api, ApiError, type HeroInfo, type Me, type Progress } from "../api";
import { HERO_THEME, SKILL_TAG } from "../heroes";
import { StrikeDemo } from "../game/StrikeDemo";
import { haptic } from "../telegram";
import { ERR, RewardChips } from "./RewardChips";
import { PageTitle, PlayerBar, ui } from "./MenuChrome";
import { fruitUrl } from "../game/fruitSprites";

/** Energy a strike needs (Rules 1.2.0: the same for every strike). */
const STRIKE_COST = 6;
const COSTS: Record<string, number> = { king: 8 }; // rules 1.5.0: Золотий дощ charges longer
/** Card order of the owner's picture. */
const ORDER = ["volt", "inferno", "frost", "forest", "cosmos", "king"];

export function Heroes({ me, heroes, progress, onChanged }: {
  me: Me;
  heroes: HeroInfo[];
  progress: Progress;
  onChanged: () => Promise<void>;
}) {
  const [sel, setSel] = useState(me.selected_hero);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [demo, setDemo] = useState(false);
  const info = heroes.find((h) => h.id === sel)!;
  const p = progress.heroes.find((h) => h.id === sel)!;
  const theme = HERO_THEME[sel];
  const pct = p.mastery.need ? Math.round((100 * p.mastery.xp) / p.mastery.need) : 100;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      haptic("success");
      setMsg(ok);
      await onChanged();
    } catch (e) {
      haptic("error");
      setMsg(ERR[(e as ApiError).code] ?? "Не вдалося. Спробуйте ще раз.");
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  const fruit = (id: string) => heroes.find((x) => x.id === id)?.color ?? -1;
  return (
    <div className="tab-page page8 v8 sk8">
      <PlayerBar me={me} />
      <PageTitle art="t_skills" w={640}>Суперудари</PageTitle>
      <p className="sub8 ts">Обери один удар на бій</p>
      <div className="grid8">
        {[...progress.heroes].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)).map((h) => (
          <button key={h.id} className={`card8 sk-${h.id} ${me.selected_hero === h.id ? "chosen" : ""} ${h.id === sel ? "active" : ""} ${h.owned ? "" : "locked"}`}
            onClick={() => {
              setSel(h.id); setMsg(null); setConfirm(false);
              // an owned strike is taken into battle by the tap itself, as on the picture
              if (h.owned && me.selected_hero !== h.id && !busy) void run(() => api.prefs({ selected_hero: h.id }), "");
            }}>
            {me.selected_hero === h.id && <i className="rib8 ts"><img src={ui("done")} alt="" />Обрано</i>}
            <span className="art"><img src={ui(`sk_${h.id}`)} alt="" draggable={false} /><i className="fx8" /></span>
            {!h.owned && <span className="lock8"><img src={ui("r_lock")} alt="" /><em className="ts">Рівень {h.unlock?.level}</em></span>}
            <b className="nm ts">{heroes.find((x) => x.id === h.id)?.ability_name}</b>
            <small>{fruit(h.id) >= 0 ? <>Заряджає: <img src={fruitUrl(`gem_${fruit(h.id)}`)} alt={FRUIT_NAMES[fruit(h.id)]} draggable={false} /></> : "Заряджають каскади"}</small>
            <span className="cost ts"><img src={ui("sk_bolt")} alt="" />{COSTS[h.id] ?? STRIKE_COST}</span>
          </button>
        ))}
      </div>

      <section className="desc8 pan8" style={{ ["--hero" as string]: theme.color }}>
        <img className="ic" src={ui(`sk_${sel}`)} alt="" draggable={false} />
        <p className="ts"><b>{info.ability_name}:</b> {info.description}</p>
        <button className="btn8 blue" onClick={() => setDemo(true)}>▶ Дивитись</button>
      </section>

      {!p.owned && p.unlock && (
        <div className="unlock8 pan8">
          <span className="ts">Відкриється на <b>{p.unlock.level} рівні</b> (зараз {progress.level}) або за кристали.</span>
          {confirm ? (
            <div className="row">
              <button className="btn8 violet" onClick={() => setConfirm(false)}>Скасувати</button>
              <button className="btn8" disabled={busy}
                onClick={() => run(() => api.unlockHero(sel), `«${info.ability_name}» тепер ваш назавжди!`)}>
                Підтвердити: {p.unlock.crystals} 💎
              </button>
            </div>
          ) : (
            <button className="btn8" disabled={busy || me.crystals < p.unlock.crystals} onClick={() => setConfirm(true)}>
              Відкрити за {p.unlock.crystals} 💎
            </button>
          )}
        </div>
      )}
      {msg && <div className="note">{msg}</div>}

      {demo && (
        <div className="modal-bg" onClick={() => setDemo(false)}>
          <div className="modal demo7 demo9" onClick={(e) => e.stopPropagation()}>
            <button className="x9" aria-label="Закрити" onClick={() => setDemo(false)}>✕</button>
            <h2><img src={ui(`sk_${sel}`)} alt="" />{info.ability_name}</h2>
            <div className="muted small">{SKILL_TAG[sel]}</div>
            <div className="hd-demo"><StrikeDemo key={sel} skill={sel} size={Math.max(200, Math.min(300, window.innerWidth - 76, window.innerHeight - (p.owned ? 390 : 290)))} /></div>
            <p>{info.description}</p>
            {p.owned && (
              <div className="mastery">
                <div className="row-between"><b>Майстерність {p.mastery.level}/10</b>
                  <span className="muted small">{p.mastery.need ? `${p.mastery.xp}/${p.mastery.need}` : "максимум"}</span></div>
                <div className="bar"><div style={{ width: `${pct}%` }} /></div>
                {p.next_mastery_reward && (
                  <div className="muted small">Наступний рівень: <RewardChips r={p.next_mastery_reward} /></div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
