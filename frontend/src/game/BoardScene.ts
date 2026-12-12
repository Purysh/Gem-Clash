import Phaser from "phaser";
import type { BoardJ, MatchEvent, PieceJ, Step } from "../api";
import { localSwapValid } from "./rules";
import { haptic } from "../telegram";
import { sfx } from "../sound";

export const COLORS = [0xff4d6d, 0x38b6ff, 0xffc93c, 0x2ee59d, 0xb57cff];
export const COLOR_CSS = ["#ff4d6d", "#38b6ff", "#ffc93c", "#2ee59d", "#b57cff"];
const CELL = 100;
const PIECE = 86;

type Cell = [number, number];

function texKey(p: PieceJ): string {
  return p[1] === "prism" ? "p_prism" : `p_${p[0]}_${p[1] || "n"}`;
}

export class BoardScene extends Phaser.Scene {
  private n = 7;
  private sprites: (Phaser.GameObjects.Image | null)[][] = [];
  private board: BoardJ = [];
  private queue: Promise<void> = Promise.resolve();
  private selected: Cell | null = null;
  private selectRing!: Phaser.GameObjects.Image;
  private dragStart: { cell: Cell; x: number; y: number } | null = null;
  private busy = 0;
  public interactive = false;
  public onSwap: (a: Cell, b: Cell) => void = () => undefined;
  public onReady: () => void = () => undefined;
  private pendingLocal: { a: Cell; b: Cell } | null = null;

  constructor() {
    super("board");
  }

  create() {
    this.makeTextures();
    const bg = this.add.graphics();
    for (let r = 0; r < this.n; r++)
      for (let c = 0; c < this.n; c++) {
        bg.fillStyle((r + c) % 2 ? 0x241a4d : 0x2c2159, 0.92);
        bg.fillRoundedRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6, 14);
      }
    this.selectRing = this.add.image(0, 0, "ring").setVisible(false).setDepth(5);
    this.tweens.add({ targets: this.selectRing, scale: 1.08, yoyo: true, repeat: -1, duration: 420 });
    this.input.on(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    this.input.on(Phaser.Input.Events.POINTER_MOVE, this.onMove, this);
    this.input.on(Phaser.Input.Events.POINTER_UP, () => (this.dragStart = null));
    this.onReady();
  }

