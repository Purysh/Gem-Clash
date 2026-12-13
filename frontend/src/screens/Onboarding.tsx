// First launch as a little show: splash -> the host greets you, a rival taunts -> the training path
// (3 short solo levels on the real board) -> the first boss. Lessons run on a client copy of the rules
// (game/lessonEngine.ts): no opponent, no rewards, nothing stored except "tutorial done".
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { HeroInfo, MatchEvent } from "../api";
import { BoardScene, createBoardGame } from "../game/BoardScene";
import { LessonBoard } from "../game/lessonEngine";
import { HERO_THEME, SKILL_TAG, SkillIcon } from "../heroes";
import { SkillGlyph } from "../icons";
import { sfx } from "../sound";
import { haptic } from "../telegram";
import { BOSSES, HOST } from "./bosses";

const BASE = import.meta.env.BASE_URL ?? "/";
const STARTERS = ["volt", "inferno", "frost"];
const SKILL_COLOR: Record<string, number> = { inferno: 0, frost: 1, volt: 2, forest: 3, cosmos: 4 };

type Lesson = { id: number; title: string; goal: number; moves: number; tip: string; skill?: boolean; specials?: boolean; seed: number };
const LESSONS: Lesson[] = [
  { id: 0, title: "Перші кроки", goal: 60, moves: 5, seed: 11, tip: "Проведи пальцем, щоб поставити 3 однакові фрукти в ряд!" },
  { id: 1, title: "Твій скіл", goal: 90, moves: 6, seed: 23, skill: true, tip: "Збирай фрукти кольору свого скіла: вони заряджають шкалу!" },
  { id: 2, title: "Останні штрихи", goal: 120, moves: 7, seed: 37, specials: true, tip: "Збери 4 в ряд, і з'явиться Ніж. Зістав його з фруктами, щоб він розрізав ряд!" },
];

type Phase =
  | { k: "splash" }
  | { k: "stage"; line: number }
  | { k: "path"; step: number }
  | { k: "pick" }
  | { k: "lesson"; n: number };

const STAGE_LINES: { who: "host" | "rival"; text: string }[] = [
  { who: "host", text: "Привіт! Я Кеша. Ласкаво просимо на Фруктовий ярмарок, де всі суперечки вирішують дуеллю фруктів!" },
  { who: "rival", text: BOSSES[0].taunt },
  { who: "host", text: "Спокійно, Жарко! Спершу коротке тренування, а тоді новачок покаже, хто тут майстер." },
];

export function Onboarding({ heroes, onDone }: { heroes: HeroInfo[]; onDone: (hero: string, fightBoss: boolean) => void }) {
  const [phase, setPhase] = useState<Phase>({ k: "splash" });
  const [hero, setHero] = useState("volt");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (phase.k !== "splash") return;
    const t = window.setTimeout(() => setPhase({ k: "stage", line: 0 }), 2200);
    return () => window.clearTimeout(t);
  }, [phase.k]);
  const skip = () => onDone(hero, false);

  if (phase.k === "splash")
    return (
      <div className="screen ob ob-splash" onClick={() => setPhase({ k: "stage", line: 0 })}>
        <div className="ob-logo"><b>GEM</b><b>CLASH</b><i className="ob-shine" /></div>
        <div className="ob-fruits">{[0, 1, 2, 3, 4].map((i) => <img key={i} src={`${BASE}fruits/gem_${i}.png`} alt="" style={{ animationDelay: `${i * 0.12}s` }} />)}</div>
        <div className="ob-loading">Завантаження…</div>
      </div>
    );

  if (phase.k === "stage") {
    const L = STAGE_LINES[phase.line];
    const boss = BOSSES[0];
    return (
      <div className="screen ob ob-stage" onClick={() => (phase.line + 1 < STAGE_LINES.length ? setPhase({ k: "stage", line: phase.line + 1 }) : setPhase({ k: "path", step: 0 }))}>
        <button className="ob-skip" onClick={(e) => { e.stopPropagation(); skip(); }}>Пропустити</button>
        <Awning />
        <div className={`ob-spot ${L.who}`} />
        {L.who === "rival" ? (
          <img key={`r${phase.line}`} className="ob-char rival" src={boss.src} alt={boss.name} />
        ) : (
          <HostImg key={`h${phase.line}`} className="ob-char host" />
        )}
        <div key={phase.line} className={`ob-bubble ${L.who}`}>
          <b>{L.who === "host" ? HOST.name : boss.name}</b>
          <p>{L.text}</p>
          <small>Торкнись, щоб продовжити</small>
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
        onPlay={() => (phase.step === 1 ? setPhase({ k: "pick" }) : phase.step < 3 ? setPhase({ k: "lesson", n: phase.step }) : onDone(hero, true))}
        onSkip={skip}
      />
    );

  if (phase.k === "pick")
    return (
      <div className="screen ob ob-pick">
        <Awning />
        <HostImg className="ob-char host small" />
        <div className="ob-bubble host static">
          <b>{HOST.name}</b>
          <p>Обери свій перший скіл — це твій суперудар. Пізніше відкриєш ще три.</p>
        </div>
        <div className="pick3" role="radiogroup" aria-label="Перший скіл">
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
      onWin={() => setPhase({ k: "path", step: phase.n + 1 })}
      onRetry={() => setTries((t) => t + 1)}
      onSkip={skip}
    />
  );
}

