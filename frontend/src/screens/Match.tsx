import { useEffect, useRef, useState } from "react";
import { UiIcon } from "../icons";
import { cssToInt } from "../game/color";
import type Phaser from "phaser";
import { api, type GameSocket, type HeroInfo, type MatchView, type Me, type PlayerView } from "../api";
import { BoardScene, createBoardGame } from "../game/BoardScene";
import { Avatar, HERO_THEME, SkillIcon } from "../heroes";
import { Flag } from "../flags";
import { haptic, setClosingConfirmation } from "../telegram";
import { sfx } from "../sound";
import { SpecialsHelp } from "./SpecialsHelp";
import { RewardChips } from "./RewardChips";
import { BOSSES, BOSS_LINES, HOST } from "./bosses";
import { fruitUrl } from "../game/fruitSprites";
import { flyCharge, flyScore } from "../game/fly";
import { ui } from "./MenuChrome";
import { Puppet, type PuppetWho } from "./Puppet";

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
  /** The account as it was when the match started: the result screen shows trophy progress from it. */
  me?: Me;
  initial: MatchView;
  sock: GameSocket;
  heroes: HeroInfo[];
  onExit: () => void;
  onRematchTraining: () => void;
};


/** Shown while a special fruit is selected: what the second tap or a drag will do. */
const SP_HINT: Record<string, string> = {
  rh: "Тисни ще раз: Ніж розріже цей ряд. Або потягни його в сусідній.",
  rv: "Тисни ще раз: Кинжал розріже цей стовпець. Або потягни в сусідній.",
  bomb: "Тисни ще раз: Бомба підірве квадрат 3×3. Потягни на ніж: вибух більший.",
  prism: "Потягни на фрукт: зникнуть усі такі. Або тисни ще раз.",
};

const FLAG_TEXT: Record<string, string> = {
  early_forfeit: "Суперник здався на початку: нараховано лише досвід.",
  pair_limit: "Забагато рейтингових ігор із цим суперником за добу: нагороди не нараховано.",
  no_moves: "У матчі не було жодного ходу: нагороди не нараховано.",
};

