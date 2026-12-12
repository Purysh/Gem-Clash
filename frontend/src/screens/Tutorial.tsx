import { useState } from "react";
import type { HeroInfo } from "../api";
import { FRUIT_SPRITES } from "../game/fruitSprites";
import { HERO_ANIMAL, HERO_THEME, HeroArt, heroFace } from "../heroes";
import { haptic } from "../telegram";

const STARTERS = ["volt", "inferno", "frost"];
const BASE = import.meta.env.BASE_URL ?? "/";
const fruit = (i: number | string) => { const n = typeof i === "number" ? `gem_${i}` : i; return FRUIT_SPRITES.includes(n) ? `${BASE}fruits/${n}.png` : ""; };

type Step = { title: string; text: string; mood?: "joy" | "power" | "idle"; fruits?: (number | string)[] };
const STEPS: Step[] = [
  { title: "Привіт! Це GEM CLASH", text: "Тут ти б'єшся з іншими гравцями на одному полі з фруктами. Хто збере більше соку за 3 раунди, той і переміг!", mood: "joy" },
  { title: "Обери свого героя", text: "Герой воює поруч з тобою і має суперудар. Інших героїв відкриєш пізніше." },
  { title: "Міняй сусідні фрукти", text: "Проведи пальцем, щоб поставити 3 однакові фрукти в ряд. Кожен знищений фрукт дає 10 очок, каскади теж рахуються.", fruits: [0, 0, 0] },
  { title: "Черги і раунди", text: "У кожній черзі 3 ходи і 30 секунд. Збери 4+ фрукти разом, і отримаєш додатковий хід. Останній раунд «Гарт» рахується ×2!" },
  { title: "Особливі фрукти", text: "4 в ряд дають Спис (ріже весь ряд), фігура Т або Г дає Вихор (3×3), 5 в ряд дають Ядро (усі такі фрукти). Поміняй два особливі між собою для комбо!", fruits: ["lance_2", "vortex_3", "lance_0"] },
  { title: "Суперудар героя", text: "Знищуй фрукти кольору свого героя: шкала заряджається до 7. Коли картка героя засвітиться, натисни її. Суперудар не забирає хід!", mood: "power" },
];

export function Tutorial({ heroes, first, current, onDone }: {
  heroes: HeroInfo[];
  first: boolean;
  current: string;
  onDone: (hero: string, startTraining: boolean) => void;
}) {
  const steps = first ? STEPS : STEPS.filter((_, i) => i !== 1);
  const [i, setI] = useState(0);
  const [hero, setHero] = useState(STARTERS.includes(current) ? current : "volt");
  const s = steps[i];
  const last = i === steps.length - 1;
  const info = heroes.find((h) => h.id === hero);
  const color = info ? info.color : -1;
  return (
    <div className="screen tutorial tut3">
      <HeroArt hero={hero} size="100%" mood={s.mood ?? "idle"} moodKey={i} />
      <div className="bubble">
        <h2>{s.title}</h2>
        <p>{s.text}</p>
        {s.fruits && (
          <div style={{ display: "flex", gap: 4, justifyContent: "center", marginTop: 8 }}>
            {s.fruits.map((f, k) => fruit(f) && <img key={k} src={fruit(f)} alt="" width={44} height={44} />)}
          </div>
        )}
        {s.mood === "power" && color >= 0 && fruit(color) && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "center", marginTop: 8, fontWeight: 900 }}>
            Твій заряд: <img src={fruit(color)} alt="" width={40} height={40} />
          </div>
        )}
      </div>
      {first && i === 1 && (
        <div className="pick3" role="radiogroup" aria-label="Перший герой">
          {STARTERS.map((h) => (
            <button key={h} role="radio" aria-checked={hero === h} className={hero === h ? "on" : ""}
              style={{ ["--hero" as string]: HERO_THEME[h].color }}
              onClick={() => { haptic("tap"); setHero(h); }}>
              <img src={heroFace(h)} alt="" />
              <span className="ol1">{heroes.find((x) => x.id === h)?.name ?? h}</span>
              <small>{HERO_ANIMAL[h]}</small>
            </button>
          ))}
        </div>
      )}
      <div className="tut-steps">{steps.map((_, k) => <i key={k} className={k === i ? "on" : ""} />)}</div>
      <div className="row">
        {i > 0 && <button className="btn" onClick={() => setI(i - 1)}>Назад</button>}
        <button className="btn primary" style={{ flex: 1 }} onClick={() => (last ? onDone(hero, first) : setI(i + 1))}>
          {last ? (first ? "Перший бій!" : "Зрозуміло!") : "Далі"}
        </button>
      </div>
      {!last && <button className="link" onClick={() => onDone(hero, false)}>Пропустити</button>}
    </div>
  );
}
