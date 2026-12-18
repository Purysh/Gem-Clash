// Country flags (flag-icons, MIT, public/flags). Pictures, not emoji: Windows shows no emoji flags.
const BASE = import.meta.env.BASE_URL ?? "/";
export const FLAGS = ("UA PL DE AT CH CZ MD GB US CA AU IN PH NG PK ZA KZ UZ BY AZ GE KG AM RU ES MX AR CO PE CL VE EC BR PT AO "
  + "ID MY TR FR BE CI SN MA IT SM VN RO NL SE NO FI DK IE GR HU SK BG RS HR SI LT LV EE IL EG SA AE IR IQ JP KR CN TH BD LK NP KE GH ET DZ TN").split(" ");

export function Flag({ cc, size = 16 }: { cc?: string | null; size?: number }) {
  if (!cc || !FLAGS.includes(cc)) return null;
  return <img className="flag9" src={`${BASE}flags/${cc.toLowerCase()}.svg`} alt={cc} width={Math.round(size * 4 / 3)} height={size} draggable={false} />;
}

/** The country's name in the player's language (browser Intl), falling back to the code. */
export function countryName(cc: string, lang = "uk"): string {
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(cc) ?? cc;
  } catch {
    return cc;
  }
}
