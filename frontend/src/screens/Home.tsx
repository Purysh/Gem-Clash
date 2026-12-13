import { useEffect, useState } from "react";
import { UiIcon } from "../icons";
import type { Me } from "../api";
import { Avatar } from "../heroes";
import { haptic } from "../telegram";
import { PlayerBar, type PanelId } from "./MenuChrome";
import { Puppet } from "./Puppet";

export type PlayMode = "ranked" | "quick" | "training";

type Props = {
  me: Me;
  online: boolean;
  error: string | null;
  onClearError: () => void;
  onOpenRoad: () => void;
  onPanel: (p: PanelId) => void;
  onPlay: (mode: PlayMode, hero: string, difficulty: string) => void;
  onTutorial: () => void;
};

/** The host only hints from his corner; the screen itself is about the player. */
const TIPS = [
  "Зарядь удар і тисни на картку!",
  "4 в ряд дає ніж і ще один хід.",
  "Т або Г з фруктів робить бомбу.",
  "5 в ряд дає блискавку.",
  "Золотий фрукт дає ×3 очок.",
  "Перші перемоги дня дають ×2 монет.",
];

/** Arena (menu v7): the player in the middle of the fair, one main button, small ones around. */
export function Home({ me, online, error, onClearError, onOpenRoad, onPanel, onPlay, onTutorial }: Props) {
  const [starting, setStarting] = useState(false);
  const [mode, setMode] = useState<"ranked" | "quick">((localStorage.getItem("ma.mode") as "ranked" | "quick") ?? "ranked");
  const [tip, setTip] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTip((i) => (i + 1) % TIPS.length), 7000);
    return () => window.clearInterval(t);
  }, []);

  const lp = me.league_progress;
  const roadPct = lp?.next ? Math.round((100 * (me.trophies - lp.floor)) / (lp.next - lp.floor)) : 100;
  const streak = me.win_streak ?? 0;
  const dw = me.daily_win_bonus;
  const daily = me.daily_wins ?? 0;

  return (
    <div className="screen home home7 v7">
      <PlayerBar me={me} onSettings={() => onPanel("settings")} />

      <button className="road7 gpan" aria-label="Шлях трофеїв" onClick={onOpenRoad}>
        <small className="cap7">Шлях трофеїв · ліга «{me.league}»</small>
        <span className="r7-n"><UiIcon name="trophy" size={26} /><b>{me.trophies}</b></span>
        <span className="bar7"><i style={{ width: `${Math.max(4, Math.min(100, roadPct))}%` }} />{lp?.next && <em>{lp.next}</em>}</span>
        <span className="gift7" aria-hidden="true" />
        {(me.trophy_road_claimable ?? 0) > 0 && <i className="dot">{me.trophy_road_claimable}</i>}
      </button>

      <section className="hero7">
        <button className="me7" aria-label="Змінити аватарку" onClick={() => onPanel("avatar")}>
          <Avatar url={me.avatar} name={me.first_name} size={150} ring="linear-gradient(180deg,#ffe98a,#ff9d00)" className="round" />
          <span className="me-edit">✎</span>
        </button>
        <div className={`streak7 ${streak >= 3 ? "hot" : ""}`} title="Перемоги поспіль у рейтинговому та швидкому бою">
          <UiIcon name="fire" size={22} />Серія перемог: {streak}
        </div>
      </section>

      <section className="play7">
        <button className="sq7" onClick={() => onPanel("training")}><UiIcon name="target" size={30} /><span>Тренування</span></button>
        <button className="go7" disabled={!online || starting}
          onClick={() => {
            haptic("tap");
            setStarting(true);
            onPlay(mode, me.selected_hero, "normal");
            window.setTimeout(() => setStarting(false), 1500);
          }}>
          <span className="t">БІЙ!</span>
        </button>
        <button className="sq7" onClick={onTutorial}><UiIcon name="help" size={30} /><span>Як грати</span></button>
      </section>

      <div className="mode7">
        <div role="radiogroup" aria-label="Режим бою">
          {(["ranked", "quick"] as const).map((m) => (
            <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? "on" : ""}
              onClick={() => { setMode(m); localStorage.setItem("ma.mode", m); }}>
              {m === "ranked" ? "Рейтинговий" : "Швидкий"}
            </button>
          ))}
        </div>
        <button className="duel7" aria-label="Дуель з другом" onClick={() => onPanel("duel")}><UiIcon name="duel" size={18} />Дуель</button>
      </div>

      <section className="foot7">
        <div className="kesha7" aria-hidden="true"><Puppet who="kesha" size={92} mood="talk" talkKey={tip} /></div>
        <div className="f7-col">
          {dw && (
            <div className="daily7 gpan" title="Перші перемоги дня дають подвійні монети">
              <small className="cap7">Перші {dw.count} перемоги дня</small>
              <div className="d7-dots">
                {Array.from({ length: dw.count }, (_, i) => <i key={i} className={i < daily ? "on" : ""}>{i < daily ? "✓" : i === dw.count - 1 ? "💎" : "×2"}</i>)}
              </div>
            </div>
          )}
          <div className="tip7" key={tip}>{TIPS[tip]}</div>
        </div>
      </section>

      {error && <div className="lobby-error" role="alert" onClick={onClearError}>{error}</div>}
    </div>
  );
}
