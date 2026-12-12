import { useState } from "react";
import type { HeroInfo, Me } from "../api";
import { HERO_THEME, HeroEmblem } from "../heroes";
import { getPrefs, haptic, setPref } from "../telegram";

const DIFFS = [
  { id: "easy", label: "Легкий" },
  { id: "normal", label: "Звичайний" },
  { id: "hard", label: "Складний" },
];

type Props = {
  me: Me;
  heroes: HeroInfo[];
  online: boolean;
  onSelectHero: (h: string) => Promise<void>;
  onPlay: (hero: string, difficulty: string) => void;
  onTutorial: () => void;
};

export function Home({ me, heroes, online, onSelectHero, onPlay, onTutorial }: Props) {
  const [diff, setDiff] = useState(localStorage.getItem("ma.diff") ?? "normal");
  const [panel, setPanel] = useState<null | "settings" | "support">(null);
  const [starting, setStarting] = useState(false);
  const [prefs, setPrefsState] = useState(getPrefs());
  const hero = heroes.find((h) => h.id === me.selected_hero) ?? heroes[0];
  const theme = HERO_THEME[hero?.id ?? "king"];
  const xpPct = me.level_xp_needed ? Math.round((100 * me.level_xp) / me.level_xp_needed) : 100;

  return (
    <div className="screen home">
      <header className="topbar">
        <div className="level" title="Рівень акаунта">
          <div className="level-badge">{me.level}</div>
          <div className="xpbar"><div style={{ width: `${xpPct}%` }} /></div>
        </div>
        <div className="wallet">
          <span className="res coin" title="Монети">{me.coins}</span>
          <span className="res gem" title="Кристали">{me.crystals}</span>
          <span className="res trophy" title="Трофеї">{me.trophies}</span>
        </div>
        <button className="icon-btn" aria-label="Налаштування" onClick={() => setPanel("settings")}>⚙</button>
      </header>

      {hero && (
        <section className="hero-stage" style={{ ["--hero" as string]: theme.color }}>
          <HeroEmblem hero={hero.id} size={132} />
          <h1>{hero.name}</h1>
          <div className="hero-title">{theme.title}</div>
          <div className="ability-card">
            <b>{hero.ability_name}</b>
            <span>{hero.description}</span>
          </div>
        </section>
      )}

      <section className="hero-row" aria-label="Герої">
        {heroes.map((h) => {
          const owned = me.heroes.includes(h.id);
          const active = h.id === me.selected_hero;
          return owned ? (
            <button
              key={h.id}
              className={`hero-chip ${active ? "active" : ""}`}
              onClick={() => {
                haptic("tap");
                void onSelectHero(h.id);
              }}
            >
              <HeroEmblem hero={h.id} size={48} />
              <span>{h.name}</span>
            </button>
          ) : (
            <div key={h.id} className="hero-chip locked" title="Відкриється з прогресом (етап 4)">
              <HeroEmblem hero={h.id} size={48} />
              <span>🔒 {h.name}</span>
            </div>
          );
        })}
      </section>

      <section className="play">
        <div className="seg" role="radiogroup" aria-label="Складність бота">
          {DIFFS.map((d) => (
            <button
              key={d.id}
              role="radio"
              aria-checked={diff === d.id}
              className={diff === d.id ? "on" : ""}
              onClick={() => {
                setDiff(d.id);
                localStorage.setItem("ma.diff", d.id);
              }}
            >
              {d.label}
            </button>
          ))}
        </div>
        <button
          className="btn primary big"
          disabled={!online || starting}
          onClick={() => {
            haptic("tap");
            setStarting(true);
            onPlay(me.selected_hero, diff);
            window.setTimeout(() => setStarting(false), 4000);
          }}
        >
          {starting ? "Готуємо арену…" : "Тренування з ботом"}
        </button>
        <p className="hint">Суперник у тренуванні завжди позначений як бот. За тренування нараховується лише досвід.</p>
      </section>

      <footer className="bottom-links">
        <button className="link" onClick={onTutorial}>Як грати</button>
        <button className="link" onClick={() => setPanel("support")}>Підтримка</button>
      </footer>

      {panel && (
        <div className="modal-bg" onClick={() => setPanel(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            {panel === "settings" ? (
              <>
                <h2>Налаштування</h2>
                {(["sound", "haptics"] as const).map((k) => (
                  <label key={k} className="toggle">
                    <span>{k === "sound" ? "Звук" : "Вібрація"}</span>
                    <input
                      type="checkbox"
                      checked={prefs[k]}
                      onChange={(e) => {
                        setPref(k, e.target.checked);
                        setPrefsState(getPrefs());
                      }}
                    />
                  </label>
                ))}
              </>
            ) : (
              <>
                <h2>Підтримка</h2>
                <p>Напишіть боту команду <b>/support</b>, щоб зв'язатися з командою гри. Питання щодо оплат: <b>/paysupport</b>. Правила: <b>/terms</b>.</p>
                <p className="muted">Ваш ID гравця: {me.id}</p>
              </>
            )}
            <button className="btn" onClick={() => setPanel(null)}>Закрити</button>
          </div>
        </div>
      )}
    </div>
  );
}
