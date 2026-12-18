// The strike shown on a real board: the same BoardScene as in a battle replays what the REAL engine resolved
// (strikeDemos.json, made by backend/scripts/strike_demos.py with the current rules). Every loop takes another board.
// It replaced the CSS mock-up, where fruit just fell into two halves (owner, 2026-12-14).
import { useEffect, useRef, useState } from "react";
import type { BoardJ, MatchEvent, Step } from "../api";
import { HERO_THEME } from "../heroes";
import { BoardScene, createBoardGame } from "./BoardScene";

type DemoEvent = { type: "ability" | "swap" | "tap"; a?: [number, number]; b?: [number, number]; steps: Step[]; points: number; extra?: number };
type Demo = { board: BoardJ; events: DemoEvent[] };

/** What the second half of a demo shows, for strikes that only place a special. */
const THEN: Record<string, string> = { cosmos: "Далі ти міняєш Блискавку з фруктом", king: "Бомбу підриваєш, коли схочеш" };

export function StrikeDemo({ skill, size = 280 }: { skill: string; size?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<string | null>(null);
  const [plus, setPlus] = useState(0);
  useEffect(() => {
    let dead = false;
    const timers: number[] = [];
    const wait = (ms: number) => new Promise<void>((res) => { timers.push(window.setTimeout(res, ms)); });
    const scene = new BoardScene();
    const color = parseInt((HERO_THEME[skill]?.color ?? "#ffffff").slice(1), 16);
    scene.onReady = async () => {
      scene.interactive = false;
      const all = (await import("./strikeDemos.json")).default as unknown as Record<string, Demo[]>;
      const list = all[skill] ?? all.volt;
      for (let k = 0; !dead; k++) {
        const d = list[k % list.length];
        setNote(null);
        scene.setBoard(d.board);
        await wait(k ? 700 : 500);
        for (const [n, ev] of d.events.entries()) {
          if (dead) return;
          if (ev.type === "ability") {
            await scene.enqueue(async () => scene.skillBlow(skill, color));
            await wait(250);
          } else {
            setNote(THEN[skill] ?? null);
            await wait(1100);
          }
          if (dead) return;
          await scene.playEvent({ ...ev, player: 0 } as MatchEvent, false, () => undefined);
          if (ev.extra) {
            setPlus((p) => p + 1);
            timers.push(window.setTimeout(() => setPlus(0), 1500));
          }
          if (n < d.events.length - 1) await wait(500);
        }
        await wait(1500);
      }
    };
    const game = host.current ? createBoardGame(host.current, scene) : null;
    return () => {
      dead = true;
      timers.forEach((t) => window.clearTimeout(t));
      game?.destroy(true);
    };
  }, [skill]);
  return (
    <div className="sd9" style={{ width: size, height: size }} aria-hidden="true">
      <div ref={host} className="sd9-board" />
      {note && <div className="sd9-note ts">{note}</div>}
      {plus > 0 && <b key={plus} className="sd9-plus ts">+1 хід</b>}
    </div>
  );
}
