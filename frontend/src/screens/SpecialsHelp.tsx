// "Особливі фрукти": what each special does, how to make it, and what two specials do together.
import type { JSX } from "react";
import { fruitUrl } from "../game/fruitSprites";

const img = fruitUrl;

function Pic({ n, v, gold }: { n: string; v?: boolean; gold?: boolean }) {
  return (
    <span className={`sp-pic ${v ? "v" : ""} ${gold ? "gold" : ""}`}>
      <img src={img(n.startsWith("lance_") ? `${v ? "dagger" : "knife"}_${n.slice(6)}` : n.startsWith("vortex_") ? `bomb3_${n.slice(7)}` : n === "core" ? "core3" : n)} alt="" />
    </span>
  );
}

const SPECIALS: { pic: JSX.Element; name: string; how: string; what: string }[] = [
  { pic: <Pic n="lance_0" />, name: "Ніж", how: "4 в ряд", what: "Розрізає весь ряд." },
  { pic: <Pic n="lance_4" v />, name: "Кинжал", how: "4 у стовпець", what: "Розрізає весь стовпець." },
  { pic: <Pic n="vortex_1" />, name: "Бомба", how: "Т або Г", what: "Вибухає і знищує квадрат 3×3 навколо себе." },
  { pic: <Pic n="core" />, name: "Блискавка", how: "5 в ряд", what: "Потягни на будь-який фрукт: зникнуть усі такі фрукти." },
  { pic: <Pic n="gem_2" gold />, name: "Золотий фрукт", how: "випадає сам", what: "Дає ×3 очок, коли його знищити." },
];

const COMBOS: { a: JSX.Element; b: JSX.Element; what: string }[] = [
  { a: <Pic n="lance_3" />, b: <Pic n="lance_4" v />, what: "Хрест: весь ряд і весь стовпець." },
  { a: <Pic n="lance_2" />, b: <Pic n="vortex_0" />, what: "Три ряди і три стовпці одразу." },
  { a: <Pic n="vortex_4" />, b: <Pic n="vortex_3" />, what: "Великий вибух 5×5." },
  { a: <Pic n="core" />, b: <Pic n="lance_1" />, what: "Найчастіші фрукти стають ножами і ріжуть поле." },
  { a: <Pic n="core" />, b: <Pic n="vortex_2" />, what: "Найчастіші фрукти стають бомбами і вибухають." },
  { a: <Pic n="core" />, b: <Pic n="core" />, what: "Очищує все поле!" },
];

export function SpecialsList({ compact }: { compact?: boolean }) {
  return (
    <div className={`sp-help ${compact ? "compact" : ""}`}>
      <p className="sp-use"><b>Як застосувати:</b> торкнись спецфрукта двічі, і він спрацює на місці. Або потягни його на сусідній фрукт: спрацює там, куди став. Це коштує один хід.</p>
      <p className="sp-use"><b>Перки під полем:</b> «Перемішати» перемішує все поле, «Качалка» розбиває один фрукт на вибір. Кожен раз за бій, хід не забирають.</p>
      {SPECIALS.map((s) => (
        <div key={s.name} className="sp-row">
          {s.pic}
          <div className="sp-txt">
            <b>{s.name} <em>{s.how}</em></b>
            <span>{s.what}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CombosList() {
  return (
    <div className="sp-help">
      <p className="sp-use">Потягни один спецфрукт на інший, і вони спрацюють разом, сильніше.</p>
      {COMBOS.map((c, i) => (
        <div key={i} className="sp-row combo">
          {c.a}<i className="plus">+</i>{c.b}
          <div className="sp-txt"><span>{c.what}</span></div>
        </div>
      ))}
    </div>
  );
}

/** Full sheet opened from the match screen. */
export function SpecialsHelp({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal sp-modal" onClick={(e) => e.stopPropagation()}>
        <h2>Особливі фрукти</h2>
        <SpecialsList />
        <h3>Поміняй два особливі між собою</h3>
        <CombosList />
        <button className="btn primary" onClick={onClose}>Зрозуміло</button>
      </div>
    </div>
  );
}
