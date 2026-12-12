import { useState } from "react";
import type { HeroInfo } from "../api";
import { HeroEmblem } from "../heroes";

const SLIDES = [
  { title: "Одна арена на двох", text: "Ви і суперник ходите по черзі на спільному полі 7×7. За кожну знищену фігуру ви отримуєте 10 очок." },
  { title: "Міняйте сусідні фігури", text: "Проведіть пальцем або торкніться двох сусідніх фігур, щоб скласти 3 і більше в ряд. Каскади теж приносять очки." },
  { title: "Спецфігури", text: "4 в ряд створюють ракету, фігура T або L створює бомбу, 5 в ряд створюють призму. Поміняйте дві спецфігури між собою, щоб отримати комбо." },
  { title: "Черги і раунди", text: "3 раунди, у кожній черзі 3 ходи і 30 секунд. Збіг з 4+ фігур дає додатковий хід (не більше 2 за чергу)." },
  { title: "Герої", text: "Збирайте фігури кольору свого героя, щоб зарядити енергію (7 одиниць) і застосувати його здібність. Здібність не витрачає хід." },
];

export function Tutorial({ heroes, onDone }: { heroes: HeroInfo[]; onDone: () => void }) {
  const [i, setI] = useState(0);
  const s = SLIDES[i];
  const last = i === SLIDES.length - 1;
  return (
    <div className="screen tutorial">
      <div className="logo small">MATCH<span>ARENA</span></div>
      <div className="slide">
        {i === 4 ? (
          <div className="emblem-row">{heroes.map((h) => <HeroEmblem key={h.id} hero={h.id} size={44} />)}</div>
        ) : (
          <div className="slide-num">{i + 1}</div>
        )}
        <h2>{s.title}</h2>
        <p>{s.text}</p>
      </div>
      <div className="dots">{SLIDES.map((_, k) => <span key={k} className={k === i ? "on" : ""} />)}</div>
      <div className="row">
        {i > 0 && <button className="btn" onClick={() => setI(i - 1)}>Назад</button>}
        <button className="btn primary" onClick={() => (last ? onDone() : setI(i + 1))}>{last ? "До арени!" : "Далі"}</button>
      </div>
      {!last && <button className="link" onClick={onDone}>Пропустити</button>}
    </div>
  );
}