  // ------------------------------------------------------------- textures
  private makeTextures() {
    const g = this.add.graphics();
    const fp = (p: { x: number; y: number }[], close = true) =>
      g.fillPoints(p as unknown as Phaser.Math.Vector2[], close);
    const s = PIECE;
    const h = s / 2;
    const drawBase = (color: number) => {
      const col = Phaser.Display.Color.IntegerToColor(color);
      const dark = col.clone().darken(35).color;
      const light = col.clone().lighten(25).color;
      g.fillStyle(dark, 1);
      switch (color) {
        case COLORS[0]: // ember: round gem
          g.fillCircle(h, h + 3, h - 6);
          g.fillStyle(color, 1).fillCircle(h, h, h - 7);
          g.fillStyle(light, 1).fillCircle(h - 10, h - 12, 12);
          break;
        case COLORS[1]: // frost shard: diamond
          fp([{ x: h, y: 6 }, { x: s - 8, y: h + 3 }, { x: h, y: s - 2 }, { x: 8, y: h + 3 }], true);
          g.fillStyle(color, 1); fp([{ x: h, y: 4 }, { x: s - 8, y: h }, { x: h, y: s - 6 }, { x: 8, y: h }], true);
          g.fillStyle(light, 1); fp([{ x: h, y: 12 }, { x: h + 14, y: h - 6 }, { x: h - 10, y: h - 4 }], true);
          break;
        case COLORS[2]: { // spark: star
          const star = (r1: number, r2: number, oy: number) => {
            const pts = [];
            for (let i = 0; i < 10; i++) {
              const r = i % 2 ? r2 : r1;
              const a = -Math.PI / 2 + (i * Math.PI) / 5;
              pts.push({ x: h + Math.cos(a) * r, y: h + oy + Math.sin(a) * r });
            }
            return pts;
          };
          fp(star(h - 4, h / 2, 3), true);
          g.fillStyle(color, 1); fp(star(h - 5, h / 2 - 1, 0), true);
          g.fillStyle(light, 1).fillCircle(h - 4, h - 6, 8);
          break;
        }
        case COLORS[3]: // leaf: rounded square rotated look
          g.fillRoundedRect(10, 13, s - 20, s - 20, 20);
          g.fillStyle(color, 1).fillRoundedRect(10, 9, s - 20, s - 20, 20);
          g.fillStyle(light, 1).fillRoundedRect(18, 16, 24, 14, 7);
          break;
        default: { // void: hexagon
          const hex = (r: number, oy: number) =>
            Array.from({ length: 6 }, (_, i) => {
              const a = Math.PI / 6 + (i * Math.PI) / 3;
              return { x: h + Math.cos(a) * r, y: h + oy + Math.sin(a) * r };
            });
          fp(hex(h - 5, 3), true);
          g.fillStyle(color, 1); fp(hex(h - 6, 0), true);
          g.fillStyle(light, 1).fillCircle(h - 8, h - 10, 9);
        }
      }
    };
    const overlay = (sp: string) => {
      g.lineStyle(6, 0xffffff, 0.95);
      if (sp === "rh" || sp === "rv") {
        const v = sp === "rv";
        g.fillStyle(0xffffff, 0.95);
        for (const d of [-1, 1]) {
          const tip = h + d * 30, base = h + d * 14;
          const pts = v
            ? [{ x: h, y: tip }, { x: h - 10, y: base }, { x: h + 10, y: base }]
            : [{ x: tip, y: h }, { x: base, y: h - 10 }, { x: base, y: h + 10 }];
          fp(pts, true);
        }
        if (v) g.fillRect(h - 4, h - 14, 8, 28);
        else g.fillRect(h - 14, h - 4, 28, 8);
      } else if (sp === "bomb") {
        g.fillStyle(0x1b1030, 0.9).fillCircle(h, h, 18);
        g.lineStyle(4, 0xffffff, 1).strokeCircle(h, h, 18);
        g.fillStyle(0xffe066, 1).fillCircle(h + 12, h - 14, 5);
      }
    };
    COLORS.forEach((color, i) => {
      for (const sp of ["n", "rh", "rv", "bomb"]) {
        g.clear();
        drawBase(color);
        if (sp !== "n") overlay(sp);
        g.generateTexture(`p_${i}_${sp}`, s, s);
      }
    });
    // prism
    g.clear();
    COLORS.forEach((color, i) => {
      const a0 = (i / 5) * Math.PI * 2 - Math.PI / 2;
      const a1 = ((i + 1) / 5) * Math.PI * 2 - Math.PI / 2;
      g.fillStyle(color, 1).slice(h, h, h - 6, a0, a1, false).fillPath();
    });
    g.fillStyle(0xffffff, 1).fillCircle(h, h, 14);
    g.lineStyle(3, 0xffffff, 0.9).strokeCircle(h, h, h - 6);
    g.generateTexture("p_prism", s, s);
    // selection ring and particle
    g.clear();
    g.lineStyle(6, 0xffffff, 1).strokeRoundedRect(4, 4, CELL - 8, CELL - 8, 18);
    g.generateTexture("ring", CELL, CELL);
    g.clear();
    g.fillStyle(0xffffff, 1).fillCircle(8, 8, 8);
    g.generateTexture("spark", 16, 16);
    g.destroy();
  }

  // --------------------------------------------------------------- helpers
  private pos(r: number, c: number) {
    return { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 };
  }

  private makeSprite(r: number, c: number, p: PieceJ, fromRow?: number) {
    const { x, y } = this.pos(fromRow ?? r, c);
    return this.add.image(x, y, texKey(p)).setDepth(2);
  }

