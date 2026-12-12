import { useEffect, useState } from "react";

const OFFER_BOT_AFTER = 45;

export function Searching({ mode, since, onCancel, onTraining }: {
  mode: "ranked" | "quick";
  since: number;
  onCancel: () => void;
  onTraining: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);
  const secs = Math.floor((now - since) / 1000);
  return (
    <div className="modal-bg">
      <div className="modal searching">
        <div className="radar"><span /><span /><span /></div>
        <h2>{mode === "ranked" ? "Рейтинговий бій" : "Швидкий матч"}</h2>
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
