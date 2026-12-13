// Dev-only animation showcase: replays moves that the real server engine resolved
// (backend/scripts/showcase.py -> public/showcase.json). Not part of the production build.
import { BoardScene, createBoardGame } from "./game/BoardScene";
import type { BoardJ, Step } from "./api";

type Scene = { title: string; sub: string; board: BoardJ; a: [number, number]; b: [number, number]; steps: Step[]; points: number; skill?: string };
const $ = (id: string) => document.getElementById(id)!;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const scene = new BoardScene();
Object.assign(window, { __maScene: scene });
scene.onReady = async () => {
  scene.interactive = false;
  // recordings run on a software GPU: keep full effects (no automatic eco downgrade)
  window.setInterval(() => { (scene as unknown as { lowFpsFrames: number }).lowFpsFrames = 0; }, 500);
  const list: Scene[] = await (await fetch("/showcase.json")).json();
  const only = new URLSearchParams(location.search).get("only");
  const picked = only ? only.split(",").map(Number).map((i) => list[i]) : list;
  const q = new URLSearchParams(location.search);
  // ?nolight=1: the fruit as painted, without the live light (for before/after clips)
  if (q.get("nolight")) for (let i = 0; i < 5; i++) scene.textures.remove(`lit_${i}_3d`);
  $("t").textContent = "Фрукти";
  $("s").textContent = "Яблуко, ананас, банан, кавун, слива";
  scene.setBoard(picked[0].board);
  // intro: fruit turn round one after another so the idle life is easy to see
  const views = (scene as unknown as { views: ({ turnAt?: number } | null)[][]; clock: number });
  for (let k = 0; k < 10; k++) {
    const v = views.views[Math.floor(Math.random() * 7)]?.[Math.floor(Math.random() * 7)];
    if (v) v.turnAt = views.clock;
    await wait(450);
  }
  // ?idle=ms: let the board just live for a while before the moves
  await wait(Number(q.get("idle") ?? 0));
  for (const [k, sc] of picked.entries()) {
    $("t").textContent = sc.title;
    $("s").textContent = sc.sub;
    $("n").textContent = `${k + 1} / ${picked.length}`;
    scene.setBoard(sc.board);
    await wait(1300);
    if (sc.skill) {
      // a skill: its own opening, then the blow resolved by the real engine
      const SKILL_COL: Record<string, number> = { frost: 0x7fd8ff, inferno: 0xff5a2a, volt: 0xffd23a, cosmos: 0xa66bff, forest: 0x46c35a, king: 0xffc23a };
      await scene.enqueue(async () => scene.skillBlow(sc.skill!, SKILL_COL[sc.skill!] ?? 0xffffff));
      await wait(250);
      await scene.playEvent({ type: "ability", player: 1, steps: sc.steps, points: sc.points } as never, false, () => {});
    } else await scene.playEvent({ type: "swap", player: 1, a: sc.a, b: sc.b, steps: sc.steps, points: sc.points }, false, () => {});
    await wait(1500);
  }
  (window as unknown as { __showDone: boolean }).__showDone = true;
};
createBoardGame($("board"), scene);
