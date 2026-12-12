import { useEffect, useRef, useState } from "react";
import { cssToInt } from "../game/color";
import type Phaser from "phaser";
import type { GameSocket, HeroInfo, MatchView, PlayerView } from "../api";
import { BoardScene, createBoardGame } from "../game/BoardScene";
import { HERO_THEME, HeroEmblem } from "../heroes";
import { haptic, setClosingConfirmation } from "../telegram";
import { sfx } from "../sound";
import { RewardChips } from "./RewardChips";

const ERR_TEXT: Record<string, string> = {
  invalid_move: "Такий хід не створює збігу",
  not_your_turn: "Зараз хід суперника",
  not_enough_energy: "Недостатньо енергії",
  ability_already_used: "Здібність уже використана в цій черзі",
  match_finished: "Матч завершено",
  rate_limited: "Забагато дій, зачекайте",
  rematch_not_available: "Реванш уже недоступний",
  opponent_offline: "Суперник вийшов із гри",
};

type Props = {
  initial: MatchView;
  sock: GameSocket;
  heroes: HeroInfo[];
  onExit: () => void;
  onRematchTraining: () => void;
};

const MODE_NAMES: Record<string, string> = {
  ranked: "Рейтинг", quick: "Швидкий", friendly: "Дружній", training: "Тренування",
};

const FLAG_TEXT: Record<string, string> = {
  early_forfeit: "Суперник здався на початку: нараховано лише досвід.",
  pair_limit: "Забагато рейтингових ігор із цим суперником за добу: нагороди не нараховано.",
  no_moves: "У матчі не було жодного ходу: нагороди не нараховано.",
};

