import type { Reward } from "../api";

export function RewardChips({ r }: { r: Reward | Record<string, number | string> }) {
  const e = Object.entries(r).filter(([, v]) => v);
  return (
    <span className="reward-chips">
      {e.map(([k, v]) =>
        k === "title" ? (
          <span key={k} className="res title-chip">«{v}»</span>
        ) : (
          <span key={k} className={`res ${k === "xp" ? "xp" : k === "coins" ? "coin" : k === "crystals" ? "gem" : "trophy"}`}>
            {Number(v) > 0 ? "+" : ""}{v}{k === "xp" ? " XP" : ""}
          </span>
        ),
      )}
    </span>
  );
}

export const ERR: Record<string, string> = {
  insufficient_funds: "Недостатньо кристалів.",
  already_owned: "Герой уже відкритий.",
  quest_not_done: "Завдання ще не виконане.",
  already_claimed: "Нагороду вже отримано.",
  achievement_not_done: "Досягнення ще не виконане.",
  quest_not_active: "Завдання вже неактивне. Оновіть список.",
  title_not_owned: "Цей титул ще не отримано.",
};
Object.assign(ERR, {
  milestone_not_reached: "Ще не вистачає трофеїв.",
  no_such_milestone: "Такої нагороди немає.",
});
