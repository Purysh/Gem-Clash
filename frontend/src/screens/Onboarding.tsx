// First launch as a little show: the host greets you, a rival taunts -> the training path
// (3 short solo levels on the real board) -> the first boss. The host (Кеша) is the player's coach and
// never leaves: he shares the stage with the rival, leads the path, and comments every lesson move. Lessons run on a client copy of the rules
// (game/lessonEngine.ts): no opponent, no rewards, nothing stored except "tutorial done".
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { HeroInfo, MatchEvent, PlayerView } from "../api";
import { BoardScene, createBoardGame } from "../game/BoardScene";
import { LessonBoard } from "../game/lessonEngine";
import { HERO_THEME, SKILL_TAG, SkillIcon } from "../heroes";
import { SkillGlyph } from "../icons";
import { sfx } from "../sound";
import { haptic } from "../telegram";
import { BOSSES, HOST } from "./bosses";
import { Fighter, SkillCard } from "./Match";
import { ui } from "./MenuChrome";
import { Puppet, type PuppetMood } from "./Puppet";

const STAGE_W = Math.min(typeof window === "undefined" ? 390 : window.innerWidth, 440);

const STARTERS = ["volt", "inferno", "frost"];
const SKILL_COLOR: Record<string, number> = { inferno: 0, frost: 1, volt: 2, forest: 3, cosmos: 4 };

type Lesson = { id: number; title: string; goal: number; moves: number; tip: string; skill?: boolean; specials?: boolean; seed: number };
const LESSONS: Lesson[] = [
  { id: 0, title: "Перші кроки", goal: 60, moves: 5, seed: 11, tip: "З'єднай три однакові фрукти!" },
  { id: 1, title: "Твій суперудар", goal: 90, moves: 6, seed: 23, skill: true, tip: "Збирай банани: вони заряджають твій удар!" },
  { id: 2, title: "Останні штрихи", goal: 120, moves: 7, seed: 37, specials: true, tip: "З'єднай чотири: буде ніж і ще один хід!" },
];

type Phase =
  | { k: "stage"; line: number }
  | { k: "path"; step: number }
  | { k: "pick" }
  | { k: "lesson"; n: number };

// First launch as agreed with GPT (2026-12-13): hello, the rival's challenge, then the lessons run inside the fight
// itself (same screen as a battle, Kesha hints from his corner), then the real fight. No screens in between.
const STAGE_LINES: { who: "host" | "rival"; text: string }[] = [
  { who: "host", text: "Привіт! Стань чемпіоном ярмарку!" },
  { who: "rival", text: BOSSES[0].taunt },
];
/** Lessons in the order they are played: three in a row, the knife, the super strike. */
const LESSON_ORDER = [0, 2, 1];
const SAVE_KEY = "gc_onboarding_step";
const HOST_ROLE = "ведучий і твій тренер";
const PRAISE = ["Соковито!", "Чудовий хід!", "Отак тримати!", "Красиво ріжеш!"];