/** The festival dressing: striped market awning and a string of lanterns. */
function Awning() {
  return (
    <div className="ob-awning" aria-hidden="true">
      <div className="ob-stripes" />
      <div className="ob-lanterns">{Array.from({ length: 7 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 0.25}s` }} />)}</div>
    </div>
  );
}

function HostImg({ className }: { className?: string }) {
  return <img className={className} src={HOST.src} alt={HOST.name} />;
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
    { label: "Твій скіл", icon: step > 1 ? <SkillGlyph skill={hero} size={44} /> : <span className="ob-num">2</span> },
    { label: "Останні штрихи", icon: <span className="ob-num">3</span> },
    { label: `Бос: ${boss.name}`, icon: <img className="ob-boss-full" src={boss.src} alt="" /> },
  ];
  const lines = ["Почнемо з простого: збирай фрукти і набирай очки!", "Чудово! Тепер навчимося бити скілом.", "Ти швидко вчишся! Лишились особливі фрукти.", `Готовий? ${boss.name} уже чекає на арені!`];
  return (
    <div className="screen ob ob-path">
      <button className="ob-skip" onClick={onSkip}>Пропустити</button>
      <Awning />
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
        <HostImg className="ob-char host small" />
        <div className="ob-bubble host static"><p>{lines[step]}</p></div>
      </div>
      <button className="btn primary big ob-play" onClick={onPlay}>{step === 3 ? "У БІЙ!" : "ГРАТИ"}</button>
      <i className="ob-hand" aria-hidden="true">👆</i>
    </div>
  );
}

type Fly = { id: number; x: number; y: number; tx: number; ty: number; color: string };

function LessonScreen({ lesson, hero, onWin, onRetry, onSkip }: { lesson: Lesson; hero: string; onWin: () => void; onRetry: () => void; onSkip: () => void }) {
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
    scene.onReady = () => {
      scene.setBoard(lb.snapshot());
      scene.interactive = false;
    };
    scene.onSwap = (a, b) => void play(a, b);
    const game = host.current ? createBoardGame(host.current, scene) : null;
    const t = window.setTimeout(() => {
      setIntro(false);
      scene.interactive = true;
      showHint();
    }, 2400);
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
    // the skill lesson is won only once the skill has been used
    if (st.score >= lesson.goal && (!lesson.skill || st.used)) {
      window.setTimeout(() => {
        sfx.win();
        setResult("win");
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

  return (
    <div className="screen ob ob-lesson">
      <button className="ob-skip" onClick={onSkip}>Пропустити</button>
      <div className="ob-hud">
        <div className="ob-goal">
          <small>Мета</small>
          <div className="ob-goal-bar"><i style={{ width: `${Math.min(100, (shown / lesson.goal) * 100)}%` }} /><b className="ol1">{shown} / {lesson.goal}</b></div>
        </div>
        <div className="ob-moves">
          <small>Ходи</small>
          <div className="ob-dots">{Array.from({ length: lesson.moves }, (_, i) => <i key={i} className={i < moves ? "on" : ""} />)}</div>
        </div>
      </div>
      {lesson.skill && (
        <div className={`ob-skill ${ready ? "ready" : ""}`}>
          <div ref={meter} className="ob-meter">
            <SkillGlyph skill={hero} size={48} />
            <div className="ob-charge"><i style={{ width: `${(charge / COST) * 100}%`, background: HERO_THEME[hero]?.color }} /><b className="ol1">{charge}/{COST}</b></div>
          </div>
          <button className="btn primary ob-activate" disabled={!ready} onClick={() => void activate()}>Активувати</button>
          {ready && <i className="ob-hand at-btn" aria-hidden="true">👆</i>}
        </div>
      )}
      <div className="ob-tip">{lesson.tip}</div>
      <div className="board-wrap ob-wrap">
      <div className="board-box ob-board">
        <div ref={host} className="board" />
        {hint && !intro && !ready && (
          <i className="ob-hand on-board" style={hintStyle()} aria-hidden="true">👆</i>
        )}
        {popups.map((p) => (
          <div key={p.id} className={`popup ${p.gold ? "gold" : ""}`} style={{ left: `${(p.x / 700) * 100}%`, top: `${(p.y / 700) * 100}%` }}>{p.text}</div>
        ))}
        {toast && <div className="toast">{toast}</div>}
        {intro && (
          <div className="ob-ready">
            <b className="ob-r1">Набери {lesson.goal} очок!</b>
            <b className="ob-r2">Готовий?</b>
            <b className="ob-r3">Вперед!</b>
          </div>
        )}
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
      {result === "win" && (
        <div className="ob-done" onClick={onWin}>
          <b className="ob-done-t">Пройдено!</b>
          <div className="ob-stars">{[0, 1, 2].map((i) => <i key={i} style={{ animationDelay: `${0.3 + i * 0.2}s` }}>★</i>)}</div>
          <button className="btn primary big">Далі</button>
          <Confetti />
        </div>
      )}
      {result === "lose" && (
        <div className="ob-done lose">
          <b className="ob-done-t">Майже!</b>
          <p>Ходи скінчились. Спробуємо ще раз?</p>
          <button className="btn primary big" onClick={onRetry}>Ще раз</button>
          <button className="link" onClick={onSkip}>Пропустити навчання</button>
        </div>
      )}
    </div>
  );
}
