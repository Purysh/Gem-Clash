import { useState } from "react";
import type { HeroInfo } from "../api";
import { FRUIT_SPRITES } from "../game/fruitSprites";
import { HERO_THEME, SKILL_TAG, SkillIcon } from "../heroes";
import { SkillDemo } from "../game/SkillDemo";
import { haptic } from "../telegram";
import { CombosList, SpecialsList } from "./SpecialsHelp";

const STARTERS = ["volt", "inferno", "frost"];
const BASE = import.meta.env.BASE_URL ?? "/";
const fruit = (i: number | string) => { const n = typeof i === "number" ? `gem_${i}` : i; return FRUIT_SPRITES.includes(n) ? `${BASE}fruits/${n}.png` : ""; };

type Step = { title: string; text: string; mood?: "joy" | "power" | "idle"; fruits?: (number | string)[]; list?: "specials" | "combos" };
const STEPS: Step[] = [
  { title: "Привіт! Це GEM CLASH", text: "Тут ти б'єшся з іншими гравцями на одному полі з фруктами. Хто збере більше соку за 3 раунди, той і переміг!", mood: "joy", fruits: [0, 3, 1] },
  { title: "Обери свій перший скіл", text: "Скіл — це твій суперудар у бою. З рівнем відкриються нові, а перед кожним боєм можна взяти інший." },
  { title: "Міняй сусідні фрукти", text: "Проведи пальцем, щоб поставити 3 однакові фрукти в ряд. Кожен знищений фрукт дає 10 очок, каскади теж рахуються.", fruits: [0, 0, 0] },
  { title: "Черги і раунди", text: "У кожній черзі 2 ходи і 30 секунд. Збери 4+ фрукти разом, і отримаєш третій хід. Дуель з гравцем триває 5 раундів (перші ігри і боси — 3), останній раунд «Гарт» рахується ×2!" },
  { title: "Особливі фрукти", text: "Збери більше трьох, і на полі з'явиться особливий фрукт. Зістав його в ряд або поміняй, щоб він спрацював.", fruits: ["lance_2", "vortex_3", "core"], list: "specials" },
  { title: "Комбо", text: "Поміняй два особливі фрукти між собою, і вони спрацюють разом. У бою підказка завжди під кнопкою «?».", fruits: ["vortex_4", "core", "lance_0"], list: "combos" },
  { title: "Твій суперудар", text: "Знищуй фрукти кольору свого скіла: шкала заряджається до 7. Коли значок скіла засвітиться, натисни його. Суперудар не забирає хід!", mood: "power" },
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
      <div key={i} className="tut-art">
        {s.fruits && i !== 1 ? (
          <div className="tut-fruits">{s.fruits.map((f, k) => fruit(f) && <img key={k} src={fruit(f)} alt="" style={{ animationDelay: `${k * 0.12}s` }} />)}</div>
        ) : (
          <SkillDemo key={hero} skill={hero} size={210} />
        )}
      </div>
      <div className="bubble">
        <h2>{s.title}</h2>
        <p>{s.text}</p>
        {s.list === "specials" && <SpecialsList compact />}
        {s.list === "combos" && <CombosList />}
        {s.mood === "power" && color >= 0 && fruit(color) && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "center", marginTop: 8, fontWeight: 900 }}>
            Твій заряд: <img src={fruit(color)} alt="" width={40} height={40} />
          </div>
        )}
      </div>
      {first && i === 1 && (
        <div className="pick3" role="radiogroup" aria-label="Перший скіл">
          {STARTERS.map((h) => (
            <button key={h} role="radio" aria-checked={hero === h} className={hero === h ? "on" : ""}
              style={{ ["--hero" as string]: HERO_THEME[h].color }}
              onClick={() => { haptic("tap"); setHero(h); }}>
              <SkillIcon skill={h} size={52} />
              <span className="ol1">{heroes.find((x) => x.id === h)?.ability_name ?? h}</span>
              <small>{SKILL_TAG[h]}</small>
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
