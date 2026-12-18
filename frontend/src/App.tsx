import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, GameSocket, login, type HeroInfo, type MatchView, type Me, type Progress } from "./api";
import { Heroes } from "./screens/Heroes";
import { Profile } from "./screens/Profile";
import { Quests, claimableCount } from "./screens/Quests";
import { Home, type PlayMode } from "./screens/Home";
import { MatchScreen } from "./screens/Match";
import { Searching } from "./screens/Searching";
import { Tutorial } from "./screens/Tutorial";
import { Logo, Splash } from "./screens/Splash";
import { Onboarding } from "./screens/Onboarding";
import { TrophyRoad } from "./screens/TrophyRoad";
import { Journey } from "./screens/Journey";
import { MenuPanel, ui, type PanelId } from "./screens/MenuChrome";
import { startParam } from "./telegram";
import { fruitUrl, warmBoardArt } from "./game/fruitSprites";
import { warmCast } from "./screens/Puppet";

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

export const LOBBY_ERRORS: Record<string, string> = {
  invite_expired: "Запрошення недійсне або вже використане.",
  own_invite: "Це ваше власне запрошення: надішліть його другові.",
  host_busy: "Друг зараз грає інший матч.",
  host_offline: "Друг вийшов із гри. Попросіть нове запрошення.",
  already_in_match: "Спершу завершіть поточний матч.",
  hero_not_owned: "Цей скіл ще не відкритий.",
  bad_invite: "Невірний код запрошення.",
};