export function Onboarding({ heroes, onDone }: { heroes: HeroInfo[]; onDone: (hero: string, fightBoss: boolean) => void }) {
  // the step survives leaving the app: a returning player continues where they stopped
  const saved = useMemo(() => {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as { phase: Phase; hero: string } | null; } catch { return null; }
  }, []);
  const [phase, setPhase] = useState<Phase>(saved && (saved.phase.k === "stage" || saved.phase.k === "lesson") && (saved.phase.k !== "stage" || saved.phase.line < STAGE_LINES.length) ? saved.phase : { k: "stage", line: 0 });
  const [hero, setHero] = useState(saved?.hero ?? "volt");
  useEffect(() => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ phase, hero })); } catch { /* private mode */ }
  }, [phase, hero]);
  const finish = (h: string, boss: boolean) => {
    try { localStorage.removeItem(SAVE_KEY); } catch { /* private mode */ }
    onDone(h, boss);
  };
  const [tries, setTries] = useState(0);
  const skip = () => finish(hero, false);
  const soundLine = useRef(-1);

  if (phase.k === "stage") {
    const L = STAGE_LINES[phase.line];
    const boss = BOSSES[0];
    // line 0 = hello, then straight onto the board; lines 1-2 = the rival's challenge after the lessons
    const last = phase.line + 1 >= STAGE_LINES.length;
    if (phase.line !== soundLine.current) {
      soundLine.current = phase.line;
      if (phase.line === 0) sfx.reward();
      if (phase.line === 1) sfx.ability("inferno");
    }
    const next = () => (last ? setPhase({ k: "lesson", n: LESSON_ORDER[0] }) : setPhase({ k: "stage", line: phase.line + 1 }));
    return (
      <div className="screen ob ob-stage ob8" onClick={next}>
        <StageTimer k={phase.line} ms={3600} onDone={next} />
        <button className="ob-skip" onClick={(e) => { e.stopPropagation(); skip(); }}>Пропустити</button>
        <div className={`ob-spot ${L.who}`} />
        {/* both stay on stage: the one who speaks steps forward, the other waits in the shade */}
        <div className={`ob-duo ${phase.line === 0 ? "solo" : ""}`}>
          <div className={`ob-actor host ${L.who === "host" ? "talk" : ""}`}>
            <Puppet who="kesha" size={phase.line === 0 ? STAGE_W * 0.86 : STAGE_W * 0.56} enter={phase.line === 0 ? "magic" : undefined} mood={phase.line === 1 ? "wow" : "idle"} talkKey={L.who === "host" ? phase.line : undefined} />
          </div>
          {phase.line > 0 && (
            <div className={`ob-actor rival ${L.who === "rival" ? "talk" : ""}`}>
              <Puppet who="zharko" size={STAGE_W * 0.56} enter={phase.line === 1 ? "fire" : undefined} talkKey={L.who === "rival" ? phase.line : undefined} />
            </div>
          )}
        </div>
        <div key={phase.line} className={`ob-bubble ${L.who}`}>
          <b>{L.who === "host" ? <>{HOST.name} <em>{HOST_ROLE}</em></> : <>{boss.name} <em>перший суперник</em></>}</b>
          <p>{L.text}</p>
          <div className="ob-bubble-foot">
            <span className="ob-pips" />
            <small>{last ? "Торкнись: у бій!" : "Торкнись, щоб продовжити"}</small>
          </div>
        </div>
        {phase.line === 0 && <Confetti />}
      </div>
    );
  }

  if (phase.k === "path")
    return (
      <TrainingPath
        step={phase.step}
        hero={hero}
        onPlay={() => (phase.step === 1 ? setPhase({ k: "pick" }) : phase.step < 3 ? setPhase({ k: "lesson", n: phase.step }) : setPhase({ k: "stage", line: 1 }))}
        onSkip={skip}
      />
    );

  if (phase.k === "pick")
    return (
      <div className="screen ob ob-pick">
        <div className="ob-path-host">
          <Puppet who="kesha" size={120} talkKey="pick" />
          <div className="ob-bubble host static side">
            <b>{HOST.name}</b>
            <p>Обери свій перший суперудар. Усі три однаково сильні, а пізніше відкриєш ще три.</p>
          </div>
        </div>
        <div className="pick3" role="radiogroup" aria-label="Перший суперудар">
          {STARTERS.map((h) => (
            <button key={h} role="radio" aria-checked={hero === h} className={hero === h ? "on" : ""}
              style={{ ["--hero" as string]: HERO_THEME[h].color }}
              onClick={() => { haptic("tap"); setHero(h); }}>
              <SkillIcon skill={h} size={52} />
              <span className="ol1">{heroes.find((x) => x.id === h)?.ability_name ?? h}</span>
              <small>{SKILL_TAG[h]}</small>
            </button>
          ))}
        </div>
        <button className="btn primary big" onClick={() => setPhase({ k: "lesson", n: 1 })}>Далі</button>
      </div>
    );

  return (
    <LessonScreen
      key={`${phase.n}-${tries}`}
      lesson={LESSONS[phase.n]}
      hero={hero}
      skillName={heroes.find((x) => x.id === hero)?.ability_name ?? "Суперудар"}
      onWin={() => {
        const i = LESSON_ORDER.indexOf(phase.n);
        if (i + 1 < LESSON_ORDER.length) setPhase({ k: "lesson", n: LESSON_ORDER[i + 1] });
        else finish(hero, true);
      }}
      onRetry={() => setTries((t) => t + 1)}
      onSkip={skip}
    />
  );
}

