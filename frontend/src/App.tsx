import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, GameSocket, login, type HeroInfo, type MatchView, type Me } from "./api";
import { Home } from "./screens/Home";
import { MatchScreen } from "./screens/Match";
import { Tutorial } from "./screens/Tutorial";

type Screen =
  | { name: "loading" }
  | { name: "error"; message: string }
  | { name: "tutorial" }
  | { name: "home" }
  | { name: "match"; initial: MatchView };

const ERRORS: Record<string, string> = {
  open_in_telegram: "Відкрийте гру через бота в Telegram.",
  expired: "Сесія Telegram застаріла. Перезапустіть гру з бота.",
  bad_signature: "Не вдалося перевірити вхід Telegram.",
  banned: "Акаунт заблоковано. Зверніться в /support.",
};

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "loading" });
  const [me, setMe] = useState<Me | null>(null);
  const [heroes, setHeroes] = useState<HeroInfo[]>([]);
  const [net, setNet] = useState<GameSocket["status"]>("connecting");
  const sockRef = useRef<GameSocket | null>(null);
  const [lastStart, setLastStart] = useState<{ hero: string; difficulty: string } | null>(null);

  const refreshMe = useCallback(async () => {
    const m = await api.me();
    setMe(m);
    return m;
  }, []);

  useEffect(() => {
    let off: (() => void) | undefined;
    (async () => {
      try {
        await login();
        const [m, cfg] = await Promise.all([api.me(), api.config()]);
        setMe(m);
        setHeroes(cfg.heroes);
        const sock = new GameSocket();
        sock.onStatus = setNet;
        sockRef.current = sock;
        off = sock.on((msg) => {
          // reconnect: if the server still has our match, go back into it
          if (msg.t === "hello" && msg.active_match_id) sock.send({ t: "match.resync", match_id: msg.active_match_id });
          if (msg.t === "match.state") {
            sock.syncSeq(msg.last_seq);
            setScreen((s) => (s.name === "match" && s.initial.match_id === msg.match_id ? s : { name: "match", initial: msg }));
          }
        });
        sock.connect();
        setScreen(m.tutorial_done ? { name: "home" } : { name: "tutorial" });
      } catch (e) {
        const code = e instanceof ApiError ? e.code : "network";
        setScreen({ name: "error", message: ERRORS[code] ?? "Немає з'єднання із сервером. Спробуйте ще раз." });
      }
    })();
    return () => {
      off?.();
      sockRef.current?.close();
    };
  }, []);

  const startTraining = (hero: string, difficulty: string) => {
    setLastStart({ hero, difficulty });
    sockRef.current?.send({ t: "training.start", hero, difficulty });
  };

  if (screen.name === "loading")
    return (
      <div className="center-screen">
        <div className="logo">MATCH<span>ARENA</span></div>
        <div className="spinner" />
      </div>
    );
  if (screen.name === "error")
    return (
      <div className="center-screen">
        <div className="logo">MATCH<span>ARENA</span></div>
        <p className="muted">{screen.message}</p>
        <button className="btn primary" onClick={() => location.reload()}>Спробувати ще раз</button>
      </div>
    );
  if (!me || !sockRef.current) return null;
  return (
    <>
      {net !== "online" && <div className="net-banner">Відновлюємо з'єднання…</div>}
      {screen.name === "tutorial" && (
        <Tutorial
          heroes={heroes}
          onDone={async () => {
            await api.prefs({ tutorial_done: true }).catch(() => undefined);
            await refreshMe();
            setScreen({ name: "home" });
          }}
        />
      )}
      {screen.name === "home" && (
        <Home
          me={me}
          heroes={heroes}
          online={net === "online"}
          onSelectHero={async (h) => {
            await api.prefs({ selected_hero: h });
            await refreshMe();
          }}
          onPlay={startTraining}
          onTutorial={() => setScreen({ name: "tutorial" })}
        />
      )}
      {screen.name === "match" && (
        <MatchScreen
          key={screen.initial.match_id}
          initial={screen.initial}
          sock={sockRef.current}
          heroes={heroes}
          onExit={async () => {
            await refreshMe();
            setScreen({ name: "home" });
          }}
          onRematch={async () => {
            await refreshMe();
            const h = lastStart?.hero ?? me.selected_hero;
            startTraining(h, lastStart?.difficulty ?? "normal");
          }}
        />
      )}
    </>
  );
}
