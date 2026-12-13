import { useEffect, useRef, useState } from "react";
import { UiIcon } from "../icons";
import { cssToInt } from "../game/color";
import type Phaser from "phaser";
import { api, type GameSocket, type HeroInfo, type MatchView, type PlayerView } from "../api";
import { BoardScene, createBoardGame } from "../game/BoardScene";
import { Avatar, HERO_THEME, SkillIcon } from "../heroes";
import { haptic, setClosingConfirmation } from "../telegram";
import { sfx } from "../sound";
import { SpecialsHelp } from "./SpecialsHelp";
import { RewardChips } from "./RewardChips";
import { BOSSES, BOSS_LINES, HOST } from "./bosses";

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
  const [reported, setReported] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [presence, setPresence] = useState<Record<number, boolean>>({});
  const [rematchSent, setRematchSent] = useState(false);
  const [popups, setPopups] = useState<{ id: number; text: string; x: number; y: number; gold: boolean }[]>([]);
  const [turnBanner, setTurnBanner] = useState<{ id: number; mine: boolean } | null>(null);
  const offset = useRef(initial.server_time_ms - Date.now());
  const [vs, setVs] = useState(initial.state.round === 1 && initial.state.turn_number <= 1 && !initial.state.finished);
  const [help, setHelp] = useState(false);
  const [cut, setCut] = useState<{ id: number; seat: number } | null>(null);
  const [moods, setMoods] = useState<Record<number, { m: "joy" | "hit" | "power"; k: number }>>({});
  const react = (seat: number, m: "joy" | "hit" | "power", delay = 0) =>
    window.setTimeout(() => setMoods((x) => ({ ...x, [seat]: { m, k: Date.now() + seat } })), delay);
  useEffect(() => {
    if (!vs) return;
    const t = window.setTimeout(() => setVs(false), 2200);
    return () => window.clearTimeout(t);
  }, [vs]);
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
            const cid = Date.now();
            setCut({ id: cid, seat: ev.player });
            window.setTimeout(() => setCut((c) => (c?.id === cid ? null : c)), 1150);
            react(ev.player, "power");
            react(1 - ev.player, "hit", 900);
            const hero = msg.players[ev.player]?.hero;
            sfx.ability(hero);
            scene.enqueue(async () => scene.skillBlow(hero, cssToInt(HERO_THEME[hero]?.color ?? "#ffffff")));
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
        if (ev.type === "swap" && ((ev.points ?? 0) >= 80 || ev.extra_move)) {
          react(ev.player, "joy", 250);
          if ((ev.points ?? 0) >= 150) react(1 - ev.player, "hit", 500);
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

  // round banner ("Раунд 2", the last one "Фінал ×2"), then the turn-change banner
  const turnKey = `${shown.state.turn_number}:${shown.state.turn_player}`;
  const lastRound = useRef(0);
  const [roundBanner, setRoundBanner] = useState<{ id: number; text: string; final: boolean } | null>(null);
  useEffect(() => {
    if (shown.state.finished) return;
    const s0 = shown.state;
    const newRound = s0.round !== lastRound.current;
    lastRound.current = s0.round;
    const ts: number[] = [];
    let delay = 0;
    if (newRound) {
      const final = !!s0.extra_round || s0.round === s0.rounds;
      const rid = Date.now() + 1;
      const startIn = vs ? 2300 : 0;
      ts.push(window.setTimeout(() => setRoundBanner({ id: rid, final, text: s0.extra_round ? "Дод. раунд" : final ? "Фінал" : `Раунд ${s0.round}` }), startIn));
      ts.push(window.setTimeout(() => setRoundBanner((b) => (b?.id === rid ? null : b)), startIn + 1300));
      delay = startIn + 1300;
    }
    const mine = s0.turn_player === shown.you;
    const id = Date.now();
    ts.push(window.setTimeout(() => {
      setTurnBanner({ id, mine });
      if (mine) {
        sfx.turn();
        haptic("tap");
      }
    }, delay));
    ts.push(window.setTimeout(() => setTurnBanner((b) => (b?.id === id ? null : b)), delay + 1300));
    return () => ts.forEach((t) => window.clearTimeout(t));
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
  const opRaw = shown.players[1 - me];
  // a named boss of the journey shows its face instead of the robot
  const boss = opRaw.is_bot ? BOSSES.find((b) => b.name === opRaw.name) : undefined;
  const opP: PlayerView = boss ? { ...opRaw, avatar: boss.face, is_bot: false } : opRaw;
  // the host opens a boss fight right after the VS screen
  const [hostLine, setHostLine] = useState(false);
  useEffect(() => {
    if (!boss || !vs) return;
    const a = window.setTimeout(() => setHostLine(true), 2300);
    const b = window.setTimeout(() => setHostLine(false), 5200);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!boss]);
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
        <div className={`res-ava ${outcome}`}>
          {outcome === "win" && <span className="crown">👑</span>}
          <Avatar url={meP.avatar} name={meP.name} skill={meP.hero} size={150} ring={outcome === "loss" ? "#8a7fb0" : "linear-gradient(180deg,#ffe14d,#ff9d00)"} />
        </div>
        <div className="result-caps ol1">
          <div className="me"><Avatar url={meP.avatar} name={meP.name} size={34} ring="var(--me)" /><Counter value={meP.score} from={0} as="b" /><small>{meP.name}</small></div>
          <div className="op"><Avatar url={opP.avatar} name={opP.name} bot={opP.is_bot} size={34} ring="var(--op)" /><Counter value={opP.score} from={0} as="b" /><small>{opP.name}</small></div>
        </div>
        {st.end_reason === "forfeit" && <p className="muted">Матч завершено здачею.</p>}
        {r?.rating_delta != null && r.rating_delta !== 0 && (
          <p className="muted">Рейтинг навичок: {r.rating_delta > 0 ? "+" : ""}{r.rating_delta}</p>
        )}
        {r?.flags?.map((f) => FLAG_TEXT[f] && <p key={f} className="flag-note">{FLAG_TEXT[f]}</p>)}
        {r?.bonus && (r.bonus.daily_coins || r.bonus.streak_coins || r.bonus.streak >= 2) ? (
          <div className="bonus-lines ol1">
            {r.bonus.streak >= 2 && <span className="bl streak"><UiIcon name="fire" size={18} /> Серія перемог: {r.bonus.streak}{r.bonus.streak_coins ? ` · +${r.bonus.streak_coins} монет` : ""}</span>}
            {r.bonus.daily_coins ? <span className="bl daily"><UiIcon name="sun" size={18} /> Перемога дня {r.bonus.daily_wins}: +{r.bonus.daily_coins} монет{r.bonus.daily_crystals ? ` і +${r.bonus.daily_crystals} 💎` : ""}</span> : null}
          </div>
        ) : null}
        {r?.progress && <ProgressSummary p={r.progress} heroes={heroes} />}
        <div className="rewards">
          {r && Object.entries(r.granted).map(([k, v], i) => (
            <span key={k} style={{ animationDelay: `${0.5 + i * 0.15}s` }} className={`res ${k === "xp" ? "xp" : k === "coins" ? "coin" : k === "crystals" ? "gem" : "trophy"}`}>
              {v > 0 ? "+" : ""}{v} {k === "xp" ? "XP" : ""}
            </span>
          ))}
        </div>
        {opP.avatar_custom && opP.user_id != null && (
          reported ? <p className="muted small">Дякуємо, скаргу надіслано.</p> : (
            <button className="link report" onClick={() => {
              setReported(true);
              void api.reportAvatar(opP.user_id!).catch(() => undefined);
            }}>Поскаржитись на аватарку суперника</button>
          )
        )}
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
      {vs && (
        <div className="vs-intro" onClick={() => setVs(false)}>
          <div className="half l">
            <Avatar url={meP.avatar} name={meP.name} size={124} ring="var(--me)" />
            <b className="ol">{meP.name}</b>
            <div className="vs-skill" title={heroInfo(meP.hero)?.ability_name}><SkillIcon skill={meP.hero} size={76} /></div>
          </div>
          <div className="half r">
            <Avatar url={opP.avatar} name={opP.name} bot={opP.is_bot} size={124} ring="var(--op)" />
            <b className="ol">{opP.name}</b>
            <div className="vs-skill" title={heroInfo(opP.hero)?.ability_name}><SkillIcon skill={opP.hero} size={76} /></div>
          </div>
          <div className="vs-t">VS</div>
        </div>
      )}
      {cut && (
        <div key={cut.id} className={`cutin ${cut.seat === me ? "" : "right"}`}>
          <div className="band" style={{ background: cut.seat === me ? "var(--me)" : "var(--op)" }} />
          <div className="cut-ic"><SkillIcon skill={shown.players[cut.seat].hero} size={150} /></div>
          <div className="ctext">
            <div className="cname">{heroInfo(shown.players[cut.seat].hero)?.ability_name}!</div>
            <div className="cwho ol1">{shown.players[cut.seat].name}</div>
          </div>
        </div>
      )}
      <div className="stage">
        <div className="awning" />
        <div className="spot l" /><div className="spot r" />
        <div className="floor" />
        <div className="top">
          <Who p={meP} active={myTurn} label="ВИ" grad="var(--me)" mood={moods[me]} />
          <div className="scorebox">
            <div className="round ol1">{MODE_NAMES[view.mode] ?? view.mode}</div>
            <div className="rtabs" aria-label={st.extra_round ? "Додатковий раунд" : `Раунд ${st.round} з ${st.rounds}`}>
              {Array.from({ length: st.rounds }, (_, i) => (
                <i key={i} className={`${i + 1 < st.round || st.extra_round ? "done" : i + 1 === st.round ? "now" : ""} ${i + 1 === st.rounds ? "fin" : ""}`}>{i + 1}</i>
              ))}
              {st.extra_round && <i className="now fin">+</i>}
            </div>
            {(st.multiplier ?? 1) > 1 && <b className="heat-tag">ГАРТ ×{st.multiplier}</b>}
          </div>
          <Who
            p={opP}
            active={st.turn_player === 1 - me && !st.finished}
            label={opP.is_bot ? "БОТ" : (presence[1 - me] ?? opP.online) ? "" : "НЕ В МЕРЕЖІ"}
            mood={moods[1 - me]}
            grad="var(--op)"
            right
            noAva={!!boss}
          />
        </div>
        <Tug me={meP.score} op={opP.score} meName={meP.name} />
        {boss && <BossOnStage src={boss.src} name={boss.name} mood={moods[1 - me]} active={st.turn_player === 1 - me && !st.finished} />}
        {boss && hostLine && (
          <div className="host-intro">
            <img src={HOST.src} alt={HOST.name} />
            <div className="hi-bubble"><b>{HOST.name}</b>Хто більше набере, той і переміг. Успіху, {meP.name}!</div>
          </div>
        )}
        <button className="quit3" aria-label="Здатися" onClick={() => setConfirmQuit(true)}><UiIcon name="flag" size={18} /></button>
      </div>
      <div className="cards3">
        <div className="mdots" aria-label="Ходи в черзі">
          <div className="me">{Array.from({ length: st.moves_per_turn }, (_, i) => <i key={i} className={myTurn && i < view.state.moves_left ? "on" : ""} />)}</div>
          <div className="op">{Array.from({ length: st.moves_per_turn }, (_, i) => <i key={i} className={!myTurn && !st.finished && i < view.state.moves_left ? "on" : ""} />)}</div>
        </div>
        <HeroCard p={opP} cost={st.ability_cost} right title={heroInfo(opP.hero)?.ability_name ?? ""} />
      </div>
      <div className={`turn-strip ${myTurn ? "mine" : ""}`}>
        <div className="turn-fill" style={{ width: `${(remaining / Math.max(1, view.state.turn_seconds)) * 100}%` }} />
        <span className="turn">{myTurn ? `ВАШ ХІД · ${remaining}` : `Хід суперника · ${remaining}`}</span>
        <button className="sp-q ol1" aria-label="Особливі фрукти" onClick={() => setHelp(true)}>?</button>
      </div>
      <div className={`board-wrap ${myTurn || st.finished ? "my-turn" : "op-turn"}`}>
        <div className="board-box">
          <div ref={host} className="board" />
          {popups.map((p) => (
            <div key={p.id} className={`popup ${p.gold ? "gold" : ""}`} style={{ left: `${(p.x / 700) * 100}%`, top: `${(p.y / 700) * 100}%` }}>{p.text}</div>
          ))}
          {roundBanner && (
            <div key={roundBanner.id} className={`round-banner ${roundBanner.final ? "final" : ""}`}>
              <b>{roundBanner.text}</b>
              {roundBanner.final && (st.multiplier ?? 1) > 1 && <em>×{st.multiplier}</em>}
            </div>
          )}
          {turnBanner && (
            <div key={turnBanner.id} className={`turn-banner ${turnBanner.mine ? "mine" : ""}`}>
              {turnBanner.mine ? "Ваш хід" : "Хід суперника"}
            </div>
          )}
          {toast && <div className="toast">{toast}</div>}
        </div>
      </div>
      <SkillDock
        p={meP}
        cost={st.ability_cost}
        ready={abilityReady && !sceneRef.current?.isBusy}
        name={heroInfo(meP.hero)?.ability_name ?? "Суперудар"}
        onUse={() => {
          haptic("big");
          sock.command({ t: "match.ability", match_id: view.match_id });
        }}
      />
      {help && <SpecialsHelp onClose={() => setHelp(false)} />}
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

function Who({ p, active, label, grad, right, mood, noAva }: {
  p: PlayerView; active: boolean; label: string; grad: string; right?: boolean; mood?: { m: string; k: number }; noAva?: boolean;
}) {
  return (
    <div className={`who ${right ? "right" : ""} ${active ? "active" : ""} ${noAva ? "no-ava" : ""}`}>
      <div key={mood?.k} className={`who-ava mood-${mood?.m ?? "idle"}`}>
        <Avatar url={p.avatar} name={p.name} bot={p.is_bot} skill={p.hero} size={64} ring={grad} className={active ? "on" : ""} />
      </div>
      <div className="nm"><b className="ol1">{p.name}</b>{label && <em className="ol1">{label}</em>}</div>
    </div>
  );
}

/** A journey boss stands on the stall at full height: breathes, reacts and taunts. */
function BossOnStage({ src, name, mood, active }: { src: string; name: string; mood?: { m: string; k: number }; active: boolean }) {
  const [line, setLine] = useState<{ k: number; text: string } | null>({ k: 0, text: BOSS_LINES.start[0] });
  useEffect(() => {
    const t = window.setTimeout(() => setLine(null), 2600);
    return () => window.clearTimeout(t);
  }, [line?.k]);
  useEffect(() => {
    if (!mood) return;
    const pool = BOSS_LINES[mood.m as keyof typeof BOSS_LINES] ?? BOSS_LINES.joy;
    // not every reaction speaks, so the boss does not chatter
    if (mood.m === "power" || mood.k % 2 === 0) setLine({ k: mood.k, text: pool[mood.k % pool.length] });
  }, [mood?.k]);
  return (
    <div className={`boss-stage ${active ? "active" : ""}`} aria-label={name}>
      <img key={`f${mood?.k ?? 0}`} className={`boss-fig mood-${mood?.m ?? "idle"}`} src={src} alt="" draggable={false} />
      {line && <div key={`s${line.k}`} className="boss-say">{line.text}</div>}
    </div>
  );
}

function HeroCard({ p, cost, ready, onUse, title, right }: { p: PlayerView; cost: number; ready?: boolean; onUse?: () => void; title: string; right?: boolean }) {
  const pct = Math.min(100, (100 * p.energy) / Math.max(1, cost));
  const Tag = onUse ? "button" : "div";
  return (
    <Tag
      className={`card3 ${right ? "right" : ""} ${ready ? "ready" : ""}`}
      {...(onUse ? { onClick: () => ready && onUse(), disabled: !ready, "aria-label": `${title}: ${p.energy}/${cost}` } : { title: `${title}: ${p.energy}/${cost}` })}
    >
      <SkillIcon skill={p.hero} size={46} className="face" />
      <div className="c-main"><b className="ol1">{p.energy}/{cost}</b><span className="c-bar"><i style={{ width: `${pct}%` }} /></span></div>
    </Tag>
  );
}

// which fruit charges each skill (King charges from cascades and specials)
const SKILL_FRUIT: Record<string, number> = { inferno: 0, frost: 1, volt: 2, forest: 3, cosmos: 4 };
const SKILL_TINT: Record<string, string> = { inferno: "red", frost: "orange", volt: "yellow", forest: "green", cosmos: "purple", king: "gold" };

/** The player's super-strike card under the board (owner's mockup, 2026-12-13): framed in its fruit colour, charge count, bar, and a big «Активувати». */
function SkillDock({ p, cost, ready, name, onUse }: { p: PlayerView; cost: number; ready: boolean; name: string; onUse: () => void }) {
  const pct = Math.min(100, (100 * p.energy) / Math.max(1, cost));
  const fi = SKILL_FRUIT[p.hero];
  const base = import.meta.env.BASE_URL ?? "/";
  return (
    <div className="skill-dock">
      <button className={`sk-card t-${SKILL_TINT[p.hero] ?? "gold"} ${ready ? "ready" : ""}`} onClick={() => ready && onUse()} disabled={!ready} aria-label={`${name}: ${p.energy}/${cost}`}>
        <span className="sk-art"><SkillIcon skill={p.hero} size={54} /></span>
        <span className="sk-info">
          <b className="ol1">{name}</b>
          <span className="sk-count">
            {fi !== undefined ? <img src={`${base}fruits/gem_${fi}.png`} alt="" /> : <i className="sk-star">★</i>}
            <em className="ol1">{Math.min(p.energy, cost)}/{cost}</em>
          </span>
          <span className="sk-bar"><i style={{ width: `${pct}%` }} /></span>
        </span>
      </button>
      <button className={`btn-activate ${ready ? "ready" : ""}`} onClick={() => ready && onUse()} disabled={!ready}>
        <span className="ol1">Активувати</span>
      </button>
    </div>
  );
}

function ProgressSummary({ p, heroes }: { p: import("../api").MatchProgress; heroes: HeroInfo[] }) {
  const name = (id: string) => heroes.find((h) => h.id === id)?.ability_name ?? id;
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
      {p.unlocked.map((h) => <div key={h}><b>Відкрито скіл «{name(h)}»!</b></div>)}
      {p.quests_completed.map((q) => <div key={q}>Завдання виконано: {q}</div>)}
    </div>
  );
}

/** Number that rolls to its new value and bumps when it grows. */
/** Juice tug-of-war: both scores, a bar that shifts toward the leader, flying "+N" on every gain. */
function Tug({ me, op, meName }: { me: number; op: number; meName: string }) {
  const prev = useRef({ me, op });
  const [gains, setGains] = useState<{ id: number; side: "me" | "op"; n: number }[]>([]);
  const [hit, setHit] = useState<{ side: "me" | "op"; k: number } | null>(null);
  useEffect(() => {
    const add: { id: number; side: "me" | "op"; n: number }[] = [];
    if (me > prev.current.me) add.push({ id: Date.now() + Math.random(), side: "me", n: me - prev.current.me });
    if (op > prev.current.op) add.push({ id: Date.now() + Math.random(), side: "op", n: op - prev.current.op });
    prev.current = { me, op };
    if (!add.length) return;
    setGains((g) => [...g.slice(-4), ...add]);
    const last = add[add.length - 1];
    setHit({ side: last.side === "me" ? "op" : "me", k: last.id });
    const ids = add.map((a) => a.id);
    window.setTimeout(() => setGains((g) => g.filter((x) => !ids.includes(x.id))), 1300);
  }, [me, op]);
  const pct = Math.max(8, Math.min(92, (100 * (me + 50)) / (me + op + 100)));
  const lead = me - op;
  return (
    <div className="tug" aria-label={`Рахунок ${me} : ${op}`}>
      <div className="tug-row">
        <Counter className="tug-num me ol" value={me} />
        <div className="tug-bar">
          <i className={`tb me ${hit?.side === "me" ? "hurt" : ""}`} key={`m${hit?.side === "me" ? hit.k : 0}`} style={{ width: `${pct}%` }} />
          <i className={`tb op ${hit?.side === "op" ? "hurt" : ""}`} key={`o${hit?.side === "op" ? hit.k : 0}`} style={{ width: `${100 - pct}%` }} />
          <span className="knot" style={{ left: `${pct}%` }} />
        </div>
        <Counter className="tug-num op ol" value={op} />
        {gains.map((g) => <b key={g.id} className={`tug-gain ${g.side} ol1`}>+{g.n}</b>)}
      </div>
      <div className={`tug-lead ol1 ${lead > 0 ? "up" : lead < 0 ? "down" : ""}`}>
        {lead > 0 ? `${meName || "Ви"} попереду на ${lead}` : lead < 0 ? `Суперник попереду на ${-lead}` : "Рівний рахунок"}
      </div>
    </div>
  );
}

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