/** Moves the greeting on by itself, so the first real move comes within seconds; a tap is faster still. */
function StageTimer({ k, ms, onDone }: { k: number; ms: number; onDone: () => void }) {
  const cb = useRef(onDone);
  cb.current = onDone;
  useEffect(() => {
    const t = window.setTimeout(() => cb.current(), ms);
    return () => window.clearTimeout(t);
  }, [k, ms]);
  return null;
}

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => ({ x: Math.random() * 100, d: Math.random() * 1.2, c: ["#ffd23a", "#ff5da2", "#45d4ff", "#4fe38a", "#c77dff"][i % 5], r: Math.random() * 360 })), []);
  return <div className="ob-confetti">{bits.map((b, i) => <i key={i} style={{ left: `${b.x}%`, animationDelay: `${b.d}s`, background: b.c, rotate: `${b.r}deg` }} />)}</div>;
}

/** The vertical path of steps: done steps glow, the current one pulses, the rest are locked. */
function TrainingPath({ step, hero, onPlay, onSkip }: { step: number; hero: string; onPlay: () => void; onSkip: () => void }) {
  const boss = BOSSES[0];
  const nodes = [
    { label: "Перші кроки", icon: <span className="ob-num">1</span> },
    { label: "Твій суперудар", icon: step > 1 ? <SkillGlyph skill={hero} size={44} /> : <span className="ob-num">2</span> },
    { label: "Останні штрихи", icon: <span className="ob-num">3</span> },
    { label: `Бос: ${boss.name}`, icon: <span className="ob-boss-full"><Puppet who="zharko" size={150} mood={step === 3 ? "talk" : "idle"} /></span> },
  ];
  const lines = ["Почнемо з простого: збирай фрукти і набирай очки!", "Чудово! Тепер навчимося бити суперударом.", "Ти швидко вчишся! Лишились особливі фрукти.", `Готовий? ${boss.name} уже чекає на арені!`];
  return (
    <div className="screen ob ob-path">
      <button className="ob-skip" onClick={onSkip}>Пропустити</button>
      <h2 className="ob-path-title ol">Шлях новачка</h2>
      <div className="ob-track">
        {nodes.map((n, i) => (
          <div key={i} className={`ob-node ${i < step ? "done" : i === step ? "now" : "locked"} ${i === 3 ? "boss" : ""}`} style={{ ["--i" as string]: i } as CSSProperties}>
            <div className="ob-disc">{i === 3 ? n.icon : i < step ? <span className="ob-check">✓</span> : i > step ? <span className="ob-lock">🔒</span> : n.icon}</div>
            <b className="ol1">{n.label}</b>
          </div>
        )).reverse()}
      </div>
      <div className="ob-path-host">
        <Puppet who="kesha" size={120} talkKey={step} />
        <div className="ob-bubble host static side" key={step}><b>{HOST.name}</b><p>{lines[step]}</p></div>
      </div>
      <button className="btn primary big ob-play" onClick={onPlay}>{step === 3 ? "У БІЙ!" : "ГРАТИ"}</button>
      <i className="ob-hand" aria-hidden="true">👆</i>
    </div>
  );
}

type Fly = { id: number; x: number; y: number; tx: number; ty: number; color: string };

