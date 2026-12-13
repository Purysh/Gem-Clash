// A small client-side copy of the match-3 rules, used ONLY for the solo training levels of the
// first-launch story (no opponent, no rewards, nothing is stored). Real matches are always resolved
// by the server engine (backend/engine/board.py); this mirrors its rules so lessons feel the same,
// and produces the same Step format so the real BoardScene animates it.
import type { BoardJ, PieceJ, Step } from "../api";

type Cell = [number, number];
type P = { color: number; sp: string };
const NONE = "", RH = "rh", RV = "rv", BOMB = "bomb", PRISM = "prism";
const ROCKETS = [RH, RV];

type Cluster = { color: number; cells: Set<string>; hasH: boolean; hasV: boolean; maxRun: number; orient: "h" | "v" };

const key = (r: number, c: number) => `${r},${c}`;
const unkey = (k: string): Cell => k.split(",").map(Number) as Cell;
const toJ = (p: P): PieceJ => [p.color, p.sp];

/** Tiny deterministic PRNG (mulberry32) so a lesson plays the same every time. */
function rng(seed: number) {
  let a = seed >>> 0;
  return (n: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

export type SwapResult = { steps: Step[]; points: number; extraMove: boolean; byColor: number[] };

export class LessonBoard {
  n: number;
  grid: (P | null)[][];
  colors: number;
  private rand: (n: number) => number;

  constructor(layout: number[][] | null, seed = 7, colors = 5, n = 7) {
    this.n = n;
    this.colors = colors;
    this.rand = rng(seed);
    if (layout) this.grid = layout.map((row) => row.map((c) => ({ color: c, sp: NONE })));
    else {
      this.grid = [];
      this.generate();
    }
  }

  private generate() {
    for (let tries = 0; tries < 200; tries++) {
      this.grid = Array.from({ length: this.n }, () => Array<P | null>(this.n).fill(null));
      for (let r = 0; r < this.n; r++)
        for (let c = 0; c < this.n; c++) {
          const ban = new Set<number>();
          const g = this.grid;
          if (c >= 2 && g[r][c - 1]!.color === g[r][c - 2]!.color) ban.add(g[r][c - 1]!.color);
          if (r >= 2 && g[r - 1][c]!.color === g[r - 2][c]!.color) ban.add(g[r - 1][c]!.color);
          const ok = Array.from({ length: this.colors }, (_, k) => k).filter((k) => !ban.has(k));
          g[r][c] = { color: ok[this.rand(ok.length)], sp: NONE };
        }
      if (!this.clusters().length && this.hasMove()) return;
    }
  }

  snapshot(): BoardJ {
    return this.grid.map((row) => row.map((p) => (p ? toJ(p) : null)));
  }

  set(r: number, c: number, color: number, sp = NONE) {
    this.grid[r][c] = { color, sp };
  }

  private inb(r: number, c: number) {
    return r >= 0 && c >= 0 && r < this.n && c < this.n;
  }

  clusters(): Cluster[] {
    const n = this.n, g = this.grid;
    const runs: { cells: Set<string>; orient: "h" | "v"; len: number; color: number }[] = [];
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; ) {
        const p = g[r][c];
        if (!p || p.color < 0) { c++; continue; }
        let e = c;
        while (e + 1 < n && g[r][e + 1] && g[r][e + 1]!.color === p.color) e++;
        if (e - c + 1 >= 3) runs.push({ cells: new Set(Array.from({ length: e - c + 1 }, (_, k) => key(r, c + k))), orient: "h", len: e - c + 1, color: p.color });
        c = e + 1;
      }
    for (let c = 0; c < n; c++)
      for (let r = 0; r < n; ) {
        const p = g[r][c];
        if (!p || p.color < 0) { r++; continue; }
        let e = r;
        while (e + 1 < n && g[e + 1][c] && g[e + 1][c]!.color === p.color) e++;
        if (e - r + 1 >= 3) runs.push({ cells: new Set(Array.from({ length: e - r + 1 }, (_, k) => key(r + k, c))), orient: "v", len: e - r + 1, color: p.color });
        r = e + 1;
      }
    let out: Cluster[] = [];
    for (const run of runs) {
      const m: Cluster = { color: run.color, cells: new Set(run.cells), hasH: run.orient === "h", hasV: run.orient === "v", maxRun: run.len, orient: run.orient };
      const rest: Cluster[] = [];
      for (const cl of out) {
        if ([...cl.cells].some((k) => m.cells.has(k))) {
          cl.cells.forEach((k) => m.cells.add(k));
          m.hasH ||= cl.hasH;
          m.hasV ||= cl.hasV;
          if (cl.maxRun > m.maxRun) { m.maxRun = cl.maxRun; m.orient = cl.orient; }
        } else rest.push(cl);
      }
      out = [...rest, m];
    }
    return out;
  }

  private static specialFor(cl: Cluster) {
    if (cl.maxRun >= 5) return PRISM;
    if (cl.hasH && cl.hasV) return BOMB;
    if (cl.maxRun === 4) return cl.orient === "h" ? RH : RV;
    return NONE;
  }

  private mostCommon() {
    const cnt = Array(this.colors).fill(0);
    this.grid.flat().forEach((p) => p && p.color >= 0 && cnt[p.color]++);
    let best = 0;
    cnt.forEach((k, i) => k > cnt[best] && (best = i));
    return best;
  }

  private area(cell: Cell, sp: string): Cell[] {
    const [r, c] = cell, n = this.n;
    if (sp === RH) return Array.from({ length: n }, (_, k) => [r, k] as Cell);
    if (sp === RV) return Array.from({ length: n }, (_, k) => [k, c] as Cell);
    if (sp === BOMB) {
      const out: Cell[] = [];
      for (let i = r - 1; i <= r + 1; i++) for (let j = c - 1; j <= c + 1; j++) if (this.inb(i, j)) out.push([i, j]);
      return out;
    }
    if (sp === PRISM) {
      const col = this.mostCommon();
      return [cell, ...this.cellsOf(col)];
    }
    return [cell];
  }

  cellsOf(color: number): Cell[] {
    const out: Cell[] = [];
    this.grid.forEach((row, r) => row.forEach((p, c) => p && p.color === color && out.push([r, c])));
    return out;
  }

  /** Clear cells and chain-trigger every special hit (mirrors Board.detonate). */
  detonate(initial: Cell[], consumed: Cell[] = []): { cleared: [number, number, PieceJ][]; triggered: [number, number, string][] } {
    const toClear = new Map<string, P>();
    const triggered: [number, number, string][] = [];
    const queue: Cell[] = [];
    const used = new Set(consumed.map(([r, c]) => key(r, c)));
    const mark = ([r, c]: Cell) => {
      const k = key(r, c);
      if (toClear.has(k)) return;
      const p = this.grid[r][c];
      if (!p) return;
      toClear.set(k, p);
      if (p.sp && !used.has(k)) queue.push([r, c]);
    };
    consumed.forEach(mark);
    initial.forEach(mark);
    while (queue.length) {
      const cell = queue.shift()!;
      const sp = toClear.get(key(...cell))!.sp;
      triggered.push([cell[0], cell[1], sp]);
      this.area(cell, sp).forEach(mark);
    }
    const cleared = [...toClear.entries()].map(([k, p]) => [...unkey(k), toJ(p)] as [number, number, PieceJ]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    cleared.forEach(([r, c]) => (this.grid[r][c] = null));
    return { cleared, triggered };
  }

  private gravity(): { falls: [number, number, number][]; spawns: [number, number, PieceJ][] } {
    const falls: [number, number, number][] = [], spawns: [number, number, PieceJ][] = [];
    for (let c = 0; c < this.n; c++) {
      let w = this.n - 1;
      for (let r = this.n - 1; r >= 0; r--) {
        const p = this.grid[r][c];
        if (p) {
          if (r !== w) { this.grid[w][c] = p; this.grid[r][c] = null; falls.push([r, c, w]); }
          w--;
        }
      }
      for (let r = w; r >= 0; r--) {
        const p = { color: this.rand(this.colors), sp: NONE };
        this.grid[r][c] = p;
        spawns.push([r, c, toJ(p)]);
      }
    }
    return { falls, spawns };
  }

  private emptyStep(kind: string): Step {
    return { kind, cleared: [], triggered: [], created: [], falls: [], spawns: [], clusters: [], converted: [], board: [] };
  }

  private resolveClusters(cls: Cluster[], prefer: Cell[]): Step {
    const step = this.emptyStep("match");
    const initial: Cell[] = [];
    const creations: [Cell, P][] = [];
    for (const cl of cls) {
      cl.cells.forEach((k) => initial.push(unkey(k)));
      step.clusters.push(cl.cells.size);
      const sp = LessonBoard.specialFor(cl);
      if (sp) {
        let spot = prefer.find(([r, c]) => cl.cells.has(key(r, c)));
        if (!spot) {
          const ord = [...cl.cells].map(unkey).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
          spot = ord[Math.floor(ord.length / 2)];
        }
        creations.push([spot, { color: sp === PRISM ? -1 : cl.color, sp }]);
      }
    }
    const d = this.detonate(initial);
    step.cleared = d.cleared;
    step.triggered = d.triggered;
    for (const [[r, c], p] of creations) {
      this.grid[r][c] = p;
      step.created.push([r, c, toJ(p)]);
    }
    return step;
  }

  /** Gravity + cascades after a first step. */
  resolve(first: Step | null, prefer: Cell[]): SwapResult {
    const res: SwapResult = { steps: [], points: 0, extraMove: false, byColor: Array(this.colors).fill(0) };
    let step = first;
    if (!step) {
      const cls = this.clusters();
      if (!cls.length) return res;
      step = this.resolveClusters(cls, prefer);
    }
    for (let i = 0; i < 30; i++) {
      const { falls, spawns } = this.gravity();
      step.falls = falls;
      step.spawns = spawns;
      step.board = this.snapshot();
      res.points += step.cleared.length * 10;
      step.cleared.forEach(([, , p]) => p[0] >= 0 && res.byColor[p[0]]++);
      if (i === 0 && Math.max(0, ...step.clusters) >= 4) res.extraMove = true;
      res.steps.push(step);
      const cls = this.clusters();
      if (!cls.length) break;
      const moved: Cell[] = [...falls.map(([, c, tr]) => [tr, c] as Cell), ...spawns.map(([r, c]) => [r, c] as Cell)];
      step = this.resolveClusters(cls, moved);
    }
    if (!this.hasMove()) {
      this.generate();
      res.steps.push({ ...this.emptyStep("shuffle"), board: this.snapshot() });
    }
    return res;
  }

  isValidSwap(a: Cell, b: Cell): boolean {
    if (!this.inb(...a) || !this.inb(...b) || Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) !== 1) return false;
    const pa = this.grid[a[0]][a[1]], pb = this.grid[b[0]][b[1]];
    if (!pa || !pb) return false;
    if (pa.sp || pb.sp) return true; // as in the real rules: a special dragged onto a neighbour fires
    this.swapRaw(a, b);
    const ok = this.clusters().some((cl) => cl.cells.has(key(...a)) || cl.cells.has(key(...b)));
    this.swapRaw(a, b);
    return ok;
  }

  hasMove(): boolean {
    for (let r = 0; r < this.n; r++)
      for (let c = 0; c < this.n; c++)
        for (const b of [[r, c + 1], [r + 1, c]] as Cell[]) if (this.inb(...b) && this.isValidSwap([r, c], b)) return true;
    return false;
  }

  /** A valid move, preferring the one that clears the most (used for the hint hand). */
  bestMove(): [Cell, Cell] | null {
    let best: [Cell, Cell] | null = null, bestN = 0;
    for (let r = 0; r < this.n; r++)
      for (let c = 0; c < this.n; c++)
        for (const b of [[r, c + 1], [r + 1, c]] as Cell[]) {
          if (!this.inb(...b) || !this.isValidSwap([r, c], b)) continue;
          this.swapRaw([r, c], b);
          const n = this.clusters().reduce((s, cl) => s + cl.cells.size + (cl.cells.size >= 4 ? 3 : 0), 0) + (this.grid[r][c]!.sp || this.grid[b[0]][b[1]]!.sp ? 8 : 0);
          this.swapRaw([r, c], b);
          if (n > bestN) { bestN = n; best = [[r, c], b]; }
        }
    return best;
  }

  private swapRaw(a: Cell, b: Cell) {
    const g = this.grid;
    [g[a[0]][a[1]], g[b[0]][b[1]]] = [g[b[0]][b[1]], g[a[0]][a[1]]];
  }

  applySwap(a: Cell, b: Cell): SwapResult {
    const pa = this.grid[a[0]][a[1]]!, pb = this.grid[b[0]][b[1]]!;
    if (pa.sp && pb.sp) {
      // two specials: both go off together (lessons use the simple version of the combo)
      const step = this.emptyStep("combo");
      const kinds = new Set([pa.sp, pb.sp]);
      let cells: Cell[] = [];
      const [r, c] = b, n = this.n;
      if (kinds.has(PRISM)) cells = this.grid.flat().length ? Array.from({ length: n * n }, (_, i) => [Math.floor(i / n), i % n] as Cell) : [];
      else if ([...kinds].every((k) => ROCKETS.includes(k))) cells = [...this.area(b, RH), ...this.area(b, RV)];
      else if (kinds.has(BOMB) && [...kinds].some((k) => ROCKETS.includes(k))) {
        for (const d of [-1, 0, 1]) {
          if (this.inb(r + d, 0)) cells.push(...this.area([r + d, c], RH));
          if (this.inb(0, c + d)) cells.push(...this.area([r, c + d], RV));
        }
      } else for (let i = r - 2; i <= r + 2; i++) for (let j = c - 2; j <= c + 2; j++) if (this.inb(i, j)) cells.push([i, j]);
      const d = this.detonate(cells, [a, b]);
      step.cleared = d.cleared;
      step.triggered = [[b[0], b[1], `${pa.sp}+${pb.sp}`], ...d.triggered];
      return this.resolve(step, [b, a]);
    }
    if (pa.sp === PRISM || pb.sp === PRISM) {
      const [pc, other] = pa.sp === PRISM ? [a, pb] : [b, pa];
      const step = this.emptyStep("prism");
      const d = this.detonate(this.cellsOf(other.color), [pc]);
      step.cleared = d.cleared;
      step.triggered = [[pc[0], pc[1], PRISM], ...d.triggered];
      return this.resolve(step, [b, a]);
    }
    this.swapRaw(a, b);
    if (pa.sp || pb.sp) return this.blast(pa.sp ? b : a, [b, a]);
    return this.resolve(this.resolveClusters(this.clusters(), [b, a]), [b, a]);
  }

  canTap(a: Cell): boolean {
    return this.inb(...a) && !!this.grid[a[0]][a[1]]?.sp;
  }

  /** Double tap: the special fires where it stands. */
  applyTap(a: Cell): SwapResult {
    return this.blast(a, [a]);
  }

  private blast(cell: Cell, prefer: Cell[]): SwapResult {
    const step = this.emptyStep("blast");
    const d = this.detonate([cell], []);
    step.cleared = d.cleared;
    step.triggered = d.triggered;
    return this.resolve(step, prefer);
  }

  /** A skill in a lesson: the three starter skills, simplified, as one "ability" step. */
  applySkill(skill: string): SwapResult {
    const step = this.emptyStep("ability");
    const n = this.n;
    let cells: Cell[] = [];
    if (skill === "frost") {
      // the row and column with the most pineapples
      const blue = this.cellsOf(1);
      const rows = Array(n).fill(0), cols = Array(n).fill(0);
      blue.forEach(([r, c]) => { rows[r]++; cols[c]++; });
      const R = rows.indexOf(Math.max(...rows)), C = cols.indexOf(Math.max(...cols));
      cells = [...this.area([R, 0], RH), ...this.area([0, C], RV)];
    } else if (skill === "inferno") {
      cells = this.area([3, 3], BOMB);
      this.set(3, 3, this.grid[3][3]!.color, BOMB);
    } else {
      // volt and the rest: two lances fire from fruit on the board
      const picks: Cell[] = [[2, 1 + this.rand(5)], [4 + this.rand(2), 1 + this.rand(5)]];
      picks.forEach(([r, c], i) => this.set(r, c, this.grid[r][c]!.color, i ? RV : RH));
      cells = picks;
    }
    const d = this.detonate(cells);
    step.cleared = d.cleared;
    step.triggered = d.triggered;
    return this.resolve(step, []);
  }
}