export function MatchScreen({ initial, sock, heroes, me: account, onExit, onRematchTraining }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BoardScene | null>(null);
  const latest = useRef(initial); // the newest server snapshot: the board is drawn from it when the scene is ready
  const [view, setView] = useState<MatchView>(initial);
  const [shown, setShown] = useState<MatchView>(initial); // HUD trails the animation
  const [toast, setToast] = useState<string | null>(null);
  const [reported, setReported] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [presence, setPresence] = useState<Record<number, boolean>>({});
  const [rematchSent, setRematchSent] = useState(false);
  const [turnBanner, setTurnBanner] = useState<{ id: number; mine: boolean } | null>(null);
  const offset = useRef(initial.server_time_ms - Date.now());
  const [vs, setVs] = useState(initial.state.round === 1 && initial.state.turn_number <= 1 && !initial.state.finished);
  const [help, setHelp] = useState(false);
  const [cut, setCut] = useState<{ id: number; seat: number } | null>(null);
  const [spHint, setSpHint] = useState<string | null>(null);
  const [hammer, setHammer] = useState(false); // the rolling pin is waiting for a fruit
  const energyRef = useRef<number[]>(initial.players.map((p) => p.energy));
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
      const cur = latest.current; // events that came before the scene was ready are already inside this snapshot
      scene.setBoard(cur.state.board);
      scene.setHeat(cur.state.multiplier ?? 1);
      scene.interactive = canMove(cur);
    };
    scene.onSwap = (a, b) => {
      if (!sock.command({ t: "match.swap", match_id: initial.match_id, a, b })) {
        scene.revertPending();
        showToast("Немає з'єднання");
      }
    };
    scene.onTap = (a) => {
      if (!sock.command({ t: "match.tap", match_id: initial.match_id, a })) {
        scene.interactive = true;
        showToast("Немає з'єднання");
      }
    };
    scene.onSpecialSelect = setSpHint;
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
    const off = sock.on((msg) => {
      if (msg.match_id && msg.match_id !== initial.match_id) return;
      const scene = sceneRef.current;
      if (msg.t === "match.event") {
        offset.current = msg.server_time_ms - Date.now();
        latest.current = msg;
        setView(msg);
        const ev = msg.event;
        const mine = ev.player === msg.you;
        let charged = ev.type === "swap" || ev.type === "tap" || ev.type === "hammer" ? Math.max(0, (msg.players[ev.player]?.energy ?? 0) - (energyRef.current[ev.player] ?? 0)) : 0;
        energyRef.current = msg.players.map((q: PlayerView) => q.energy);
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
                // GPT's table: the number flies to the scorer's pill, charge flies into the strike card, in parallel
                const box = host.current?.getBoundingClientRect();
                if (!box) return;
                const px = box.left + (x / 700) * box.width, py = box.top + (y / 700) * box.height;
                const root = host.current?.closest(".match");
                flyScore(`+${n}`, px, py, root?.querySelector(mine ? ".m8-score .s.me" : ".m8-score .s.op") ?? null, gold);
                if (charged > 0) {
                  const fi = SKILL_FRUIT[msg.players[ev.player]?.hero];
                  flyCharge(fi !== undefined ? fruitUrl(`gem_${fi}`) : null, px, py, root?.querySelector(mine ? ".m8-sr .sk6.mine" : ".m8-sr .sk6.op") ?? null, charged, mine ? "#7ff0ff" : "#ff8fd0");
                  charged = 0;
                }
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
        if ((ev.type === "swap" || ev.type === "tap") && ((ev.points ?? 0) >= 80 || ev.extra_move)) {
          react(ev.player, "joy", 250);
          if ((ev.points ?? 0) >= 150) react(1 - ev.player, "hit", 500);
        }
        if (ev.extra_move) showToast("Додатковий хід!");
        if (ev.type === "shuffle") showToast(mine ? "Поле перемішано!" : "Суперник перемішав поле");
        if (ev.type === "hammer" && !mine) showToast("Суперник ударив качалкою");
        if (ev.type === "timeout" && mine) showToast("Час вичерпано");
      } else if (msg.t === "match.state") {
        // resync after reconnect: authoritative snapshot replaces everything
        offset.current = msg.server_time_ms - Date.now();
        sock.syncSeq(msg.last_seq);
        latest.current = msg;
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
  // a long boss name does not fit the name plate: there the boss goes by the nickname ("Професорка")
  const opP: PlayerView = boss ? { ...opRaw, name: boss.name.length > 11 ? boss.name.split(" ")[1] : boss.name, avatar: boss.face, is_bot: false } : opRaw;
  // the host opens a boss fight right after the VS screen
  const [hostLine, setHostLine] = useState(false);
  useEffect(() => {
    if (!boss || !vs) return;
    const a = window.setTimeout(() => setHostLine(true), 2800);
    const b = window.setTimeout(() => setHostLine(false), 5200);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!boss]);
  const abilityReady =
    myTurn && !view.state.ability_used && view.players[me].energy >= (view.state.ability_costs?.[me] ?? view.state.ability_cost);
  const heroInfo = (id: string) => heroes.find((h) => h.id === id);

  let result = null;
  if (shown.state.finished) {
    const r = shown.rewards;
    const outcome = r?.outcome ?? (st.winner === null ? "draw" : st.winner === me ? "win" : "loss");
    result = (
      <div className={`result-overlay r8 ${outcome}`}>
        <div className="r8-rays" aria-hidden="true" />
        <img className="r8-logo" src={ui("logo")} alt="" draggable={false} />
        <div className="r8-title"><img src={ui("laurel")} alt="" /><b className="result-title"><span>{outcome === "win" ? "ПЕРЕМОГА!" : outcome === "loss" ? "ПОРАЗКА" : "НІЧИЯ"}</span></b><img className="flip" src={ui("laurel")} alt="" /></div>
        <div className="r8-duo">
          <div className="r8-me">
            {outcome === "win" && <img className="crown" src={ui("s_crown")} alt="" />}
            <span className="pava8"><img src={meP.avatar || ui("ava")} alt="" draggable={false} referrerPolicy="no-referrer" /></span>
            <small className="pl me ts">{meP.name}</small>
          </div>
          <div className="r8-op">
            {opRaw.is_bot ? <Puppet who={boss?.puppet ?? "zharko"} size={Math.round(Math.min(window.innerWidth, 520) * 0.44)} mood={outcome === "win" ? "sad" : "cheer"} />
              : <span className="pava8 op"><img src={opP.avatar || ui("ava")} alt="" draggable={false} referrerPolicy="no-referrer" /></span>}
            <small className="pl op ts">{opP.name}</small>
          </div>
        </div>
        <div className="result-caps r8-score">
          <div className="me ts"><Counter value={meP.score} from={0} as="b" /></div>
          <i className="vs">VS</i>
          <div className="op ts"><Counter value={opP.score} from={0} as="b" /></div>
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
        {r && account && r.granted.trophies !== undefined && (() => {
          // trophy strip from the picture: what this fight gave and how far the next league is
          const now = Math.max(0, account.trophies + r.granted.trophies);
          const lp = account.league_progress;
          const next = lp?.next != null && now < lp.next ? lp.next : null;
          const floor = lp?.floor ?? 0;
          const pct = next ? Math.max(4, Math.min(100, (100 * (now - floor)) / Math.max(1, next - floor))) : 100;
          return (
            <div className="r8-tro">
              <img src={ui("s_troph2")} alt="" draggable={false} />
              <div>
                <b className="ts">Трофеї: <em className={r.granted.trophies < 0 ? "minus" : ""}>{r.granted.trophies > 0 ? "+" : ""}{r.granted.trophies}</em></b>
                <span className="bar"><i style={{ width: `${pct}%` }} /><u className="ts">{next ? `${now}/${next}` : now}</u></span>
              </div>
            </div>
          );
        })()}
        {r && Object.keys(r.granted).filter((k) => !(account && k === "trophies")).length > 0 && (
          <div className="r8-rew">
            <b className="cap"><img src={ui("gift")} alt="" /><span>Нагороди</span></b>
            <div className="rewards">
              {Object.entries(r.granted).filter(([k]) => !(account && k === "trophies")).map(([k, v], i) => (
                <span key={k} style={{ animationDelay: `${0.5 + i * 0.15}s` }} className="tile">
                  <img src={ui(k === "xp" ? "s_star" : k === "coins" ? "coins" : k === "crystals" ? "gem" : "s_trophy")} alt="" draggable={false} />
                  <b className="ts">{v > 0 ? "+" : ""}{v}{k === "xp" ? " XP" : ""}</b>
                </span>
              ))}
            </div>
          </div>
        )}
        {opP.avatar_custom && opP.user_id != null && (
          reported ? <p className="muted small">Дякуємо, скаргу надіслано.</p> : (
            <button className="link report" onClick={() => {
              setReported(true);
              void api.reportAvatar(opP.user_id!).catch(() => undefined);
            }}>Поскаржитись на аватарку суперника</button>
          )
        )}
        <div className="row r8-row">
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
          <button className="btn go" onClick={onExit}>Продовжити</button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen match m8">
      {result}
      {vs && (
        <div className="vs-intro" onClick={() => setVs(false)}>
          <div className="half l">
            <Avatar url={meP.avatar} name={meP.name} size={124} ring="var(--me)" />
            <b className="ol">{meP.name}</b>
            <span className="vs-meta"><Flag cc={meP.country} size={15} />{!!meP.trophies && <><img src={ui("trophy")} alt="" />{meP.trophies}</>}</span>
            <div className="vs-skill" title={heroInfo(meP.hero)?.ability_name}><SkillIcon skill={meP.hero} size={76} /></div>
          </div>
          <div className="half r">
            <Avatar url={opP.avatar} name={opP.name} bot={opP.is_bot} size={124} ring="var(--op)" />
            <b className="ol">{opP.name}</b>
            {!opRaw.is_bot && <span className="vs-meta"><Flag cc={opP.country} size={15} />{!!opP.trophies && <><img src={ui("trophy")} alt="" />{opP.trophies}</>}</span>}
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
      {/* Match v8 (2026-12-13): the owner's GPT picture one to one. The fair with both sides and the score between them,
          then the charge cards with the move dots, the turn bar and the board. */}
      <div className={`m8-stage ${boss ? "has-boss" : ""}`}>
        <div className="m8-tools">
          <button className="m8-btn" aria-label="Здатися" onClick={() => setConfirmQuit(true)}><img src={ui("back")} alt="" /></button>
          <button className="m8-btn q ts" aria-label="Особливі фрукти" onClick={() => setHelp(true)}>?</button>
        </div>
        <img className="m8-logo" src={ui("logo")} alt="" draggable={false} />
        <Fighter p={meP} active={myTurn} label="" mood={moods[me]} />
        <ScoreBox me={meP.score} op={opP.score} round={st.extra_round ? "+" : String(st.round)}>
          <div className="rt8" aria-label={st.extra_round ? "Додатковий раунд" : `Раунд ${st.round} з ${st.rounds}`}>
            {Array.from({ length: st.rounds }, (_, i) => (
              <i key={i} className={`ts ${i + 1 < st.round || st.extra_round ? "done" : i + 1 === st.round ? "now" : ""}`}>{i + 1}</i>
            ))}
            {(st.multiplier ?? 1) > 1 && <b className="heat-tag">×{st.multiplier}</b>}
          </div>
        </ScoreBox>
        <Fighter
          p={opP}
          active={st.turn_player === 1 - me && !st.finished}
          label={opP.is_bot || (presence[1 - me] ?? opP.online) ? "" : "офлайн"}
          mood={moods[1 - me]}
          figure={boss ? boss.puppet : opRaw.is_bot ? "zharko" : undefined}
          right
        />
      </div>
      <div className="m8-sr">
        <SkillCard
          mine
          p={meP}
          cost={st.ability_costs?.[me] ?? st.ability_cost}
          ready={abilityReady && !sceneRef.current?.isBusy}
          name={heroInfo(meP.hero)?.ability_name ?? "Суперудар"}
          onUse={() => {
            haptic("big");
            sock.command({ t: "match.ability", match_id: view.match_id });
          }}
        />
        <div className="m8-moves" aria-label={`Лишилось ходів: ${view.state.moves_left}`}>
          <small className="ts">ХОДИ</small>
          <div>
            {Array.from({ length: Math.max(st.moves_per_turn, myTurn ? view.state.moves_left : 0) }, (_, i) => <i key={`m${i}`} className={`me ${myTurn && !st.finished && i < view.state.moves_left ? "on" : ""}`} />)}
            {Array.from({ length: Math.max(st.moves_per_turn, !myTurn ? view.state.moves_left : 0) }, (_, i) => <i key={`o${i}`} className={`op ${!myTurn && !st.finished && i < view.state.moves_left ? "on" : ""}`} />)}
          </div>
        </div>
        <SkillCard p={opP} cost={st.ability_costs?.[1 - me] ?? st.ability_cost} ready={false} name={heroInfo(opP.hero)?.ability_name ?? "Суперудар"} />
      </div>
      <div className={`m8-timer ${myTurn ? "mine" : ""}`}>
        <i className="turn-fill" style={{ width: `${(remaining / Math.max(1, view.state.turn_seconds)) * 100}%` }} />
        <span className="turn ts">{myTurn ? `Твій хід • ${remaining}` : `Хід суперника • ${remaining}`}</span>
      </div>
      <div className={`board-wrap ${myTurn || st.finished ? "my-turn" : "op-turn"}`}>
        <div className="board-box">
          <div ref={host} className="board" />
          {hammer ? <div className="sp-hint8" role="status">Торкнись фрукта, який розбити качалкою. Це не забирає хід.</div>
            : spHint && myTurn && SP_HINT[spHint] && <div className="sp-hint8" role="status">{SP_HINT[spHint]}</div>}
          {roundBanner && (
            <div key={roundBanner.id} className={`round-banner ${roundBanner.final ? "final" : ""}`}>
              <b><Letters text={roundBanner.text} /></b>
              {roundBanner.final && (st.multiplier ?? 1) > 1 && <em>×{st.multiplier}</em>}
            </div>
          )}
          {turnBanner && (
            <div key={turnBanner.id} className={`turn-banner ${turnBanner.mine ? "mine" : ""}`}>
              <Letters text={turnBanner.mine ? "Твій хід" : "Хід суперника"} />
            </div>
          )}
          {toast && <div className="toast">{toast}</div>}
          {boss && <BossSay mood={moods[1 - me]} />}
          {boss && hostLine && (
            <div className="m5-say host"><img src={HOST.face} alt="" /><span><b>{HOST.name}</b>Хто більше набере, той і переміг. Успіху, {meP.name}!</span></div>
          )}
        </div>
      </div>
      {meP.perks && (
        <div className="m8-perks">
          {(["shuffle", "hammer"] as const).map((k) => {
            const left = meP.perks!.includes(k);
            const can = left && myTurn && !st.finished && (sceneRef.current?.interactive ?? false);
            return (
              <button key={k} className={`pk8 ${left ? "" : "used"} ${k === "hammer" && hammer ? "armed" : ""}`} disabled={!can && !(k === "hammer" && hammer)}
                aria-label={k === "shuffle" ? "Перемішати поле" : "Качалка: розбити один фрукт"}
                onClick={() => {
                  const scene = sceneRef.current;
                  if (!scene) return;
                  if (k === "shuffle") {
                    scene.interactive = false;
                    if (!sock.command({ t: "match.shuffle", match_id: initial.match_id })) { scene.interactive = true; showToast("Немає з'єднання"); }
                    return;
                  }
                  if (hammer) { scene.pick = null; setHammer(false); return; }
                  setHammer(true);
                  scene.pick = (a) => {
                    setHammer(false);
                    if (!sock.command({ t: "match.hammer", match_id: initial.match_id, a })) { scene.interactive = true; showToast("Немає з'єднання"); }
                  };
                }}>
                <img src={ui(`perk_${k}_me`)} alt="" draggable={false} />
              </button>
            );
          })}
          {(["shuffle", "hammer"] as const).map((k) => (
            <span key={k} className={`pk8 ${opP.perks?.includes(k) ? "" : "used"}`} title="Перк суперника"><img src={ui(`perk_${k}_op`)} alt="" draggable={false} /></span>
          ))}
        </div>
      )}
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

const PUPPET_MOOD: Record<string, "idle" | "cheer" | "sad" | "wow"> = { joy: "cheer", dance: "cheer", hit: "sad", sad: "sad", power: "wow" };

/** One side on the stage: the player's picture in a gold ring, or the rival's figure standing on the fair, with a name plate. */
export function Fighter({ p, active, label, right, mood, figure }: {
  p: PlayerView; active: boolean; label: string; right?: boolean; mood?: { m: string; k: number }; figure?: PuppetWho;
}) {
  const [broken, setBroken] = useState(false);
  const a = Math.min(window.innerWidth, 520) / 941;
  return (
    <div className={`m8-f ${right ? "right" : ""} ${active ? "active" : ""} ${figure ? "fig" : ""}`}>
      <div key={mood?.k} className={`who-ava mood-${mood?.m ?? "idle"}`}>
        {figure ? <Puppet who={figure} size={Math.round(330 * a)} mood={PUPPET_MOOD[mood?.m ?? ""] ?? "idle"} />
          : <span className="pava8"><img src={p.avatar && !broken ? p.avatar : ui("ava")} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setBroken(true)} /></span>}
      </div>
      <div className="nm ts">{!p.is_bot && <Flag cc={p.country} size={11} />}<b>{p.name}</b>{label && <em>{label}</em>}</div>
    </div>
  );
}

/** A journey boss taunts now and then: a short bubble at the top of the board, never over the controls. */
function BossSay({ mood }: { mood?: { m: string; k: number } }) {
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
  return line ? <div key={line.k} className="m5-say boss">{line.text}</div> : null;
}

// which fruit charges each skill (King charges from cascades and specials)
const SKILL_FRUIT: Record<string, number> = { inferno: 0, frost: 1, volt: 2, forest: 3, cosmos: 4 };
const SKILL_TINT: Record<string, string> = { inferno: "red", frost: "orange", volt: "yellow", forest: "green", cosmos: "purple", king: "gold" };

/**
 * A super-strike charge card. Yours is the trigger: when it is full it lights up and a tap fires the strike
 * (no separate button, so the board keeps the room). The opponent's is the same card, read-only.
 */
/** A caption whose letters pop in one after another. */
function Letters({ text }: { text: string }) {
  return <>{[...text].map((ch, i) => <span key={i} className="wl9" style={{ ["--i" as string]: i }}>{ch}</span>)}</>;
}

export function SkillCard({ p, cost, ready, name, onUse, mine, wide }: {
  p: PlayerView; cost: number; ready: boolean; name: string; onUse?: () => void; mine?: boolean; wide?: boolean;
}) {
  const fi = SKILL_FRUIT[p.hero];
  return (
    <button className={`sk6 ${mine ? "mine" : "op"} ${wide ? "wide" : ""} t-${SKILL_TINT[p.hero] ?? "gold"} ${ready ? "ready" : ""}`}
      onClick={() => ready && onUse?.()} disabled={!mine || !ready} aria-label={`${name}: ${Math.min(p.energy, cost)} з ${cost}${ready ? ". Тисни, щоб ударити" : ""}`}>
      <span className="sk6-art"><img src={ui(`sk_${p.hero}`)} alt="" draggable={false} /></span>
      <span className="sk6-info">
        {wide && <b>{name}</b>}
        <span className="sk6-count">
          {fi !== undefined ? <img src={fruitUrl(`gem_${fi}`)} alt="" /> : <i className="sk-star">★</i>}
          <em className="ts">{Math.min(p.energy, cost)}/{cost}</em>
          {ready && <u>ТИСНИ!</u>}
        </span>
        {/* one cell per charge point: a cell lights up as each point arrives (a width in % stayed empty on iPhone) */}
        <span className="sk6-bar cells" style={{ ["--n" as string]: cost }}>
          {Array.from({ length: cost }, (_, k) => <i key={k} className={k < Math.min(p.energy, cost) ? "on" : ""} />)}
        </span>
      </span>
    </button>
  );
}

/** Lessons: the same charge card, wide and alone under the board. */
export function SkillDock({ p, cost, ready, name, onUse }: { p: PlayerView; cost: number; ready: boolean; name: string; onUse: () => void }) {
  return <div className="skill-dock m6-dock"><SkillCard mine wide p={p} cost={cost} ready={ready} name={name} onUse={onUse} /></div>;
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
function ScoreBox({ me, op, round, children }: { me: number; op: number; round?: string; children?: React.ReactNode }) {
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
  return (
    <div className="m8-score" aria-label={`Рахунок ${me} : ${op}`}>
      <small className="ts">РАХУНОК</small>
      <div className="sb">
        <Counter className={`s me ts ${hit?.side === "me" ? "hurt" : ""}`} value={me} />
        <Counter className={`s op ts ${hit?.side === "op" ? "hurt" : ""}`} value={op} />
        {gains.map((g) => <b key={g.id} className={`tug-gain ${g.side} ol1`}>+{g.n}</b>)}
        {round && <span className="rb8"><em>{round}</em></span>}
      </div>
      {children}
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
