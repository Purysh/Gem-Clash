// The cast of the journey («Мандрівка»): one boss per region of the fruit fair, each a painted cutout puppet
// (public/cast2d/<puppet>, see Puppet.tsx). Order, strikes and rewards come from the server (/api/journey);
// this file holds what only the client needs: the puppet, the pictures and the lines.
import type { PuppetWho } from "./Puppet";
const BASE = import.meta.env.BASE_URL ?? "/";

export type Boss = {
  id: string;
  name: string;
  region: string;
  /** the boss's favourite skill, used for colour and its attack */
  skill: string;
  puppet: PuppetWho;
  src: string;
  face: string;
  taunt: string;
};

const pic = (who: string) => ({ puppet: who as PuppetWho, src: `${BASE}cast2d/${who}/full.webp`, face: `${BASE}cast2d/${who}/face.webp` });

export const BOSSES: Boss[] = [
  { id: "panda", name: "Панда Жарко", region: "Яблуневий пасаж", skill: "inferno", ...pic("zharko"), taunt: "Ха! Новенький? Я з тебе сік вичавлю!" },
  { id: "raccoon", name: "Єнот Хапко", region: "Банановий базар", skill: "volt", ...pic("raccoon"), taunt: "Твої фрукти тепер мої. Я їх уже порахував!" },
  { id: "penguin", name: "Пінгвін Льодик", region: "Ананасовий льодовик", skill: "frost", ...pic("penguin"), taunt: "Охолонь трохи. Тут усе замерзає." },
  { id: "frog", name: "Жаба Кавуся", region: "Кавунове болото", skill: "forest", ...pic("frog"), taunt: "Ква! На моєму болоті кавуни ростуть швидше." },
  { id: "hedgehog", name: "Їжак Колючко", region: "Ягідний ліс", skill: "frost", ...pic("hedgehog"), taunt: "Обережно, я колючий і дуже швидкий!" },
  { id: "owl", name: "Сова Професорка", region: "Сливова бібліотека", skill: "cosmos", ...pic("owl"), taunt: "Я прорахувала всі твої ходи наперед." },
  { id: "cat", name: "Кіт Зорян", region: "Зоряний сад", skill: "cosmos", ...pic("cat"), taunt: "Мур. Подивимось, чи сяють твої фрукти." },
  { id: "bulldog", name: "Бульдог Бетон", region: "Горіхова фортеця", skill: "inferno", ...pic("bulldog"), taunt: "Звідси ще ніхто не пройшов. І ти не пройдеш." },
  { id: "fennec", name: "Фенек Шустрик", region: "Пустельна оаза", skill: "volt", ...pic("fennec"), taunt: "Встигнеш за мною? Я швидший за блискавку!" },
  { id: "lion", name: "Лев Корон", region: "Королівський ярмарок", skill: "king", ...pic("lion"), taunt: "Корона ярмарку моя. Спробуй забрати." },
];

export const HOST = { name: "Папуга Кеша", src: `${BASE}cast2d/kesha/full.webp`, face: `${BASE}cast2d/kesha/face.webp` };

/** What a boss says during a fight, by mood. */
export const BOSS_LINES: Record<"start" | "joy" | "hit" | "power", string[]> = {
  start: ["Ну що, почнемо?", "Готуй кошик, зараз буде сік!"],
  joy: ["Ха! Бачив?", "Оце комбо!", "Ще трохи, і я виграв!"],
  hit: ["Ой! Мої фрукти!", "Це було боляче!", "Пощастило тобі…"],
  power: ["Відчуй мою силу!", "А тепер мій суперудар!"],
};
