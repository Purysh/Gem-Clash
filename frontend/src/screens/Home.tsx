import { useState } from "react";
import { UiIcon } from "../icons";
import type { HeroInfo, Me } from "../api";
import { Avatar, HERO_THEME, SkillIcon } from "../heroes";
import { AvatarPicker } from "./AvatarPicker";
import { duelLink, getPrefs, haptic, setPref, shareLink } from "../telegram";
import { fruitUrl } from "../game/fruitSprites";

export type PlayMode = "ranked" | "quick" | "training";

const DIFFS = [
  { id: "easy", label: "Легкий" },
  { id: "normal", label: "Звичайний" },
  { id: "hard", label: "Складний" },
];

type Props = {
  onOpenRoad: () => void;
  onMeChanged: () => Promise<unknown>;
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
  const [panel, setPanel] = useState<null | "settings" | "support" | "training" | "duel" | "avatar">(null);
  const [starting, setStarting] = useState(false);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [prefs, setPrefsState] = useState(getPrefs());
  const hero = heroes.find((h) => h.id === me.selected_hero) ?? heroes[0];
  const theme = HERO_THEME[hero?.id ?? "king"];
  const xpPct = me.level_xp_needed ? Math.round((100 * me.level_xp) / me.level_xp_needed) : 100;

  const owned = heroes.filter((h) => me.heroes.includes(h.id));
  const cycle = (d: number) => {
    if (owned.length < 2) return;
    const i = owned.findIndex((h) => h.id === me.selected_hero);
    haptic("tap");
    void onSelectHero(owned[(i + d + owned.length) % owned.length].id);
  };
  const lp = me.league_progress;
  const arenaPct = lp?.next ? Math.round((100 * (me.trophies - lp.floor)) / (lp.next - lp.floor)) : 100;
  const [mode, setMode] = useState<"ranked" | "quick">((localStorage.getItem("ma.mode") as "ranked" | "quick") ?? "ranked");

  return (
    <div className="screen home home3">
      <header className="h3-top">
        <div className="h3-lvl ol" title="Рівень акаунта">{me.level}</div>
        <div className="h3-name"><b className="ol1">{me.first_name || "Гравець"}</b><div className="xp3"><i style={{ width: `${xpPct}%` }} /></div></div>
        <div className="wallet3">
          <span className="pill3 ol1" title="Монети"><i className="ic-coin" />{me.coins}</span>
          <span className="pill3 ol1" title="Кристали"><i className="ic-gem" />{me.crystals}</span>
        </div>
        <button className="icon-btn" aria-label="Налаштування" onClick={() => setPanel("settings")}><UiIcon name="gear" size={30} /></button>
      </header>

      <section className="arena3 panel3" role="button" aria-label="Шлях трофеїв" onClick={props.onOpenRoad}>
        <svg className="trophy-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10v4a5 5 0 0 1-10 0z" fill="#ffd23a" stroke="#1b0a3d" strokeWidth="1.6"/><path d="M7 5H4a3 3 0 0 0 3 4M17 5h3a3 3 0 0 1-3 4" fill="none" stroke="#1b0a3d" strokeWidth="1.6"/><path d="M10 12h4v4h-4zM8 20h8v-3H8z" fill="#ffb800" stroke="#1b0a3d" strokeWidth="1.6"/></svg>
        <div className="a-main">
          <div className="a-row ol1"><span>Ліга «{me.league}»</span><span>{me.trophies}{lp?.next ? `/${lp.next}` : ""}</span></div>
          <div className="bar3"><i style={{ width: `${Math.max(3, Math.min(100, arenaPct))}%` }} /></div>
        </div>
        <span className="a-go" aria-hidden="true">›</span>
        {(me.trophy_road_claimable ?? 0) > 0 && <i className="dot">{me.trophy_road_claimable}</i>}
      </section>

      <BonusStrip me={me} />

      {hero && (
        <section className="stage3 me3" style={{ ["--hero" as string]: theme.color }}>
          <div className="side3 l">
            <button className="side-btn ol1" onClick={onTutorial}><span className="sq"><UiIcon name="help" size={38} /></span>Як грати</button>
            <button className="side-btn ol1" onClick={() => setPanel("training")}><span className="sq"><UiIcon name="target" size={38} /></span>Тренування</button>
          </div>
          <div className="side3 r">
            <button className="side-btn ol1" onClick={() => setPanel("duel")}><span className="sq"><UiIcon name="duel" size={38} /></span>Дуель</button>
            <button className="side-btn ol1" onClick={() => setPanel("support")}><span className="sq"><UiIcon name="chat" size={38} /></span>Підтримка</button>
          </div>
          {/* five fruit circle the player: the board's cast, alive in the menu too */}
          <div className="orbit4" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} style={{ ["--i" as string]: i }}><img src={fruitUrl(`gem_${i}`)} alt="" draggable={false} /></span>
            ))}
          </div>
          <button className="me-ava" aria-label="Змінити аватарку" onClick={() => setPanel("avatar")}>
            <Avatar url={me.avatar} name={me.first_name} size={132} ring="linear-gradient(180deg,#6fd7ff,#1f86f0)" />
            <span className="me-edit">✎</span>
          </button>
          <div className="h-name ol">{me.first_name || "Гравець"}</div>
          <div className="h-sub ol1">Рівень {me.level}{me.title_name ? ` · «${me.title_name}»` : ""}</div>
        </section>
      )}

      <section className="skill3 panel3">
        {owned.length > 1 && <button className="sk-arrow" aria-label="Попередній скіл" onClick={() => cycle(-1)}>‹</button>}
        <button className="sk-main" onClick={props.onOpenHeroes} aria-label="Скіли">
          <SkillIcon skill={hero?.id ?? "king"} size={58} />
          <div>
            <small className="ol1">СКІЛ У БІЙ</small>
            <b className="ol1">{hero?.ability_name}</b>
            <span>{hero?.description}</span>
          </div>
        </button>
        {owned.length > 1 && <button className="sk-arrow" aria-label="Наступний скіл" onClick={() => cycle(1)}>›</button>}
      </section>

      <div className="modes3" role="radiogroup" aria-label="Режим бою">
        {(["ranked", "quick"] as const).map((m) => (
          <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? "on" : ""}
            onClick={() => { setMode(m); localStorage.setItem("ma.mode", m); }}>
            <UiIcon name={m === "ranked" ? "trophy" : "skills"} size={18} />{m === "ranked" ? "Рейтинговий" : "Швидкий"}
          </button>
        ))}
      </div>
      <section className="play3">
        <button className="btn side" onClick={props.onOpenHeroes}><span className="e"><UiIcon name="skills" size={34} /></span>Скіли</button>
        <button
          className="btn primary go"
          disabled={!online || starting}
          onClick={() => {
            haptic("tap");
            setStarting(true);
            onPlay(mode, me.selected_hero, diff);
            window.setTimeout(() => setStarting(false), 1500);
          }}
        >
          <span className="t">БІЙ!</span>
          <span className="s ol1">{mode === "ranked" ? `Рейтинговий · ліга «${me.league}»` : "Без трофеїв, швидко"}</span>
        </button>
      </section>
      {error && (
        <div className="lobby-error" role="alert" onClick={onClearError}>{error}</div>
      )}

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
            ) : panel === "avatar" ? (
              <AvatarPicker me={me} onChanged={props.onMeChanged} />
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

/** Next streak threshold and its bonus, mirroring STREAK_BONUS on the server. */
const STREAK_STEPS: [number, number][] = [[3, 50], [5, 100], [10, 200]];

function BonusStrip({ me }: { me: Me }) {
  const streak = me.win_streak ?? 0;
  const dw = me.daily_win_bonus;
  const daily = me.daily_wins ?? 0;
  const cur = [...STREAK_STEPS].reverse().find(([n]) => streak >= n);
  const next = STREAK_STEPS.find(([n]) => streak < n);
  return (
    <section className="bonus3">
      <div className={`b3 panel3 streak ${streak >= 3 ? "hot" : ""}`} title="Перемоги поспіль у рейтинговому та швидкому бою">
        <span className="ic"><UiIcon name="fire" size={30} /></span>
        <div>
          <b className="ol1">Серія: {streak}</b>
          <small>{cur ? `+${cur[1]}% монет за перемогу` : next ? `${next[0] - streak} до +${next[1]}% монет` : ""}</small>
        </div>
      </div>
      {dw && (
        <div className="b3 panel3 daily" title="Перші перемоги дня дають подвійні монети">
          <span className="ic"><UiIcon name="sun" size={30} /></span>
          <div>
            <b className="ol1">Перемоги дня</b>
            <div className="dots3">
              {Array.from({ length: dw.count }, (_, i) => (
                <i key={i} className={i < daily ? "on" : ""}>{i === dw.count - 1 ? "💎" : "×2"}</i>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