  setBoard(board: BoardJ) {
    this.board = board.map((row) => row.slice());
    this.n = board.length;
    this.sprites.flat().forEach((s) => s?.destroy());
    this.sprites = board.map((row, r) => row.map((p, c) => (p ? this.makeSprite(r, c, p) : null)));
    this.clearSelection();
  }

  /** Ensure sprites match the authoritative board after every step. */
  private reconcile(board: BoardJ) {
    for (let r = 0; r < this.n; r++)
      for (let c = 0; c < this.n; c++) {
        const p = board[r][c];
        let sp = this.sprites[r][c];
        if (!p) {
          sp?.destroy();
          this.sprites[r][c] = null;
          continue;
        }
        if (!sp) {
          sp = this.makeSprite(r, c, p);
          this.sprites[r][c] = sp;
        }
        if (sp.texture.key !== texKey(p)) sp.setTexture(texKey(p));
        const { x, y } = this.pos(r, c);
        sp.setPosition(x, y).setScale(1).setAlpha(1);
      }
    this.board = board.map((row) => row.slice());
  }

  private tween(cfg: Phaser.Types.Tweens.TweenBuilderConfig): Promise<void> {
    return new Promise((resolve) => this.tweens.add({ ...cfg, onComplete: () => resolve() }));
  }

  private wait(ms: number) {
    return new Promise<void>((r) => this.time.delayedCall(ms, r));
  }

  get isBusy() {
    return this.busy > 0;
  }

  // ----------------------------------------------------------------- input
  private cellAt(x: number, y: number): Cell | null {
    const c = Math.floor(x / CELL), r = Math.floor(y / CELL);
    return r >= 0 && r < this.n && c >= 0 && c < this.n ? [r, c] : null;
  }

  private clearSelection() {
    this.selected = null;
    this.selectRing?.setVisible(false);
  }

  private onDown(p: Phaser.Input.Pointer) {
    if (!this.interactive || this.busy) return;
    const cell = this.cellAt(p.x, p.y);
    if (!cell) return;
    if (this.selected) {
      const [r0, c0] = this.selected;
      if (Math.abs(r0 - cell[0]) + Math.abs(c0 - cell[1]) === 1) {
        const a = this.selected;
        this.clearSelection();
        this.trySwap(a, cell);
        return;
      }
    }
    this.selected = cell;
    const { x, y } = this.pos(cell[0], cell[1]);
    this.selectRing.setPosition(x, y).setVisible(true);
    this.dragStart = { cell, x: p.x, y: p.y };
    sfx.select();
    haptic("tap");
  }

