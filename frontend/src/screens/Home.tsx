import { useState } from "react";
import type { HeroInfo, Me } from "../api";
import { HERO_THEME, HeroEmblem } from "../heroes";
import { duelLink, getPrefs, haptic, setPref, shareLink } from "../telegram";

export type PlayMode = "ranked" | "quick" | "training";

const DIFFS = [
  { id: "easy", label: "Легкий" },
  { id: "normal", label: "Звичайний" },
  { id: "hard", label: "Складний" },
];

type Props = {
  me: Me;
  heroes: HeroInfo[];
  online: boolean;
  invite: string | null;
  error: string | null;
  onClearError: () => void;
  onSelectHero: (h: string) => Promise<void>;
  onPlay: (mode: PlayMode, hero: string, difficulty: string) => void;
  onCreateInvite: () => void;
  onCancelInvite: () => void;
  onJoinInvite: (code: string) => void;
  onTutorial: () => void;
  onOpenHeroes: () => void;
};

export function Home(props: Props) {
  const { me, heroes, online, invite, error, onClearError, onSelectHero, onPlay, onTutorial } = props;
  const [diff, setDiff] = useState(localStorage.getItem("ma.diff") ?? "normal");
  const [panel, setPanel] = useState<null | "settings" | "support" | "training" | "duel">(null);
  const [starting, setStarting] = useState(false);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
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
          {me.title_name && <div className="title-badge">«{me.title_name}»</div>}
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
            <button key={h.id} className="hero-chip locked" onClick={props.onOpenHeroes}>
              <HeroEmblem hero={h.id} size={48} />
              <span>🔒 {h.name}</span>
            </button>
          );
        })}
      </section>

      <section className="play">
        <div className="league-line">
          <span className="league">{me.league}</span>
          <span className="muted">Рейтингових ігор: {me.ranked_played} · перемог: {me.ranked_won}</span>
        </div>
        <button
          className="btn primary big"
          disabled={!online || starting}
          onClick={() => {
            haptic("tap");
            setStarting(true);
            onPlay("ranked", me.selected_hero, diff);
            window.setTimeout(() => setStarting(false), 1500);
          }}
        >
          Рейтинговий бій
        </button>
        <div className="mode-grid">
          <button className="btn" disabled={!online} onClick={() => onPlay("quick", me.selected_hero, diff)}>Швидкий матч</button>
          <button className="btn" disabled={!online} onClick={() => setPanel("duel")}>Дуель з другом</button>
          <button className="btn" disabled={!online} onClick={() => setPanel("training")}>Тренування</button>
        </div>
        {error && (
          <div className="lobby-error" role="alert" onClick={onClearError}>{error}</div>
        )}
      </section>

      <footer className="bottom-links">
        <button className="link" onClick={onTutorial}>Як грати</button>
        <button className="link" onClick={() => setPanel("support")}>Підтримка</button>
      </footer>

      {panel && (
        <div className="modal-bg" onClick={() => setPanel(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            {panel === "training" ? (
              <>
                <h2>Тренування з ботом</h2>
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
                <p className="hint">Суперник у тренуванні завжди позначений як бот. За тренування нараховується лише досвід.</p>
                <button
                  className="btn primary"
                  onClick={() => {
                    setPanel(null);
                    onPlay("training", me.selected_hero, diff);
                  }}
                >
                  Почати тренування
                </button>
              </>
            ) : panel === "duel" ? (
              <>
                <h2>Дуель з другом</h2>
                {invite ? (
                  <>
                    <p>Код запрошення (діє 10 хвилин, одноразовий):</p>
                    <div className="invite-code">{invite}</div>
                    <div className="row">
                      {duelLink(invite) && (
                        <button className="btn primary" onClick={() => shareLink(duelLink(invite)!, "Зіграймо дуель у Gem Clash!")}>
                          Надіслати в Telegram
                        </button>
                      )}
                      <button
                        className="btn"
                        onClick={async () => {
                          await navigator.clipboard?.writeText(duelLink(invite) ?? invite).catch(() => undefined);
                          setCopied(true);
                          window.setTimeout(() => setCopied(false), 1500);
                        }}
                      >
                        {copied ? "Скопійовано" : "Копіювати"}
                      </button>
                    </div>
                    <p className="hint">Матч почнеться, щойно друг прийме запрошення. Не закривайте гру.</p>
                    <button className="link" onClick={props.onCancelInvite}>Створити інше</button>
                  </>
                ) : (
                  <button className="btn primary" onClick={props.onCreateInvite}>Створити запрошення</button>
                )}
                <div className="divider">або</div>
                <div className="row">
                  <input
                    className="code-input"
                    placeholder="Код друга"
                    value={code}
                    maxLength={32}
                    onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, ""))}
                  />
                  <button className="btn" disabled={!code} onClick={() => props.onJoinInvite(code)}>Приєднатися</button>
                </div>
                <p className="hint">Дружні матчі не впливають на рейтинг і дають лише досвід.</p>
              </>
            ) : panel === "settings" ? (
              <>
                <h2>Налаштування</h2>
                {(["sound", "haptics", "effects"] as const).map((k) => (
                  <label key={k} className="toggle">
                    <span>{k === "sound" ? "Звук" : k === "haptics" ? "Вібрація" : "Повні анімації"}</span>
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
                <p className="hint">Без повних анімацій гра вмикає економний режим ефектів для слабких телефонів. Він також вмикається сам, якщо телефон не тягне.</p>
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