export function MatchScreen({ initial, sock, heroes, onExit, onRematchTraining }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BoardScene | null>(null);
  const [view, setView] = useState<MatchView>(initial);
  const [shown, setShown] = useState<MatchView>(initial); // HUD trails the animation
  const [toast, setToast] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [presence, setPresence] = useState<Record<number, boolean>>({});
  const [rematchSent, setRematchSent] = useState(false);
  const [popups, setPopups] = useState<{ id: number; text: string; x: number; y: number; gold: boolean }[]>([]);
  const [turnBanner, setTurnBanner] = useState<{ id: number; mine: boolean } | null>(null);
  const offset = useRef(initial.server_time_ms - Date.now());
  const me = view.you;

  // ------------------------------------------------------------ phaser
  useEffect(() => {
    const scene = new BoardScene();
    sceneRef.current = scene;
    let game: Phaser.Game | null = null;
    scene.onReady = () => {
      scene.setBoard(initial.state.board);
      scene.setHeat(initial.state.multiplier ?? 1);
      scene.interactive = canMove(initial);
    };
    scene.onSwap = (a, b) => {
      if (!sock.command({ t: "match.swap", match_id: initial.match_id, a, b })) {
        scene.revertPending();
        showToast("Немає з'єднання");
      }
    };
    if (host.current) game = createBoardGame(host.current, scene);
    setClosingConfirmation(true);
    return () => {
      setClosingConfirmation(false);
      game?.destroy(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------ socket
  useEffect(() => {
    let pid = 0;
    const off = sock.on((msg) => {
      if (msg.match_id && msg.match_id !== initial.match_id) return;
      const scene = sceneRef.current;
      if (msg.t === "match.event") {
        offset.current = msg.server_time_ms - Date.now();
        setView(msg);
        const ev = msg.event;
        const mine = ev.player === msg.you;
        if (scene) {
          scene.interactive = false;
          if (ev.type === "ability") {
            const hero = msg.players[ev.player]?.hero;
            scene.enqueue(async () => scene.abilitySurge(cssToInt(HERO_THEME[hero]?.color ?? "#ffffff")));
          }
          void scene
            .playEvent(
              ev,
              mine,
              (n, x, y, gold) => {
                const id = ++pid;
                setPopups((p) => [...p, { id, text: `+${n}`, x, y, gold }]);
                window.setTimeout(() => setPopups((p) => p.filter((q) => q.id !== id)), 1000);
              },
              msg.state.gilded_multiplier ?? 3,
            )
            .then(() => {
              scene.setHeat(msg.state.multiplier ?? 1);
              setShown(msg);
              scene.interactive = canMove(msg) && !scene.isBusy;
              if (msg.state.finished) (msg.rewards?.outcome === "win" ? sfx.win : sfx.lose)();
            });
        }
        if (ev.extra_move) showToast("Додатковий хід!");
        if (ev.type === "timeout" && mine) showToast("Час вичерпано");
      } else if (msg.t === "match.state") {
        // resync after reconnect: authoritative snapshot replaces everything
        offset.current = msg.server_time_ms - Date.now();
        sock.syncSeq(msg.last_seq);
        setView(msg);
        setShown(msg);
        scene?.enqueue(async () => {
          scene.setBoard(msg.state.board);
          scene.setHeat(msg.state.multiplier ?? 1);
        });
        if (scene) scene.interactive = canMove(msg);
      } else if (msg.t === "match.presence") {
        setPresence((p) => ({ ...p, [msg.seat]: msg.online }));
      } else if (msg.t === "match.rematch") {
        setView(msg);
        setShown((cur) => ({ ...cur, rematch: msg.rematch }));
      } else if (msg.t === "error" && msg.code) {
        if (["invalid_move", "not_your_turn", "bad_cells"].includes(msg.code)) {
          scene?.revertPending();
          sock.send({ t: "match.resync", match_id: initial.match_id });
        }
        showToast(ERR_TEXT[msg.code] ?? "Помилка: " + msg.code);
        haptic("error");
      } else if (msg.t === "hello") {
        sock.send({ t: "match.resync", match_id: initial.match_id });
      }
    });
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    return () => {
      off();
      window.clearInterval(tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // turn-change banner
  const turnKey = `${shown.state.turn_number}:${shown.state.turn_player}`;
  useEffect(() => {
    if (shown.state.finished) return;
    const mine = shown.state.turn_player === shown.you;
    const id = Date.now();
    setTurnBanner({ id, mine });
    if (mine) {
      sfx.turn();
      haptic("tap");
    }
    const t = window.setTimeout(() => setTurnBanner((b) => (b?.id === id ? null : b)), 1300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey]);

  // test hook for the E2E script (dev builds only, stripped from production)
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __maView: view, __maScene: sceneRef.current });
  }, [view]);

  function canMove(v: MatchView) {
    return !v.state.finished && v.state.turn_player === v.you;
  }

  function showToast(t: string) {
    setToast(t);
    window.setTimeout(() => setToast((cur) => (cur === t ? null : cur)), 1600);
  }

  const st = shown.state;
  const remaining = Math.min(view.state.turn_seconds, Math.max(0, Math.ceil((view.deadline_ms - (now + offset.current)) / 1000)));
  const myTurn = view.state.turn_player === me && !view.state.finished;
  const meP = shown.players[me];
  const opP = shown.players[1 - me];
  const abilityReady =
    myTurn && !view.state.ability_used && view.players[me].energy >= view.state.ability_cost;
  const heroInfo = (id: string) => heroes.find((h) => h.id === id);

  let result = null;
  if (shown.state.finished) {
    const r = shown.rewards;
    const outcome = r?.outcome ?? (st.winner === null ? "draw" : st.winner === me ? "win" : "loss");
    result = (
      <div className={`result-overlay ${outcome}`}>
        <div className="result-title">{outcome === "win" ? "Перемога!" : outcome === "loss" ? "Поразка" : "Нічия"}</div>
        <div className="result-score">
          <div><HeroEmblem hero={meP.hero} size={72} /><Counter value={meP.score} from={0} as="b" /><span>{meP.name}</span></div>
          <div className="vs">:</div>
          <div><HeroEmblem hero={opP.hero} size={72} /><Counter value={opP.score} from={0} as="b" /><span>{opP.name}</span></div>
        </div>
        {st.end_reason === "forfeit" && <p className="muted">Матч завершено здачею.</p>}
        {r?.rating_delta != null && r.rating_delta !== 0 && (
          <p className="muted">Рейтинг навичок: {r.rating_delta > 0 ? "+" : ""}{r.rating_delta}</p>
        )}
        {r?.flags?.map((f) => FLAG_TEXT[f] && <p key={f} className="flag-note">{FLAG_TEXT[f]}</p>)}
        {r?.progress && <ProgressSummary p={r.progress} heroes={heroes} />}
        <div className="rewards">
          {r && Object.entries(r.granted).map(([k, v], i) => (
            <span key={k} style={{ animationDelay: `${0.5 + i * 0.15}s` }} className={`res ${k === "xp" ? "xp" : k === "coins" ? "coin" : k === "crystals" ? "gem" : "trophy"}`}>
              {v > 0 ? "+" : ""}{v} {k === "xp" ? "XP" : ""}
            </span>
          ))}
        </div>
        <div className="row">
          {shown.mode === "training" ? (
            <button className="btn primary" onClick={onRematchTraining}>Реванш</button>
          ) : (
            <button
              className="btn primary"
              disabled={rematchSent || !shown.rematch?.available}
              onClick={() => {
                setRematchSent(true);
                sock.send({ t: "match.rematch", match_id: shown.match_id });
              }}
            >
              {!shown.rematch?.available
                ? "Реванш недоступний"
                : rematchSent
                  ? "Чекаємо суперника…"
                  : shown.rematch.requested.includes(1 - me)
                    ? "Прийняти реванш"
                    : "Реванш"}
            </button>
          )}
          <button className="btn" onClick={onExit}>На головну</button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen match">
      {result}
      <div className="duel-head">
        <PlayerSide p={meP} active={myTurn} cost={st.ability_cost} label="ВИ" />
        <div className="duel-score">
          <div className="duel-round">
            {st.extra_round ? "Дод. раунд" : `Раунд ${st.round}/${st.rounds}`}
          </div>
          <div className="duel-pills">
            <Counter className="pill me" value={meP.score} />
            <Counter className="pill op" value={opP.score} />
          </div>
          <div className="duel-tags">
            <b className="mode-tag">{MODE_NAMES[view.mode] ?? view.mode}</b>
            {(st.multiplier ?? 1) > 1 && <b className="heat-tag">ГАРТ ×{st.multiplier}</b>}
          </div>
        </div>
        <PlayerSide
          p={opP}
          active={st.turn_player === 1 - me && !st.finished}
          cost={st.ability_cost}
          label={opP.is_bot ? "БОТ" : (presence[1 - me] ?? opP.online) ? "" : "НЕ В МЕРЕЖІ"}
          right
        />
      </div>
      <div className={`turn-strip ${myTurn ? "mine" : ""}`}>
        <div className="turn-fill" style={{ width: `${(remaining / Math.max(1, view.state.turn_seconds)) * 100}%` }} />
        <span className="turn">{myTurn ? "Ваш хід" : "Хід суперника"}</span>
        <span className="moves">
          {Array.from({ length: Math.max(st.moves_per_turn, view.state.moves_left) }, (_, i) => (
            <i key={i} className={i < view.state.moves_left ? "on" : ""} />
          ))}
        </span>
        <span className={`timer ${remaining <= 5 ? "low" : ""}`}>{remaining}с</span>
      </div>
      <div className="board-wrap">
        <div className="board-box">
          <div ref={host} className="board" />
          {popups.map((p) => (
            <div key={p.id} className={`popup ${p.gold ? "gold" : ""}`} style={{ left: `${(p.x / 700) * 100}%`, top: `${(p.y / 700) * 100}%` }}>{p.text}</div>
          ))}
          {turnBanner && (
            <div key={turnBanner.id} className={`turn-banner ${turnBanner.mine ? "mine" : ""}`}>
              {turnBanner.mine ? "Ваш хід" : "Хід суперника"}
            </div>
          )}
          {toast && <div className="toast">{toast}</div>}
        </div>
      </div>
      <div className="actions">
        <button
          className={`btn ability ${abilityReady ? "ready" : ""}`}
          disabled={!abilityReady || !!sceneRef.current?.isBusy}
          style={{ ["--hero" as string]: HERO_THEME[meP.hero]?.color }}
          onClick={() => {
            haptic("big");
            sock.command({ t: "match.ability", match_id: view.match_id });
          }}
        >
          {heroInfo(meP.hero)?.ability_name ?? "Здібність"}
        </button>
        <button className="btn ghost" onClick={() => setConfirmQuit(true)}>Здатися</button>
      </div>
      {confirmQuit && (
        <div className="modal-bg">
          <div className="modal">
            <h2>Здатися?</h2>
            <p>Матч буде зараховано як поразку.</p>
            <div className="row">
              <button className="btn" onClick={() => setConfirmQuit(false)}>Грати далі</button>
              <button
                className="btn danger"
                onClick={() => {
                  setConfirmQuit(false);
                  sock.command({ t: "match.forfeit", match_id: view.match_id });
                }}
              >
                Здатися
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PlayerSide({ p, active, cost, label, right }: { p: PlayerView; active: boolean; cost: number; label: string; right?: boolean }) {
  const theme = HERO_THEME[p.hero];
  return (
    <div className={`duel-side ${right ? "right" : ""} ${active ? "active" : ""}`} style={{ ["--hero" as string]: theme?.color }}>
      <div className="duel-avatar"><HeroEmblem hero={p.hero} size={64} /></div>
      <div className="pb-name">{p.name}</div>
      {label && <em className="pb-label">{label}</em>}
      <div className="energy" title={`Енергія ${p.energy}/${cost}`}>
        {Array.from({ length: cost }, (_, i) => <i key={i} className={i < p.energy ? "on" : ""} />)}
      </div>
    </div>
  );
}

function ProgressSummary({ p, heroes }: { p: import("../api").MatchProgress; heroes: HeroInfo[] }) {
  const name = (id: string) => heroes.find((h) => h.id === id)?.name ?? id;
  return (
    <div className="progress-summary">
      {p.mastery && (
        <div>
          Майстерність {name(p.mastery.hero)}: +{p.mastery.gain}
          {p.mastery.level_up && <b> · рівень {p.mastery.level}!</b>}
          {Object.keys(p.mastery_rewards).length > 0 && <> <RewardChips r={p.mastery_rewards} /></>}
        </div>
      )}
      {p.level_ups.length > 0 && (
        <div><b>Новий рівень акаунта: {p.level_ups[p.level_ups.length - 1]}!</b> <RewardChips r={p.level_rewards} /></div>
      )}
      {p.unlocked.map((h) => <div key={h}><b>Відкрито героя: {name(h)}!</b></div>)}
      {p.quests_completed.map((q) => <div key={q}>Завдання виконано: {q}</div>)}
    </div>
  );
}

/** Number that rolls to its new value and bumps when it grows. */
function Counter({ value, from, className, as = "div" }: { value: number; from?: number; className?: string; as?: "div" | "b" }) {
  const [shown, setShown] = useState(from ?? value);
  const [bump, setBump] = useState(0);
  const cur = useRef(from ?? value);
  useEffect(() => {
    const start = cur.current;
    if (start === value) return;
    if (value > start) setBump((b) => b + 1);
    const t0 = performance.now();
    const dur = Math.min(900, 250 + Math.abs(value - start) * 2);
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const v = Math.round(start + (value - start) * (1 - Math.pow(1 - k, 3)));
      cur.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  const Tag = as;
  return <Tag key={bump} className={`${className ?? ""} counter ${bump ? "bump" : ""}`}>{shown}</Tag>;
}
