import { useEffect, useState } from "react";
import type { Me } from "../api";
import { haptic } from "../telegram";
import { PlayerBar, ui, type PanelId } from "./MenuChrome";
import { Puppet } from "./Puppet";
import { api, type Journey } from "../api";
import { BOSSES } from "./bosses";

export type PlayMode = "ranked" | "quick" | "training";

type Props = {
  me: Me;
  online: boolean;
  error: string | null;
  onClearError: () => void;
  onOpenRoad: () => void;
  onOpenJourney: () => void;
  onOpenStrikes: () => void;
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

/** Arena (menu v8): the owner's GPT picture one to one. The player in the middle of the fair, one main button. */
const STRIKE_NAMES: Record<string, string> = {
  volt: "Розряд", inferno: "Полум'я", frost: "Мороз", forest: "Листопад", cosmos: "Чорна діра", king: "Золотий дощ",
};

export function Home({ me, online, error, onClearError, onOpenRoad, onOpenJourney, onOpenStrikes, onPanel, onPlay, onTutorial }: Props) {
  const [starting, setStarting] = useState(false);
  const [tip, setTip] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTip((i) => (i + 1) % TIPS.length), 7000);
    return () => window.clearInterval(t);
  }, []);

  // the next boss of the journey waits beside the player
  const [journey, setJourney] = useState<Journey | null>(null);
  useEffect(() => void api.journey().then(setJourney).catch(() => undefined), []);
  const nextBoss = journey ? BOSSES.find((b) => b.id === (journey.current ?? journey.bosses[journey.bosses.length - 1].id)) : undefined;

  const lp = me.league_progress;
  const roadPct = lp?.next ? Math.round((100 * (me.trophies - lp.floor)) / (lp.next - lp.floor)) : 100;
  const streak = me.win_streak ?? 0;
  const dw = me.daily_win_bonus;
  const daily = me.daily_wins ?? 0;

  return (
    <div className="screen home home8 v8">
      <PlayerBar me={me} />
      <img className="logo8" src={ui("logo")} alt="GEM CLASH" draggable={false} />

      <button className="road8 pan8" aria-label="Шлях трофеїв" onClick={onOpenRoad}>
        <span className="cap8 ts">Шлях трофеїв</span>
        <img className="cup" src={ui("trophy")} alt="" draggable={false} />
        <b className="n ts">{me.trophies}</b>
        <span className="bar8"><i style={{ width: `${Math.max(4, Math.min(100, roadPct))}%` }} />{lp?.next && <em>{lp.next}</em>}</span>
        <img className="gift" src={ui("gift")} alt="" draggable={false} />
        {(me.trophy_road_claimable ?? 0) > 0 && <i className="dot">{me.trophy_road_claimable}</i>}
      </button>

      <section className="hero8">
        <button className="me8 strike9" aria-label="Твій удар" onClick={() => { haptic("tap"); onOpenStrikes(); }}>
          <span className="ring9"><img src={ui(`sk_${me.selected_hero}`)} alt="" draggable={false} /><i className="fx8" /></span>
          <span className="nm9 ts">{STRIKE_NAMES[me.selected_hero] ?? "Твій удар"}</span>
        </button>
        {journey && nextBoss && (
          <button className="boss8" aria-label="Мандрівка" onClick={() => { haptic("tap"); onOpenJourney(); }}>
            <span className="ring"><img src={nextBoss.face} alt="" draggable={false} /></span>
            <b className="ts">Мандрівка</b>
            <small className="ts">{journey.current ? `Бос ${journey.done + 1} з ${journey.total}` : "Пройдено!"}</small>
          </button>
        )}
        <div className="streak8 ts" title="Перемоги поспіль у рейтинговому та швидкому бою">
          <img src={ui("fire")} alt="" draggable={false} />Серія перемог: {streak}
        </div>
      </section>

      <section className="play8">
        <button className="sq8 ts" onClick={() => onPanel("training")}><img src={ui("dumbbell")} alt="" draggable={false} /><span>Тренування</span></button>
        <button className="go8" aria-label="БІЙ!" disabled={!online || starting}
          onClick={() => {
            haptic("tap");
            setStarting(true);
            onPlay("ranked", me.selected_hero, "normal");
            window.setTimeout(() => setStarting(false), 1500);
          }}>
          <img src={ui("go")} alt="" draggable={false} />
        </button>
        <button className="sq8 ts" onClick={onTutorial}><img src={ui("ask")} alt="" draggable={false} /><span>Як грати</span></button>
      </section>

      <section className="foot8">
        {dw && (
          <div className="daily8 pan8" title="Перші перемоги дня дають подвійні монети">
            <small className="ts">Перші {dw.count} перемоги дня</small>
            <div className="dots">
              {Array.from({ length: dw.count }, (_, i) => <i key={i} className={i < daily ? "on" : ""}>{i < daily ? <img src={ui("check")} alt="✓" /> : null}</i>)}
            </div>
          </div>
        )}
        <div className="kesha8" aria-hidden="true"><Puppet who="kesha" size={Math.round(Math.min(window.innerWidth, 520) * 0.4)} mood="talk" talkKey={tip} /></div>
        <div className="tip8" key={tip}>{TIPS[tip]}</div>
      </section>

      {error && <div className="lobby-error" role="alert" onClick={onClearError}>{error}</div>}
    </div>
  );
}
