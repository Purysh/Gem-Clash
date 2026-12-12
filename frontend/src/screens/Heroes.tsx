import { FRUIT_NAMES } from "../game/fruitArt";
import { useState } from "react";
import { api, ApiError, type HeroInfo, type Me, type Progress } from "../api";
import { HERO_ANIMAL, HERO_THEME, HeroArt, HeroEmblem } from "../heroes";
import { haptic } from "../telegram";
import { ERR, RewardChips } from "./RewardChips";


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

  return (
    <div className="tab-page">
      <h1 className="page-title">Герої</h1>
      <div className="hero-grid">
        {progress.heroes.map((h) => (
          <button key={h.id} className={`hero-tile ${h.id === sel ? "active" : ""} ${h.owned ? "" : "locked"}`}
            onClick={() => { setSel(h.id); setMsg(null); setConfirm(false); }}>
            <HeroEmblem hero={h.id} size={52} />
            <span>{heroes.find((x) => x.id === h.id)?.name}</span>
            {h.owned ? <small>Майст. {h.mastery.level}</small> : <small>🔒 рів. {h.unlock?.level}</small>}
          </button>
        ))}
      </div>

      <section className="hero-detail" style={{ ["--hero" as string]: theme.color }}>
        <div className="hd-head">
          <HeroArt hero={sel} size={150} className={p.owned ? "" : "locked-art"} mood="joy" moodKey={sel.length + sel.charCodeAt(0)} />
          <div>
            <h2 className="ol">{info.name}</h2>
            <div className="hd-animal">{HERO_ANIMAL[sel]}</div>
            <div className="muted">{theme.title}</div>
            <div className="muted small">
              {info.color >= 0 ? `Енергія: ${FRUIT_NAMES[info.color]}` : "Енергія: каскади і спецфрукти"}
            </div>
          </div>
        </div>
        <div className="ability-card"><b>{info.ability_name}</b><span>{info.description}</span></div>

        {p.owned ? (
          <>
            <div className="mastery">
              <div className="row-between"><b>Майстерність {p.mastery.level}/10</b>
                <span className="muted small">{p.mastery.need ? `${p.mastery.xp}/${p.mastery.need}` : "максимум"}</span></div>
              <div className="bar"><div style={{ width: `${pct}%` }} /></div>
              {p.next_mastery_reward && (
                <div className="muted small">Наступний рівень: <RewardChips r={p.next_mastery_reward} /></div>
              )}
              <p className="hint">Майстерність росте від матчів цим героєм і дає нагороди та титули. Сили героя вона не змінює.</p>
            </div>
            {me.selected_hero === sel ? (
              <button className="btn" disabled>Обраний герой</button>
            ) : (
              <button className="btn primary" disabled={busy}
                onClick={() => run(() => api.prefs({ selected_hero: sel }), "Героя обрано.")}>Обрати героя</button>
            )}
          </>
        ) : p.unlock ? (
          <div className="unlock">
            <p>Відкривається безкоштовно на <b>{p.unlock.level} рівні</b> акаунта (зараз {progress.level}) або одразу за кристали.</p>
            {confirm ? (
              <div className="row">
                <button className="btn" onClick={() => setConfirm(false)}>Скасувати</button>
                <button className="btn primary" disabled={busy}
                  onClick={() => run(() => api.unlockHero(sel), `${info.name} тепер ваш назавжди!`)}>
                  Підтвердити: {p.unlock.crystals} 💎
                </button>
              </div>
            ) : (
              <button className="btn primary" disabled={busy || me.crystals < p.unlock.crystals} onClick={() => setConfirm(true)}>
                Відкрити за {p.unlock.crystals} кристалів
              </button>
            )}
            {me.crystals < p.unlock.crystals && <p className="hint">У вас {me.crystals} кристалів. Кристали дають за рівні, завдання і досягнення.</p>}
          </div>
        ) : null}
        {msg && <div className="note">{msg}</div>}
      </section>
    </div>
  );
}
