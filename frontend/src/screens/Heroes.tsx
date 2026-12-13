import { FRUIT_NAMES } from "../game/fruitArt";
import { useState } from "react";
import { api, ApiError, type HeroInfo, type Me, type Progress } from "../api";
import { HERO_THEME, SKILL_TAG, SkillIcon } from "../heroes";
import { SkillDemo } from "../game/SkillDemo";
import { haptic } from "../telegram";
import { ERR, RewardChips } from "./RewardChips";
import { PageTitle, PlayerBar } from "./MenuChrome";
import { UiIcon } from "../icons";
import { fruitUrl } from "../game/fruitSprites";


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
    <div className="tab-page v7 sk7">
      <PlayerBar me={me} />
      <PageTitle>Суперудари</PageTitle>
      <p className="sub7">Обери один удар на бій</p>
      <div className="grid7">
        {progress.heroes.map((h) => (
          <button key={h.id} className={`card7 t-${h.id} ${h.id === sel ? "active" : ""} ${h.owned ? "" : "locked"}`}
            onClick={() => { setSel(h.id); setMsg(null); setConfirm(false); }}>
            {me.selected_hero === h.id && <i className="chosen7">✓ Обрано</i>}
            <span className="c7-art"><SkillIcon skill={h.id} size={58} locked={!h.owned} still={h.id !== sel} /></span>
            {!h.owned && <span className="lock7"><UiIcon name="lock" size={16} />Рівень {h.unlock?.level}</span>}
            <b>{heroes.find((x) => x.id === h.id)?.ability_name}</b>
            <small>{fruit(h.id) >= 0 ? <>Заряджає <img src={fruitUrl(`gem_${fruit(h.id)}`)} alt={FRUIT_NAMES[fruit(h.id)]} draggable={false} /></> : "Каскади"}</small>
          </button>
        ))}
      </div>

      <section className="desc7 gpan" style={{ ["--hero" as string]: theme.color }}>
        <div className="d7-text">
          <b>{info.ability_name}:</b> {info.description}
          {p.owned && <small>Майстерність {p.mastery.level}/10{p.mastery.need ? ` · ${p.mastery.xp}/${p.mastery.need}` : ""}</small>}
        </div>
        <button className="btn7 blue" onClick={() => setDemo(true)}>▶ Дивитись</button>
      </section>

      {p.owned ? (
        me.selected_hero !== sel && (
          <button className="btn7 green wide" disabled={busy}
            onClick={() => run(() => api.prefs({ selected_hero: sel }), "Удар обрано.")}>Взяти в бій</button>
        )
      ) : p.unlock ? (
        <div className="unlock7 gpan">
          <span>Відкриється на <b>{p.unlock.level} рівні</b> (зараз {progress.level}) або за кристали.</span>
          {confirm ? (
            <div className="row">
              <button className="btn7" onClick={() => setConfirm(false)}>Скасувати</button>
              <button className="btn7 green" disabled={busy}
                onClick={() => run(() => api.unlockHero(sel), `«${info.ability_name}» тепер ваш назавжди!`)}>
                Підтвердити: {p.unlock.crystals} 💎
              </button>
            </div>
          ) : (
            <button className="btn7 green" disabled={busy || me.crystals < p.unlock.crystals} onClick={() => setConfirm(true)}>
              Відкрити за {p.unlock.crystals} 💎
            </button>
          )}
        </div>
      ) : null}
      {msg && <div className="note">{msg}</div>}

      {demo && (
        <div className="modal-bg" onClick={() => setDemo(false)}>
          <div className="modal demo7" onClick={(e) => e.stopPropagation()}>
            <h2>{info.ability_name}</h2>
            <div className="muted small">{SKILL_TAG[sel]}</div>
            <div className="hd-demo"><SkillDemo key={sel} skill={sel} size={200} /></div>
            <p>{info.description}</p>
            {p.owned && (
              <div className="mastery">
                <div className="row-between"><b>Майстерність {p.mastery.level}/10</b>
                  <span className="muted small">{p.mastery.need ? `${p.mastery.xp}/${p.mastery.need}` : "максимум"}</span></div>
                <div className="bar"><div style={{ width: `${pct}%` }} /></div>
                {p.next_mastery_reward && (
                  <div className="muted small">Наступний рівень: <RewardChips r={p.next_mastery_reward} /></div>
                )}
                <p className="hint">Майстерність росте від матчів із цим ударом і дає нагороди та титули. Силу удару вона не змінює, тож бої чесні.</p>
              </div>
            )}
            <button className="btn" onClick={() => setDemo(false)}>Закрити</button>
          </div>
        </div>
      )}
    </div>
  );
}