function LessonScreen({ lesson, hero, skillName, onWin, onRetry, onSkip }: { lesson: Lesson; hero: string; skillName: string; onWin: () => void; onRetry: () => void; onSkip: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BoardScene | null>(null);
  const lb = useMemo(() => {
    const b = new LessonBoard(null, lesson.seed);
    if (lesson.specials) {
      // a ready-made "4 in a row" so the first Arrow appears on the first move
      for (let s = 0; s < 40; s++) {
        const t = new LessonBoard(null, lesson.seed + s);
        [[5, 0], [5, 1], [5, 3]].forEach(([r, c]) => t.set(r, c, 4));
        t.set(4, 2, 4);
        t.set(5, 2, 0);
        if (!t.clusters().length && t.grid[5][4]!.color !== 4) return t;
      }
    }
    return b;
  }, [lesson]);
  if (import.meta.env.DEV) (window as unknown as { __obLesson: LessonBoard }).__obLesson = lb;
  const [score, setScore] = useState(0);
  const [moves, setMoves] = useState(lesson.moves);
  const [charge, setCharge] = useState(0);
  const [intro, setIntro] = useState(true);
  const [hint, setHint] = useState<[number, number][] | null>(null);
  const [popups, setPopups] = useState<{ id: number; text: string; x: number; y: number; gold: boolean }[]>([]);
  const [flies, setFlies] = useState<Fly[]>([]);
  const [shown, setShown] = useState(0);
  const [result, setResult] = useState<"win" | "lose" | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [cast, setCast] = useState(false);
  // the host coaches every move: `say` is his current line, `mood` makes his face hop
  const [say, setSay] = useState<{ text: string; mood: "tip" | "joy" | "alert"; n: number }>({ text: lesson.tip, mood: "tip", n: 0 });
  const coach = (text: string, mood: "tip" | "joy" | "alert" = "tip") => setSay((p) => ({ text, mood, n: p.n + 1 }));
  // joy is a burst: he hops for a moment, then goes back to watching the board
  const [joy, setJoy] = useState(false);
  useEffect(() => {
    if (say.mood !== "joy") return;
    setJoy(true);
    const t = window.setTimeout(() => setJoy(false), 1700);
    return () => window.clearTimeout(t);
  }, [say]);
  const coachMood: PuppetMood = say.mood === "joy" && joy ? "cheer" : say.mood === "alert" ? "point" : "idle";
  const busy = useRef(false);
  const COST = 6;
  const skillColor = SKILL_COLOR[hero] ?? 2;
  const state = useRef({ score: 0, moves: lesson.moves, charge: 0, used: false });

  // score counter rolls up to the real score
  useEffect(() => {
    if (shown === score) return;
    const t = window.setTimeout(() => setShown((s) => Math.min(score, s + Math.max(1, Math.ceil((score - s) / 6)))), 30);
    return () => window.clearTimeout(t);
  }, [shown, score]);

  useEffect(() => {
    const scene = new BoardScene();
    sceneRef.current = scene;
    if (import.meta.env.DEV) Object.assign(window, { __maScene: scene });
    // The intro counts from the moment the board is really drawn: on a slow connection the art arrives late,
    // and a timer started earlier used to unlock an empty board that onReady then locked for good.
    let t = 0;
    scene.onReady = () => {
      scene.setBoard(lb.snapshot());
      scene.interactive = false;
      t = window.setTimeout(() => {
        setIntro(false);
        scene.interactive = !busy.current;
        showHint();
      }, 500);
    };
    scene.onSwap = (a, b) => void play(a, b);
    scene.onTap = (a) => void tap(a);
    scene.onSpecialSelect = (k) => k && coach(k === "bomb" ? "Тисни на Бомбу ще раз, і вона вибухне!" : "Тисни на Ніж ще раз, і він розріже ряд. Або потягни його.", "alert");
    const game = host.current ? createBoardGame(host.current, scene) : null;
    return () => {
      window.clearTimeout(t);
      game?.destroy(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // idle hint: the hand shows a good move after a few quiet seconds
  useEffect(() => {
    if (hint || intro || result) return;
    const t = window.setTimeout(showHint, 5000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hint, intro, result, score]);

  function showHint() {
    const m = lb.bestMove();
    setHint(m);
  }

  const cellXY = (r: number, c: number) => {
    const box = host.current!.getBoundingClientRect();
    return { x: box.left + ((c + 0.5) / 7) * box.width, y: box.top + ((r + 0.5) / 7) * box.height };
  };

  function flyEnergy(cells: [number, number][]) {
    if (!meter.current || !host.current || !cells.length) return;
    const m = meter.current.getBoundingClientRect();
    const tx = m.left + m.width / 2, ty = m.top + m.height / 2;
    const now = Date.now();
    const add = cells.slice(0, 10).map(([r, c], i) => ({ id: now + i, ...cellXY(r, c), tx, ty, color: HERO_THEME[hero]?.color ?? "#ffd23a" }));
    setFlies((f) => [...f, ...add]);
    window.setTimeout(() => setFlies((f) => f.filter((x) => !add.includes(x))), 1100);
  }

  async function runEvent(ev: MatchEvent, gained: { points: number; byColor: number[] }) {
    const scene = sceneRef.current!;
    let pid = Date.now();
    // energy: the skill-coloured fruit fly into the meter as they are cut
    if (lesson.skill && ev.type === "swap") {
      const cells = (ev.steps ?? []).flatMap((s) => s.cleared.filter(([, , p]) => p[0] === skillColor).map(([r, c]) => [r, c] as [number, number]));
      window.setTimeout(() => flyEnergy(cells), 250);
    }
    await scene.playEvent(ev, true, (n, x, y, gold) => {
      const id = ++pid;
      setPopups((p) => [...p, { id, text: `+${n}`, x, y, gold }]);
      window.setTimeout(() => setPopups((p) => p.filter((q) => q.id !== id)), 1000);
    });
    const st = state.current;
    st.score += gained.points;
    if (lesson.skill && ev.type === "swap") st.charge = Math.min(COST, st.charge + gained.byColor[skillColor]);
    setScore(st.score);
    setCharge(st.charge);
    setMoves(st.moves);
    const left = lesson.goal - st.score;
    const madeBlade = ev.type === "swap" && (ev.steps ?? []).some((x) => (x.created ?? []).length > 0);
    if (ev.type === "ability") coach("Оце удар! Так б'є повна шкала.", "joy");
    else if (lesson.skill && !st.used && st.charge >= COST) coach("Шкала повна! Тисни на картку суперудару над полем.", "alert");
    else if (lesson.specials && madeBlade) coach("Є Ніж! Тисни на нього двічі, і він розріже весь ряд.", "alert");
    else if (ev.type === "swap" && ev.extra_move) coach("4 в ряд! Тримай додатковий хід.", "joy");
    else if (left > 0 && gained.points >= 30) coach(`${PRAISE[st.score % PRAISE.length]} Ще ${left} до мети.`, "joy");
    else if (left > 0) coach(lesson.skill && !st.used ? `Збирай фрукти свого кольору: шкала ${st.charge}/${COST}.` : `Ще ${left} очок до мети. Шукай довші ряди!`);
    else if (lesson.skill && !st.used) coach("Очки є! Лишилось зарядити й застосувати суперудар.", "alert");
    // the skill lesson is won only once the skill has been used
    if (st.score >= lesson.goal && (!lesson.skill || st.used)) {
      // no screen between the lessons: a cheer, then the fight simply goes on
      coach(PRAISE[st.score % PRAISE.length], "joy");
      window.setTimeout(() => {
        sfx.win();
        setResult("win");
        window.setTimeout(onWin, 1100);
      }, 400);
      return;
    }
    if (st.moves <= 0 && !(lesson.skill && !st.used && st.charge >= COST)) {
      setResult("lose");
      return;
    }
    busy.current = false;
    scene.interactive = true;
  }

  async function play(a: [number, number], b: [number, number]) {
    if (busy.current) return;
    busy.current = true;
    setHint(null);
    if (!lb.isValidSwap(a, b)) {
      sceneRef.current!.revertPending();
      busy.current = false;
      sceneRef.current!.interactive = true;
      return;
    }
    const res = lb.applySwap(a, b);
    const st = state.current;
    if (!res.extraMove) st.moves -= 1;
    else {
      setToast("Додатковий хід!");
      window.setTimeout(() => setToast(null), 1300);
    }
    await runEvent({ type: "swap", player: 0, a, b, steps: res.steps, points: res.points, extra_move: res.extraMove }, res);
  }

  async function tap(a: [number, number]) {
    if (busy.current || !lb.canTap(a)) {
      sceneRef.current!.interactive = !busy.current;
      return;
    }
    busy.current = true;
    setHint(null);
    const res = lb.applyTap(a);
    state.current.moves -= 1;
    await runEvent({ type: "swap", player: 0, steps: res.steps, points: res.points, extra_move: false }, res);
  }

  async function activate() {
    if (busy.current || state.current.charge < COST) return;
    busy.current = true;
    setHint(null);
    sceneRef.current!.interactive = false;
    state.current.charge = 0;
    state.current.used = true;
    setCharge(0);
    setCast(true);
    sfx.ability(hero);
    haptic("big");
    await new Promise((r) => window.setTimeout(r, 1300));
    setCast(false);
    const res = lb.applySkill(hero);
    await sceneRef.current!.enqueue(async () => sceneRef.current!.skillBlow(hero, parseInt((HERO_THEME[hero]?.color ?? "#ffffff").slice(1), 16)));
    await runEvent({ type: "ability", player: 0, steps: res.steps, points: res.points, ability: hero }, res);
  }

  const ready = lesson.skill && charge >= COST;
  const hintStyle = (): CSSProperties | undefined => {
    if (!hint) return undefined;
    const [[r1, c1], [r2, c2]] = hint;
    return { left: `${((c1 + 0.5) / 7) * 100}%`, top: `${((r1 + 0.5) / 7) * 100}%`, ["--dx" as string]: `${(c2 - c1) * 100}%`, ["--dy" as string]: `${(r2 - r1) * 100}%` } as CSSProperties;
  };

  const stepNo = LESSON_ORDER.indexOf(lesson.id);
  return (
    <div className="screen match m8 ob8l">
      <div className="m8-stage">
        <div className="m8-tools"><button className="ob-skip ob8-skip" onClick={onSkip}>Пропустити</button></div>
        <img className="m8-logo" src={ui("logo")} alt="" draggable={false} />
        <Fighter p={{ name: "Ти", avatar: null } as unknown as PlayerView} active label="" />
        <div className="m8-score" aria-label={`Очки ${shown} з ${lesson.goal}`}>
          <small className="ts">МЕТА</small>
          <div className="sb">
            <div className="s me ts">{shown}</div>
            <div className="s op ts">{lesson.goal}</div>
            <span className="rb8"><em>{stepNo + 1}</em></span>
          </div>
          <div className="rt8">{LESSON_ORDER.map((_, i) => <i key={i} className={`ts ${i < stepNo ? "done" : i === stepNo ? "now" : ""}`}>{i + 1}</i>)}</div>
        </div>
        <Fighter p={{ name: BOSSES[0].name, avatar: null } as unknown as PlayerView} active={false} label="" figure="puppet" right />
      </div>
      <div className="m8-sr">
        <div ref={meter} className={`ob8-card ${lesson.skill ? "" : "off"}`}>
          <SkillCard mine p={{ hero, energy: charge } as PlayerView} cost={COST} ready={!!ready} name={skillName} onUse={() => void activate()} />
          {ready && <i className="ob-hand at-btn" aria-hidden="true">👆</i>}
        </div>
        <div className="m8-moves" aria-label={`Лишилось ходів: ${moves}`}>
          <small className="ts">ХОДИ</small>
          <div>{Array.from({ length: lesson.moves }, (_, i) => <i key={i} className={`me ${i < moves ? "on" : ""}`} />)}</div>
        </div>
      </div>
      <div className={`m8-timer ob8-coach ${say.mood}`}>
        <div className="ob8-kesha"><Puppet who="kesha" size={Math.round(Math.min(window.innerWidth, 520) * 0.27)} mood={coachMood} talkKey={say.n} /></div>
        <div key={`t${say.n}`} className="ob8-say">{say.text}</div>
      </div>
      <div className="board-wrap ob-wrap my-turn">
      <div className="board-box ob-board">
        <div ref={host} className="board" />
        {hint && !intro && !ready && (
          <i className="ob-hand on-board" style={hintStyle()} aria-hidden="true">👆</i>
        )}
        {popups.map((p) => (
          <div key={p.id} className={`popup ${p.gold ? "gold" : ""}`} style={{ left: `${(p.x / 700) * 100}%`, top: `${(p.y / 700) * 100}%` }}>{p.text}</div>
        ))}
        {toast && <div className="toast">{toast}</div>}
      </div>
      </div>
      {flies.map((f) => (
        <i key={f.id} className="ob-energy" style={{ left: f.x, top: f.y, ["--tx" as string]: `${f.tx - f.x}px`, ["--ty" as string]: `${f.ty - f.y}px`, ["--c" as string]: f.color } as CSSProperties} />
      ))}
      {cast && (
        <div className="ob-cast">
          <div className="ob-cast-burst" />
          <div className="ob-cast-ic"><SkillGlyph skill={hero} size={150} /></div>
          <Confetti />
        </div>
      )}
      {result === "lose" && (
        <div className="ob-done lose">
          <b className="ob-done-t">Майже!</b>
          <div className="ob-done-host">
            <Puppet who="kesha" size={128} mood="sad" />
            <div className="ob-bubble host static side"><b>{HOST.name}</b><p>Ходи скінчились, таке буває. Спробуймо ще раз, я підкажу!</p></div>
          </div>
          <button className="btn primary big" onClick={onRetry}>Ще раз</button>
          <button className="link" onClick={onSkip}>Пропустити навчання</button>
        </div>
      )}
    </div>
  );
}