  private onMove(p: Phaser.Input.Pointer) {
    if (!this.dragStart || !p.isDown || !this.interactive || this.busy) return;
    const dx = p.x - this.dragStart.x, dy = p.y - this.dragStart.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < CELL * 0.35) return;
    const [r, c] = this.dragStart.cell;
    const b: Cell = Math.abs(dx) > Math.abs(dy) ? [r, c + Math.sign(dx)] : [r + Math.sign(dy), c];
    this.dragStart = null;
    this.clearSelection();
    if (b[0] < 0 || b[0] >= this.n || b[1] < 0 || b[1] >= this.n) return;
    this.trySwap([r, c], b);
  }

  private async trySwap(a: Cell, b: Cell) {
    const sa = this.sprites[a[0]][a[1]], sb = this.sprites[b[0]][b[1]];
    if (!sa || !sb) return;
    this.busy++;
    const pa = this.pos(...a), pb = this.pos(...b);
    sfx.swap();
    if (!localSwapValid(this.board, a, b)) {
      // immediate feedback; the server would reject it anyway
      await Promise.all([
        this.tween({ targets: sa, x: pb.x, y: pb.y, duration: 110, yoyo: true }),
        this.tween({ targets: sb, x: pa.x, y: pa.y, duration: 110, yoyo: true }),
      ]);
      sfx.invalid();
      haptic("error");
      this.busy--;
      return;
    }
    await Promise.all([
      this.tween({ targets: sa, x: pb.x, y: pb.y, duration: 140 }),
      this.tween({ targets: sb, x: pa.x, y: pa.y, duration: 140 }),
    ]);
    this.sprites[a[0]][a[1]] = sb;
    this.sprites[b[0]][b[1]] = sa;
    this.pendingLocal = { a, b };
    this.interactive = false; // wait for the server's answer
    this.busy--;
    this.onSwap(a, b);
  }

  /** Server rejected our swap: put the pieces back. */
  revertPending() {
    const pl = this.pendingLocal;
    this.pendingLocal = null;
    if (!pl) return;
    this.enqueue(async () => {
      const { a, b } = pl;
      const sa = this.sprites[a[0]][a[1]], sb = this.sprites[b[0]][b[1]];
      this.sprites[a[0]][a[1]] = sb;
      this.sprites[b[0]][b[1]] = sa;
      const pa = this.pos(...a), pb = this.pos(...b);
      await Promise.all([
        sa && this.tween({ targets: sa, x: pb.x, y: pb.y, duration: 140 }),
        sb && this.tween({ targets: sb, x: pa.x, y: pa.y, duration: 140 }),
      ]);
      this.reconcile(this.board);
    });
  }

  // -------------------------------------------------------------- playback
  enqueue(fn: () => Promise<void>): Promise<void> {
    this.busy++;
    this.queue = this.queue.then(fn).catch((e) => console.error(e)).finally(() => this.busy--);
    return this.queue;
  }

  playEvent(ev: MatchEvent, isMine: boolean, onPoints: (pts: number, x: number, y: number) => void) {
    return this.enqueue(async () => {
      if (ev.type === "swap" && ev.a && ev.b) {
        const pl = this.pendingLocal;
        const already = isMine && pl && pl.a[0] === ev.a[0] && pl.a[1] === ev.a[1] && pl.b[0] === ev.b[0] && pl.b[1] === ev.b[1];
        this.pendingLocal = null;
        if (!already) {
          if (isMine && pl) this.reconcile(this.board); // stale local swap
          const a = ev.a, b = ev.b;
          const sa = this.sprites[a[0]][a[1]], sb = this.sprites[b[0]][b[1]];
          const pa = this.pos(a[0], a[1]), pb = this.pos(b[0], b[1]);
          if (sa && sb) {
            sfx.swap();
            await Promise.all([
              this.tween({ targets: sa, x: pb.x, y: pb.y, duration: 180 }),
              this.tween({ targets: sb, x: pa.x, y: pa.y, duration: 180 }),
            ]);
            this.sprites[a[0]][a[1]] = sb;
            this.sprites[b[0]][b[1]] = sa;
          }
        }
      }
      if (ev.type === "ability") sfx.ability();
      let combo = 0;
      for (const step of ev.steps ?? []) {
        combo++;
        await this.playStep(step, combo, onPoints);
      }
    });
  }

  private async playStep(step: Step, combo: number, onPoints: (pts: number, x: number, y: number) => void) {
    if (step.kind === "shuffle") {
      const all = this.sprites.flat().filter(Boolean) as Phaser.GameObjects.Image[];
      await this.tween({ targets: all, scale: 0, angle: 180, duration: 260 });
      all.forEach((s) => s.destroy());
      this.sprites = this.sprites.map((row) => row.map(() => null));
      this.reconcile(step.board);
      const fresh = this.sprites.flat().filter(Boolean) as Phaser.GameObjects.Image[];
      fresh.forEach((s) => s.setScale(0));
      await this.tween({ targets: fresh, scale: 1, duration: 260 });
      return;
    }
    // conversions (abilities, prism combos)
    for (const [r, c, p] of step.converted) {
      const sp = this.sprites[r][c];
      if (sp) {
        sp.setTexture(texKey(p));
        this.tweens.add({ targets: sp, scale: 1.3, yoyo: true, duration: 120 });
      }
    }
    if (step.converted.length) await this.wait(step.kind === "convert" ? 260 : 160);
    if (step.kind === "convert") {
      this.reconcile(step.board);
      return;
    }
    // special effects
    for (const [r, c, kind] of step.triggered) this.fx(r, c, kind);
    if (step.triggered.length) {
      sfx.special();
      haptic("big");
    } else if (step.cleared.length) {
      sfx.match(combo);
      haptic("match");
    }
    // clear
    const dying: Phaser.GameObjects.Image[] = [];
    let sx = 0, sy = 0;
    for (const [r, c] of step.cleared) {
      const sp = this.sprites[r][c];
      if (sp) dying.push(sp);
      this.sprites[r][c] = null;
      const p = this.pos(r, c);
      sx += p.x;
      sy += p.y;
      this.burst(p.x, p.y);
    }
    if (step.cleared.length) onPoints(step.cleared.length, sx / step.cleared.length, sy / step.cleared.length);
    if (dying.length) {
      await this.tween({ targets: dying, scale: 0, alpha: 0, duration: 170, ease: "Back.easeIn" });
      dying.forEach((s) => s.destroy());
    }
    for (const [r, c, p] of step.created) {
      const sp = this.makeSprite(r, c, p).setScale(0);
      this.sprites[r][c] = sp;
      this.tweens.add({ targets: sp, scale: 1, duration: 200, ease: "Back.easeOut" });
    }
    // gravity
    const moves: Promise<void>[] = [];
    for (const [fr, c, tr] of step.falls) {
      const sp = this.sprites[fr][c];
      this.sprites[fr][c] = null;
      this.sprites[tr][c] = sp;
      if (sp) moves.push(this.tween({ targets: sp, y: this.pos(tr, c).y, duration: 90 + 45 * (tr - fr), ease: "Quad.easeIn" }));
    }
    const spawnCount: Record<number, number> = {};
    for (const [, c] of step.spawns) spawnCount[c] = (spawnCount[c] ?? 0) + 1;
    for (const [r, c, p] of step.spawns) {
      const sp = this.makeSprite(r, c, p, r - spawnCount[c]);
      this.sprites[r][c] = sp;
      moves.push(this.tween({ targets: sp, y: this.pos(r, c).y, duration: 120 + 45 * spawnCount[c], ease: "Quad.easeIn" }));
    }
    await Promise.all(moves);
    this.reconcile(step.board);
  }

  private burst(x: number, y: number) {
    for (let i = 0; i < 5; i++) {
      const s = this.add.image(x, y, "spark").setDepth(6).setScale(0.6);
      const a = Math.random() * Math.PI * 2;
      this.tweens.add({
        targets: s, x: x + Math.cos(a) * 46, y: y + Math.sin(a) * 46, alpha: 0, scale: 0.1,
        duration: 320, onComplete: () => s.destroy(),
      });
    }
  }

  private fx(r: number, c: number, kind: string) {
    const { x, y } = this.pos(r, c);
    const size = CELL * this.n;
    const g = this.add.graphics().setDepth(7);
    g.fillStyle(0xffffff, 0.75);
    if (kind.includes("rh") || kind.includes("+")) g.fillRect(0, y - 14, size, 28);
    if (kind.includes("rv") || kind.includes("+")) g.fillRect(x - 14, 0, 28, size);
    if (kind.includes("bomb")) g.fillCircle(x, y, CELL * (kind.includes("+") ? 2.4 : 1.5));
    if (kind.includes("prism")) g.fillCircle(x, y, CELL * 0.9);
    this.tweens.add({ targets: g, alpha: 0, duration: 380, onComplete: () => g.destroy() });
    this.cameras.main.shake(140, 0.006);
  }
}

export function createBoardGame(parent: HTMLElement, scene: BoardScene): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: CELL * 7,
    height: CELL * 7,
    transparent: true,
    scene: [scene],
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    input: { activePointers: 1 },
    banner: false,
    fps: { target: 60 },
  });
}