const BOOT_BASE = import.meta.env.BASE_URL ?? "/";
const BOOT_PICS = [...[0, 1, 2, 3, 4].map((i) => fruitUrl(`gem_${i}`)), ...["cast2d/kesha/full.webp", "cast2d/zharko/full.webp", "ui/fair.webp"].map((f) => BOOT_BASE + f)];
/** Warm the browser cache with the first screens' pictures; never holds the game longer than 2.5 s. */
function preload(urls: string[]) {
  const all = Promise.all(urls.map((u) => new Promise<void>((res) => {
    const im = new Image();
    im.onload = im.onerror = () => res();
    im.src = u;
  })));
  return Promise.race([all, new Promise((r) => window.setTimeout(r, 2500))]);
}

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "loading" });
  const [boot, setBoot] = useState(0.12);
  const [me, setMe] = useState<Me | null>(null);
  const [heroes, setHeroes] = useState<HeroInfo[]>([]);
  const [net, setNet] = useState<GameSocket["status"]>("connecting");
  const [queue, setQueue] = useState<{ mode: "ranked" | "quick"; since: number } | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const sockRef = useRef<GameSocket | null>(null);
  const firstFight = useRef(false); // after the first boss fight the player lands on the strikes tab
  const [lastStart, setLastStart] = useState<{ hero: string; difficulty: string; boss?: string } | null>(null);
  const [tab, setTab] = useState<"arena" | "heroes" | "quests" | "profile">("arena");
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [roadOpen, setRoadOpen] = useState(false);
  const [journeyOpen, setJourneyOpen] = useState(false);

  const refreshMe = useCallback(async () => {
    const [m, p] = await Promise.all([api.me(), api.progress()]);
    setMe(m);
    setProgress(p);
    return m;
  }, []);

  useEffect(() => {
    let off: (() => void) | undefined;
    (async () => {
      try {
        const t0 = Date.now();
        const pictures = Promise.all([preload(BOOT_PICS), Promise.race([warmCast("kesha"), new Promise((r) => window.setTimeout(r, 6000))])]); // start early: they travel while we sign in
        void warmCast("zharko");
        // the board set travels while we sign in, so no match opens empty; a very slow line stops holding the logo after 12 s
        // the juice bar is honest: a third for signing in and the profile, the rest for the pictures
        let art = 0, signed = 0;
        const bar = () => setBoot((b) => Math.max(b, 0.12 + 0.3 * signed + 0.55 * art));
        const board = Promise.race([warmBoardArt((d, n) => { art = d / n; bar(); }), new Promise((r) => window.setTimeout(r, 12000))]);
        await login();
        signed = 0.5; bar();
        const [m, cfg, pr] = await Promise.all([api.me(), api.config(), api.progress()]);
        signed = 1; bar();
        setMe(m);
        setProgress(pr);
        setHeroes(cfg.heroes);
        const sock = new GameSocket();
        sock.onStatus = setNet;
        sockRef.current = sock;
        let pendingDuel = startParam()?.startsWith("duel_") ? startParam()!.slice(5) : null;
        off = sock.on((msg) => {
          if (msg.t === "hello") {
            // reconnect: if the server still has our match, go back into it
            if (msg.active_match_id) sock.send({ t: "match.resync", match_id: msg.active_match_id });
            else if (pendingDuel) sock.send({ t: "invite.accept", code: pendingDuel });
            pendingDuel = null;
            setQueue(null); // the server drops queue tickets when the socket closes
          }
          if (msg.t === "match.state") {
            sock.syncSeq(msg.last_seq);
            setQueue(null);
            setInvite(null);
            setPanel(null);
            setScreen((s) => (s.name === "match" && s.initial.match_id === msg.match_id ? s : { name: "match", initial: msg }));
          }
          if (msg.t === "queue.left") setQueue(null);
          if (msg.t === "invite.created") setInvite(msg.code);
          if (msg.t === "error" && LOBBY_ERRORS[msg.code]) {
            setQueue(null);
            setLobbyError(LOBBY_ERRORS[msg.code]);
          }
        });
        sock.connect();
        // the logo gets to finish its entrance, and the first screen never pops in without its pictures
        await Promise.all([pictures, board, new Promise((r) => window.setTimeout(r, Math.max(0, 1700 - (Date.now() - t0))))]);
        setBoot(1);
        await new Promise((r) => window.setTimeout(r, 420));
        const next: Screen = m.tutorial_done || pendingDuel ? { name: "home" } : { name: "tutorial" };
        setScreen((s) => (s.name === "loading" ? next : s)); // a resumed match may already be on screen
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

  const play = (mode: PlayMode, hero: string, difficulty: string, boss?: string) => {
    const sock = sockRef.current;
    if (!sock) return;
    setLobbyError(null);
    if (mode === "training") {
      setLastStart({ hero, difficulty, boss });
      sock.send(boss ? { t: "training.start", hero, difficulty, boss } : { t: "training.start", hero, difficulty });
    } else {
      if (sock.send({ t: "queue.join", mode, hero })) setQueue({ mode, since: Date.now() });
    }
  };

  if (screen.name === "loading") return <Splash progress={boot} />;
  if (screen.name === "error")
    return (
      <div className="center-screen">
        <Logo small />
        <p className="muted">{screen.message}</p>
        <button className="btn primary" onClick={() => location.reload()}>Спробувати ще раз</button>
      </div>
    );
  if (!me || !sockRef.current) return null;
  const sock = sockRef.current;
  return (
    <>
      {net !== "online" && <div className="net-banner">Відновлюємо з'єднання…</div>}
      {screen.name === "tutorial" && !me.tutorial_done && (
        <Onboarding
          heroes={heroes}
          onDone={async (hero, fightBoss) => {
            await api.prefs({ tutorial_done: true, selected_hero: hero }).catch(() => undefined);
            await refreshMe();
            setScreen({ name: "home" });
            if (fightBoss) {
              firstFight.current = true;
              play("training", hero, "easy", "panda");
            }
          }}
        />
      )}
      {screen.name === "tutorial" && me.tutorial_done && (
        <Tutorial
          heroes={heroes}
          first={!me.tutorial_done}
          current={me.selected_hero}
          onDone={async (hero, startTraining) => {
            const first = !me.tutorial_done;
            await api.prefs(first ? { tutorial_done: true, selected_hero: hero } : { tutorial_done: true }).catch(() => undefined);
            await refreshMe();
            setScreen({ name: "home" });
            if (startTraining) play("training", hero, "easy");
          }}
        />
      )}
      {screen.name === "home" && <div className="menu-bg7" aria-hidden="true" />}
      {screen.name === "home" && tab === "heroes" && progress && (
        <Heroes me={me} heroes={heroes} progress={progress} onChanged={async () => void (await refreshMe())} />
      )}
      {screen.name === "home" && tab === "quests" && progress && (
        <Quests me={me} progress={progress} onChanged={async () => void (await refreshMe())} />
      )}
      {screen.name === "home" && tab === "profile" && progress && (
        <Profile me={me} progress={progress} onChanged={async () => void (await refreshMe())} onPanel={setPanel} />
      )}
      {screen.name === "home" && (
        <nav className="tabbar tab8">
          {([
            ["arena", "Арена", "tab_trophy2"],
            ["heroes", "Удари", "tab_skills"],
            ["quests", "Завдання", "tab_clip2"],
            ["profile", "Профіль", "tab_profile"],
          ] as const).map(([id, label, icon]) => (
            <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)} aria-label={label}>
              <span className="ti"><img src={ui(icon)} alt="" draggable={false} /></span>
              <span>{label}</span>
              {id === "quests" && claimableCount(progress) > 0 && <i className="dot">{claimableCount(progress)}</i>}
            </button>
          ))}
        </nav>
      )}
      {screen.name === "home" && tab === "arena" && (
        <Home
          me={me}
          online={net === "online"}
          error={lobbyError}
          onClearError={() => setLobbyError(null)}
          onPlay={play}
          onPanel={setPanel}
          onTutorial={() => setScreen({ name: "tutorial" })}
          onOpenRoad={() => setRoadOpen(true)}
          onOpenJourney={() => setJourneyOpen(true)}
          onOpenStrikes={() => setTab("heroes")}
        />
      )}
      {screen.name === "home" && panel && (
        <MenuPanel
          panel={panel}
          me={me}
          invite={invite}
          onClose={() => setPanel(null)}
          onTraining={(d) => play("training", me.selected_hero, d)}
          onQuick={() => play("quick", me.selected_hero, "normal")}
          onCreateInvite={() => sock.send({ t: "invite.create", hero: me.selected_hero })}
          onCancelInvite={() => setInvite(null)}
          onJoinInvite={(code) => {
            setLobbyError(null);
            sock.send({ t: "invite.accept", code, hero: me.selected_hero });
          }}
          onMeChanged={refreshMe}
          onOpenDuel={() => setPanel("duel")}
        />
      )}
      {screen.name === "home" && roadOpen && (
        <TrophyRoad me={me} heroes={heroes} onClose={() => setRoadOpen(false)} onChanged={refreshMe} />
      )}
      {screen.name === "home" && journeyOpen && (
        <Journey me={me} heroes={heroes} online={net === "online"} onClose={() => setJourneyOpen(false)}
          onFight={(boss, difficulty) => play("training", me.selected_hero, difficulty, boss)} />
      )}
      {screen.name === "home" && tab === "arena" && queue && (
        <Searching
          mode={queue.mode}
          since={queue.since}
          lang={me.language}
          onCancel={() => {
            sock.send({ t: "queue.leave" });
            setQueue(null);
          }}
          onTraining={() => {
            sock.send({ t: "queue.leave" });
            setQueue(null);
            play("training", me.selected_hero, "normal");
          }}
        />
      )}
      {screen.name === "match" && (
        <MatchScreen
          key={screen.initial.match_id}
          initial={screen.initial}
          sock={sock}
          heroes={heroes}
          me={me}
          onExit={async () => {
            await refreshMe();
            if (firstFight.current) {
              firstFight.current = false;
              setJourneyOpen(false);
              setTab("heroes");
            }
            setScreen({ name: "home" });
          }}
          onRematchTraining={async () => {
            await refreshMe();
            play("training", lastStart?.hero ?? me.selected_hero, lastStart?.difficulty ?? "normal", lastStart?.boss);
          }}
        />
      )}
    </>
  );
}
