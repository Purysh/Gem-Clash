import { useEffect, useState } from "react";
import { Flag } from "../flags";

// the region the search sweeps through, by the player's language
const SWEEP: Record<string, string[]> = {
  uk: ["UA", "PL", "DE", "MD", "CZ", "GB"], ru: ["KZ", "UZ", "BY", "AZ", "GE", "AM"], en: ["US", "GB", "IN", "CA", "AU", "PH"],
  es: ["ES", "MX", "AR", "CO", "CL", "PE"], pt: ["BR", "PT", "AO", "BR", "PT", "BR"], id: ["ID", "MY", "ID", "MY", "ID", "MY"],
  tr: ["TR", "AZ", "DE", "TR", "AZ", "DE"], de: ["DE", "AT", "CH", "PL", "NL", "CZ"], fr: ["FR", "BE", "CA", "MA", "SN", "CI"],
  it: ["IT", "CH", "SM", "FR", "DE", "ES"], pl: ["PL", "UA", "DE", "CZ", "LT", "SK"], vi: ["VN", "TH", "PH", "ID", "MY", "VN"],
};

const OFFER_BOT_AFTER = 45;

export function Searching({ mode, since, onCancel, onTraining, lang }: {
  mode: "ranked" | "quick";
  lang?: string;
  since: number;
  onCancel: () => void;
  onTraining: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 350);
    return () => window.clearInterval(t);
  }, []);
  const secs = Math.floor((now - since) / 1000);
  return (
    <div className="modal-bg">
      <div className="modal searching">
        <div className="radar"><span /><span /><span /></div>
        <h2>{mode === "ranked" ? "Рейтинговий бій" : "Швидкий матч"}</h2>
        <div className="srch9-flags">{(SWEEP[(lang ?? "uk").slice(0, 2)] ?? SWEEP.en).map((cc, i) => (
          <span key={i} className={Math.floor((now - since) / 700) % 6 === i ? "on" : ""} style={{ display: "contents" }}>
            <Flag cc={cc} size={22} />
          </span>))}</div>
        <p className="muted">Шукаємо суперника схожого рівня… {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</p>
        {secs >= OFFER_BOT_AFTER && (
          <div className="offer">
            <p>Зараз мало гравців онлайн. Можна потренуватися з ботом, поки чекаєте.</p>
            <button className="btn" onClick={onTraining}>Тренування з ботом</button>
          </div>
        )}
        <button className="btn ghost" onClick={onCancel}>Скасувати пошук</button>
      </div>
    </div>
  );
}
