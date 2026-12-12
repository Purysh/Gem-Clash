import Phaser from "phaser";
import type { BoardJ, MatchEvent, PieceJ, Step } from "../api";
import { localSwapValid } from "./rules";
import { getPrefs, haptic } from "../telegram";
import { sfx } from "../sound";

/*
 * GEM CLASH board — "Elemental Forge" look.
 * Five element gems (flame, ice shard, bolt, leaf, crescent), all drawn procedurally,
 * three forged specials (Lance, Vortex, Core) and gilded gems. Every effect has an
 * "eco" variant; the scene drops to eco by itself when the device can't keep ~34 fps.
 */

export const COLORS = [0xff6a3d, 0x45d4ff, 0xffd23a, 0x4fe38a, 0xc77dff];
export const COLOR_CSS = ["#ff6a3d", "#45d4ff", "#ffd23a", "#4fe38a", "#c77dff"];
export const ELEMENT_NAMES = ["Полум'я", "Крига", "Блискавка", "Лист", "Місяць"];
const GOLD = 0xffcf5a;
const COPPER = 0xd98a4e;
const CELL = 100;
const TEX = 96; // gem texture size
const R = 40; // gem radius inside the texture

type Cell = [number, number];
type Pt = { x: number; y: number };
type PointsCb = (pts: number, x: number, y: number, gold: boolean) => void;
type PieceView = Phaser.GameObjects.Container & { pkey?: string };

const isGilded = (p: PieceJ) => (p as unknown[])[2] === 1;
const pieceKey = (p: PieceJ) => `${p[0]}:${p[1]}:${isGilded(p) ? 1 : 0}`;

// ------------------------------------------------------------------ shapes
// Normalised outlines in [-1, 1]; y grows downwards.
function teardrop(): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < 40; i++) {
    const t = (i / 40) * Math.PI * 2;
    pts.push({ x: 0.82 * Math.sin(t) * Math.sin(t / 2), y: -Math.cos(t) * 0.98 + 0.05 });
  }
  return pts;
}
function shard(): Pt[] {
  return [
    { x: 0, y: -1 }, { x: 0.5, y: -0.5 }, { x: 0.62, y: 0.3 }, { x: 0, y: 1 },
    { x: -0.62, y: 0.3 }, { x: -0.5, y: -0.5 },
  ];
}
function bolt(): Pt[] {
  return [
    { x: -0.12, y: -1 }, { x: 0.62, y: -1 }, { x: 0.16, y: -0.2 }, { x: 0.7, y: -0.2 },
    { x: -0.42, y: 1 }, { x: -0.06, y: 0.14 }, { x: -0.6, y: 0.14 },
  ];
}
function leaf(): Pt[] {
  const pts: Pt[] = [];
  const rot = -0.6;
  const push = (x: number, y: number) =>
    pts.push({ x: x * Math.cos(rot) - y * Math.sin(rot), y: x * Math.sin(rot) + y * Math.cos(rot) });
  for (let i = 0; i <= 20; i++) {
    const t = (i / 20) * Math.PI;
    push(0.62 * Math.pow(Math.sin(t), 0.9), -Math.cos(t));
  }
  for (let i = 19; i > 0; i--) {
    const t = (i / 20) * Math.PI;
    push(-0.62 * Math.pow(Math.sin(t), 0.9), -Math.cos(t));
  }
  return pts;
}
function crescent(): Pt[] {
  // Outer circle r=1 at origin minus an inner circle; sample both arcs.
  const cx = 0.48, cy = -0.22, ri = 0.86;
  const outer: Pt[] = [];
  const phi = Math.atan2(-cy, -cx);
  for (let i = 0; i <= 160; i++) {
    const a = phi - Math.PI + (i / 160) * Math.PI * 2;
    const p = { x: Math.cos(a), y: Math.sin(a) };
    if (Math.hypot(p.x - cx, p.y - cy) > ri) outer.push(p);
  }
  const inner: Pt[] = [];
  const psi = Math.atan2(-cy, -cx);
  for (let i = 160; i >= 0; i--) {
    const a = psi - Math.PI + (i / 160) * Math.PI * 2;
    const p = { x: cx + Math.cos(a) * ri, y: cy + Math.sin(a) * ri };
    if (Math.hypot(p.x, p.y) < 1) inner.push(p);
  }
  // close the outline tip-to-tip so the polygon never crosses itself
  const last = outer[outer.length - 1];
  const d = (p: Pt) => Math.hypot(p.x - last.x, p.y - last.y);
  if (d(inner[0]) > d(inner[inner.length - 1])) inner.reverse();
  return [...outer, ...inner].map((p) => ({ x: p.x * 0.95 - 0.08, y: p.y * 0.95 }));
}
const SHAPES = [teardrop(), shard(), bolt(), leaf(), crescent()];

function xf(pts: Pt[], s: number, ox = 0, oy = 0, c = TEX / 2): Phaser.Math.Vector2[] {
  return pts.map((p) => new Phaser.Math.Vector2(c + p.x * R * s + ox, c + p.y * R * s + oy));
}

// ------------------------------------------------------------------- scene
export class BoardScene extends Phaser.Scene {
  private n = 7;
  private views: (PieceView | null)[][] = [];
  private board: BoardJ = [];
  private queue: Promise<void> = Promise.resolve();
  private selected: Cell | null = null;
  private selectRing!: Phaser.GameObjects.Image;
  private dragStart: { cell: Cell; x: number; y: number } | null = null;
  private busy = 0;
  private spinners = new Set<Phaser.GameObjects.Image>();
  private pulsers = new Set<Phaser.GameObjects.Image>();
  private shards: Phaser.GameObjects.Particles.ParticleEmitter[] = [];
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private coins!: Phaser.GameObjects.Particles.ParticleEmitter;
  private embers!: Phaser.GameObjects.Particles.ParticleEmitter;
  private heatGlow!: Phaser.GameObjects.Graphics;
  private heat = 1;
  private lowFpsFrames = 0;
  private glintTimer = 0;
  private clock = 0;
  public fx: "full" | "eco" = "full";
  public interactive = false;
  public onSwap: (a: Cell, b: Cell) => void = () => undefined;
  public onReady: () => void = () => undefined;
  public onFxChange: (fx: "full" | "eco") => void = () => undefined;
  private pendingLocal: { a: Cell; b: Cell } | null = null;

  constructor() {
    super("board");
  }

  private get full() {
    return this.fx === "full";
  }

  create() {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    this.fx = getPrefs().effects && !reduced ? "full" : "eco";
    this.makeTextures();
    this.drawSlab();
    this.heatGlow = this.add.graphics().setDepth(1).setAlpha(0);
    this.selectRing = this.add.image(0, 0, "select").setVisible(false).setDepth(5);
    this.tweens.add({ targets: this.selectRing, scale: 1.07, alpha: 0.75, yoyo: true, repeat: -1, duration: 380 });
    this.makeEmitters();
    this.input.on(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    this.input.on(Phaser.Input.Events.POINTER_MOVE, this.onMove, this);
    this.input.on(Phaser.Input.Events.POINTER_UP, () => (this.dragStart = null));
    this.onReady();
  }

  update(_t: number, dt: number) {
    this.clock += dt;
    for (const s of this.spinners) {
      if (!s.active) this.spinners.delete(s);
      else s.rotation += (dt / 1000) * (s.getData("spin") as number);
    }
    const pulse = 0.65 + 0.35 * Math.sin(this.clock / 170);
    for (const s of this.pulsers) {
      if (!s.active) this.pulsers.delete(s);
      else s.setAlpha(pulse);
    }
    if (this.heat > 1) this.heatGlow.setAlpha(0.55 + 0.3 * Math.sin(this.clock / 300));
    if (!this.full) return;
    // automatic downgrade on weak devices
    const fps = this.game.loop.actualFps;
    this.lowFpsFrames = fps < 34 ? this.lowFpsFrames + 1 : Math.max(0, this.lowFpsFrames - 2);
    if (this.lowFpsFrames > 180) this.setFx("eco");
    // idle glints
    this.glintTimer -= dt;
    if (this.glintTimer <= 0 && !this.busy) {
      this.glintTimer = 900 + Math.random() * 900;
      const r = Math.floor(Math.random() * this.n), c = Math.floor(Math.random() * this.n);
      const v = this.views[r]?.[c];
      if (v) this.glint(v);
    }
  }

  setFx(fx: "full" | "eco") {
    if (this.fx === fx) return;
    this.fx = fx;
    this.applyAmbient();
    this.onFxChange(fx);
  }

  // ------------------------------------------------------------- textures
  private makeTextures() {
    const g = this.make.graphics({}, false);
    const h = TEX / 2;
    const gen = (key: string, w: number, hh = w) => {
      g.generateTexture(key, w, hh);
      g.clear();
    };
    COLORS.forEach((color, i) => {
      const col = Phaser.Display.Color.IntegerToColor(color);
      const dark = col.clone().darken(42).color;
      const deep = col.clone().darken(20).color;
      const light = col.clone().lighten(22).color;
      const shape = SHAPES[i];
      g.fillStyle(0x000000, 0.35).fillPoints(xf(shape, 1.0, 0, 5), true);
      g.fillStyle(dark, 1).fillPoints(xf(shape, 1.04), true);
      g.fillStyle(deep, 1).fillPoints(xf(shape, 0.94), true);
      if (i === 4) {
        // concave outline: shade by offset instead of scaling, so edges stay smooth
        g.fillStyle(color, 1).fillPoints(xf(shape, 0.9, 1, -1), true);
        g.fillStyle(light, 0.9).fillEllipse(h - R * 0.55, h - R * 0.05, R * 0.38, R * 0.95);
      } else {
        g.fillStyle(color, 1).fillPoints(xf(shape, 0.82, 0, -2), true);
        g.fillStyle(light, 0.95).fillPoints(xf(shape, 0.52, -2, -6), true);
        g.fillStyle(0xffffff, 0.45).fillPoints(xf(shape, 0.24, -3, -10), true);
      }
      // element marks
      g.lineStyle(3, light, 0.9);
      if (i === 1) g.lineBetween(h, h - R * 0.9, h, h + R * 0.9);
      if (i === 3) {
        // midrib and side veins along the leaf's own axis
        const rot = -0.6;
        const at = (x: number, y: number) => ({
          x: h + (x * Math.cos(rot) - y * Math.sin(rot)) * R,
          y: h + (x * Math.sin(rot) + y * Math.cos(rot)) * R,
        });
        g.lineStyle(3, dark, 0.55);
        const a = at(0, -0.75), b = at(0, 0.95);
        g.lineBetween(a.x, a.y, b.x, b.y);
        g.lineStyle(2, dark, 0.4);
        for (const t of [-0.3, 0.15]) {
          for (const sd of [-1, 1]) {
            const p0 = at(0, t), p1 = at(sd * 0.32, t - 0.28);
            g.lineBetween(p0.x, p0.y, p1.x, p1.y);
          }
        }
      }
      if (i === 4) g.fillStyle(0xffffff, 0.8).fillCircle(h + R * 0.55, h - R * 0.45, 4);
      g.fillStyle(0xffffff, 0.75).fillEllipse(h - 12, h - 16, 14, 8);
      gen(`gem_${i}`, TEX);
      // particle shard tinted by element
      g.fillStyle(light, 1).fillTriangle(0, 6, 14, 0, 10, 12);
      gen(`shard_${i}`, 14, 12);
    });
    // Lance overlay: glowing bar with two forged tips
    g.fillStyle(0xffffff, 0.35).fillRoundedRect(8, h - 9, TEX - 16, 18, 9);
    g.fillStyle(0xffffff, 1).fillRoundedRect(18, h - 4, TEX - 36, 8, 4);
    g.fillTriangle(4, h, 22, h - 13, 22, h + 13);
    g.fillTriangle(TEX - 4, h, TEX - 22, h - 13, TEX - 22, h + 13);
    gen("lance", TEX);
    // Vortex overlay: three spiral arms
    for (let arm = 0; arm < 3; arm++) {
      for (let k = 0; k < 14; k++) {
        const t = k / 14;
        const a = arm * ((Math.PI * 2) / 3) + t * 3.4;
        const rr = 6 + t * 30;
        g.fillStyle(0xffffff, 1 - t * 0.7).fillCircle(h + Math.cos(a) * rr, h + Math.sin(a) * rr, 5.5 - t * 3);
      }
    }
    g.fillStyle(0x10161a, 0.85).fillCircle(h, h, 8);
    g.lineStyle(2, 0xffffff, 1).strokeCircle(h, h, 8);
    gen("vortex", TEX);
    // Core: elemental orb
    COLORS.forEach((color, i) => {
      const a0 = (i / 5) * Math.PI * 2 - Math.PI / 2;
      g.fillStyle(color, 1).slice(h, h, R - 2, a0, a0 + (Math.PI * 2) / 5, false).fillPath();
    });
    g.fillStyle(0x0b1418, 0.55).fillCircle(h, h, R - 14);
    g.fillStyle(0xffffff, 0.95).fillCircle(h, h, 12);
    g.lineStyle(3, 0xffffff, 0.85).strokeCircle(h, h, R - 2);
    g.fillStyle(0xffffff, 0.7).fillEllipse(h - 13, h - 18, 16, 8);
    gen("core", TEX);
    // Rays behind the core
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const b = a + 0.12;
      g.fillStyle(0xffffff, 0.5).fillTriangle(64, 64, 64 + Math.cos(a) * 64, 64 + Math.sin(a) * 64, 64 + Math.cos(b) * 64, 64 + Math.sin(b) * 64);
    }
    gen("rays", 128);
    // Gilded rim and flare
    g.lineStyle(5, GOLD, 1).strokeCircle(h, h, R + 2);
    g.lineStyle(2, 0xfff3c4, 1).strokeCircle(h, h, R - 1);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      g.fillStyle(GOLD, 1).fillCircle(h + Math.cos(a) * (R + 2), h + Math.sin(a) * (R + 2), 4);
    }
    gen("gold_rim", TEX);
    g.fillStyle(0xffffff, 1).fillTriangle(12, 0, 15, 12, 9, 12).fillTriangle(12, 24, 15, 12, 9, 12);
    g.fillTriangle(0, 12, 12, 9, 12, 15).fillTriangle(24, 12, 12, 9, 12, 15);
    gen("flare", 24);
    // Coin particle
    g.fillStyle(0xa86a12, 1).fillCircle(9, 10, 8);
    g.fillStyle(GOLD, 1).fillCircle(9, 9, 8);
    g.fillStyle(0xfff0b0, 1).fillCircle(7, 7, 3);
    gen("coin", 18, 19);
    // Soft dot, ring, beam, glint
    for (let k = 8; k > 0; k--) g.fillStyle(0xffffff, 0.14).fillCircle(16, 16, k * 2);
    gen("dot", 32);
    g.lineStyle(8, 0xffffff, 1).strokeCircle(64, 64, 58);
    gen("ring", 128);
    for (let k = 0; k < 10; k++) g.fillStyle(0xffffff, 0.1 + k * 0.09).fillRect(0, 16 - (10 - k) * 1.6, 64, (10 - k) * 3.2);
    gen("beam", 64, 32);
    g.fillStyle(0xffffff, 0.8).fillTriangle(0, 40, 10, 40, 30, 0).fillTriangle(10, 40, 30, 0, 40, 0);
    gen("glint", 40);
    // Selection frame: copper corners
    g.lineStyle(4, 0xffd9a8, 1).strokeRoundedRect(6, 6, CELL - 12, CELL - 12, 20);
    g.lineStyle(7, COPPER, 1);
    for (const [x, y, dx, dy] of [[4, 4, 1, 1], [CELL - 4, 4, -1, 1], [4, CELL - 4, 1, -1], [CELL - 4, CELL - 4, -1, -1]]) {
      g.lineBetween(x, y, x + 22 * dx, y);
      g.lineBetween(x, y, x, y + 22 * dy);
    }
    gen("select", CELL);
    g.destroy();
  }

  private drawSlab() {
    const g = this.add.graphics().setDepth(0);
    for (let r = 0; r < this.n; r++)
      for (let c = 0; c < this.n; c++) {
        g.fillStyle((r + c) % 2 ? 0x13262d : 0x183039, 0.94);
        g.fillRoundedRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6, 16);
        g.lineStyle(1, 0x2b4c56, 0.6).strokeRoundedRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6, 16);
      }
    // small forged rivets at the grid crossings
    for (let r = 1; r < this.n; r++)
      for (let c = 1; c < this.n; c++) g.fillStyle(COPPER, 0.35).fillCircle(c * CELL, r * CELL, 2.5);
  }

  private makeEmitters() {
    this.shards = COLORS.map((_, i) =>
      this.add.particles(0, 0, `shard_${i}`, {
        emitting: false,
        speed: { min: 140, max: 420 },
        gravityY: 700,
        lifespan: { min: 380, max: 720 },
        scale: { start: 1.7, end: 0.3 },
        alpha: { start: 1, end: 0 },
        rotate: { min: 0, max: 360 },
        maxAliveParticles: 260,
      }).setDepth(8),
    );
    this.sparks = this.add.particles(0, 0, "dot", {
      emitting: false,
      speed: { min: 40, max: 220 },
      lifespan: { min: 250, max: 600 },
      scale: { start: 0.9, end: 0 },
      blendMode: "ADD",
      maxAliveParticles: 200,
    }).setDepth(9);
    this.coins = this.add.particles(0, 0, "coin", {
      emitting: false,
      speed: { min: 160, max: 360 },
      angle: { min: 235, max: 305 },
      gravityY: 900,
      lifespan: 900,
      scale: { start: 1.3, end: 0.6 },
      rotate: { min: -40, max: 40 },
      alpha: { start: 1, end: 0, ease: "Quad.easeIn" },
      maxAliveParticles: 80,
    }).setDepth(10);
    this.embers = this.add.particles(0, CELL * 7 + 10, "dot", {
      x: { min: 0, max: CELL * 7 },
      speedY: { min: -60, max: -140 },
      speedX: { min: -20, max: 20 },
      lifespan: { min: 3000, max: 6000 },
      scale: { start: 0.45, end: 0 },
      alpha: { start: 0.55, end: 0 },
      tint: 0xff9a4a,
      blendMode: "ADD",
      frequency: 420,
      maxAliveParticles: 60,
    }).setDepth(1);
    this.applyAmbient();
  }

  private applyAmbient() {
    if (!this.embers) return;
    if (!this.full) {
      this.embers.stop();
      return;
    }
    this.embers.setFrequency(this.heat > 1 ? 70 : 420);
    if (!this.embers.emitting) this.embers.start();
  }

  // --------------------------------------------------------------- pieces
  private pos(r: number, c: number) {
    return { x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 };
  }

  private dress(v: PieceView, p: PieceJ) {
    v.removeAll(true);
    const [color, sp] = p;
    v.pkey = pieceKey(p);
    if (sp === "prism") {
      const rays = this.add.image(0, 0, "rays").setScale(0.78).setAlpha(0.7).setBlendMode("ADD");
      rays.setData("spin", 0.9);
      this.spinners.add(rays);
      const core = this.add.image(0, 0, "core").setScale(0.92);
      core.setData("spin", -0.5);
      this.spinners.add(core);
      v.add([rays, core]);
    } else {
      v.add(this.add.image(0, 0, `gem_${color}`).setScale(0.92));
      if (sp === "rh" || sp === "rv") {
        const l = this.add.image(0, 0, "lance").setScale(0.86).setBlendMode("ADD");
        if (sp === "rv") l.setAngle(90);
        this.pulsers.add(l);
        v.add(l);
      } else if (sp === "bomb") {
        const vx = this.add.image(0, 0, "vortex").setScale(0.8);
        vx.setData("spin", 3.2);
        this.spinners.add(vx);
        v.add(vx);
      }
    }
    if (isGilded(p)) {
      v.add(this.add.image(0, 0, "gold_rim").setScale(0.94));
      const f = this.add.image(CELL * 0.26, -CELL * 0.26, "flare").setBlendMode("ADD");
      f.setData("spin", 1.4);
      this.spinners.add(f);
      v.add(f);
    }
  }

  private makeView(r: number, c: number, p: PieceJ, fromRow?: number): PieceView {
    const { x, y } = this.pos(fromRow ?? r, c);
    const v = this.add.container(x, y).setDepth(2) as PieceView;
    this.dress(v, p);
    return v;
  }

  private kill(v: PieceView | null | undefined) {
    if (!v) return;
    this.tweens.killTweensOf(v);
    v.destroy();
  }

  setBoard(board: BoardJ) {
    this.board = board.map((row) => row.slice());
    this.n = board.length;
    this.views.flat().forEach((v) => this.kill(v));
    this.views = board.map((row, r) => row.map((p, c) => (p ? this.makeView(r, c, p) : null)));
    this.clearSelection();
  }

  /** Make the views match the authoritative board after every step. */
  private reconcile(board: BoardJ) {
    for (let r = 0; r < this.n; r++)
      for (let c = 0; c < this.n; c++) {
        const p = board[r][c];
        let v = this.views[r][c];
        if (!p) {
          this.kill(v);
          this.views[r][c] = null;
          continue;
        }
        if (!v) {
          v = this.makeView(r, c, p);
          this.views[r][c] = v;
        }
        if (v.pkey !== pieceKey(p)) this.dress(v, p);
        const { x, y } = this.pos(r, c);
        this.tweens.killTweensOf(v);
        v.setPosition(x, y).setScale(1).setAlpha(1).setAngle(0).setDepth(2);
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
    if (this.selected) {
      const v = this.views[this.selected[0]]?.[this.selected[1]];
      if (v) this.tweens.add({ targets: v, scale: 1, duration: 100 });
    }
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
      this.clearSelection();
    }
    this.selected = cell;
    const { x, y } = this.pos(cell[0], cell[1]);
    this.selectRing.setPosition(x, y).setVisible(true);
    const v = this.views[cell[0]][cell[1]];
    if (v) this.tweens.add({ targets: v, scale: 1.12, duration: 120, ease: "Back.easeOut" });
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
    const va = this.views[a[0]][a[1]], vb = this.views[b[0]][b[1]];
    if (!va || !vb) return;
    this.busy++;
    const pa = this.pos(...a), pb = this.pos(...b);
    sfx.swap();
    va.setDepth(3);
    if (!localSwapValid(this.board, a, b)) {
      await Promise.all([
        this.tween({ targets: va, x: pb.x, y: pb.y, duration: 110, yoyo: true, ease: "Sine.easeOut" }),
        this.tween({ targets: vb, x: pa.x, y: pa.y, duration: 110, yoyo: true, ease: "Sine.easeOut" }),
      ]);
      // "no" wobble
      await this.tween({ targets: va, angle: { from: -9, to: 9 }, duration: 60, yoyo: true, repeat: 1 });
      va.setAngle(0).setDepth(2).setScale(1);
      sfx.invalid();
      haptic("error");
      this.busy--;
      return;
    }
    await Promise.all([
      this.tween({ targets: va, x: pb.x, y: pb.y, scale: 1.1, duration: 150, ease: "Cubic.easeInOut" }),
      this.tween({ targets: vb, x: pa.x, y: pa.y, scale: 0.92, duration: 150, ease: "Cubic.easeInOut" }),
    ]);
    va.setScale(1).setDepth(2);
    vb.setScale(1);
    this.views[a[0]][a[1]] = vb;
    this.views[b[0]][b[1]] = va;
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
      const va = this.views[a[0]][a[1]], vb = this.views[b[0]][b[1]];
      this.views[a[0]][a[1]] = vb;
      this.views[b[0]][b[1]] = va;
      const pa = this.pos(...a), pb = this.pos(...b);
      await Promise.all([
        va && this.tween({ targets: va, x: pb.x, y: pb.y, duration: 140 }),
        vb && this.tween({ targets: vb, x: pa.x, y: pa.y, duration: 140 }),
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

  playEvent(ev: MatchEvent, isMine: boolean, onPoints: PointsCb, gildedMult = 3) {
    return this.enqueue(async () => {
      if (ev.type === "swap" && ev.a && ev.b) {
        const pl = this.pendingLocal;
        const already = isMine && pl && pl.a[0] === ev.a[0] && pl.a[1] === ev.a[1] && pl.b[0] === ev.b[0] && pl.b[1] === ev.b[1];
        this.pendingLocal = null;
        if (!already) {
          if (isMine && pl) this.reconcile(this.board); // stale local swap
          const a = ev.a, b = ev.b;
          const va = this.views[a[0]][a[1]], vb = this.views[b[0]][b[1]];
          const pa = this.pos(a[0], a[1]), pb = this.pos(b[0], b[1]);
          if (va && vb) {
            sfx.swap();
            // the opponent's hand: a short lift before the swap
            await this.tween({ targets: va, scale: 1.15, duration: 120, ease: "Back.easeOut" });
            await Promise.all([
              this.tween({ targets: va, x: pb.x, y: pb.y, scale: 1, duration: 190, ease: "Cubic.easeInOut" }),
              this.tween({ targets: vb, x: pa.x, y: pa.y, duration: 190, ease: "Cubic.easeInOut" }),
            ]);
            this.views[a[0]][a[1]] = vb;
            this.views[b[0]][b[1]] = va;
          }
        }
      }
      if (ev.type === "ability") sfx.ability();
      const steps = ev.steps ?? [];
      // split the authoritative event score across the steps by their weight
      const weights = steps.map((s) =>
        s.cleared.reduce((acc, [, , p]) => acc + (isGilded(p) ? gildedMult : 1), 0),
      );
      const total = weights.reduce((a, b) => a + b, 0);
      let given = 0;
      let combo = 0;
      for (let i = 0; i < steps.length; i++) {
        let pts = 0;
        if (total > 0 && ev.points) {
          pts = i === steps.length - 1 ? ev.points - given : Math.round((ev.points * weights[i]) / total);
          given += pts;
        }
        if (steps[i].cleared.length) combo++;
        await this.playStep(steps[i], combo, pts, onPoints);
      }
    });
  }

  private async playStep(step: Step, combo: number, pts: number, onPoints: PointsCb) {
    if (step.kind === "shuffle") return this.shuffleFx(step.board);
    // conversions (abilities, Core combos): the gem is re-forged in place
    for (const [r, c, p] of step.converted) {
      const v = this.views[r][c];
      if (!v) continue;
      const { x, y } = this.pos(r, c);
      this.tweens.add({
        targets: v, scaleX: 0, duration: 110, yoyo: true, ease: "Sine.easeIn",
        onYoyo: () => this.dress(v, p),
      });
      this.sparks.explode(this.full ? 8 : 3, x, y);
    }
    if (step.converted.length) await this.wait(step.kind === "convert" ? 300 : 180);
    if (step.kind === "convert") {
      this.reconcile(step.board);
      return;
    }
    // specials go off first
    for (const [r, c, kind] of step.triggered) this.specialFx(r, c, kind, step);
    if (step.triggered.length) {
      sfx.special();
      haptic("big");
      await this.wait(this.full ? 120 : 60);
    } else if (step.cleared.length) {
      sfx.match(combo);
      haptic("match");
    }
    if (combo >= 2) this.cascadeText(combo);
    // clear
    const dying: PieceView[] = [];
    let sx = 0, sy = 0, gold = false;
    const per = this.full ? 7 : 2;
    step.cleared.forEach(([r, c, p], k) => {
      const v = this.views[r][c];
      this.views[r][c] = null;
      const { x, y } = this.pos(r, c);
      sx += x;
      sy += y;
      if (v) {
        dying.push(v);
        v.setDepth(4);
        this.tweens.add({
          targets: v, scale: 1.22, duration: 70, delay: k * 12, ease: "Quad.easeOut",
          onComplete: () =>
            this.tweens.add({
              targets: v, scale: 0, alpha: 0, angle: (Math.random() - 0.5) * 90, duration: 150, ease: "Back.easeIn",
            }),
        });
      }
      this.shards[p[0]]?.explode(per, x, y);
      if (isGilded(p)) {
        gold = true;
        this.coins.explode(this.full ? 6 : 2, x, y);
      }
    });
    if (step.cleared.length) {
      const cx = sx / step.cleared.length, cy = sy / step.cleared.length;
      const color = COLORS[step.cleared[0][2][0]] ?? 0xffffff;
      this.ringBurst(cx, cy, color, 0.9 + Math.min(step.cleared.length, 12) * 0.08);
      if (gold) sfx.gold();
      if (pts > 0) onPoints(pts, cx, cy, gold);
    }
    if (dying.length) {
      await this.wait(230 + Math.min(dying.length, 10) * 12);
      dying.forEach((v) => this.kill(v));
    }
    // newly forged specials
    for (const [r, c, p] of step.created) {
      const v = this.makeView(r, c, p).setScale(0).setDepth(3);
      this.views[r][c] = v;
      const { x, y } = this.pos(r, c);
      this.tweens.add({ targets: v, scale: 1, angle: { from: -120, to: 0 }, duration: 320, ease: "Back.easeOut" });
      this.ringBurst(x, y, 0xffffff, 0.7);
      this.sparks.explode(this.full ? 14 : 4, x, y);
    }
    if (step.created.length) haptic("match");
    // gravity
    const moves: Promise<void>[] = [];
    const landed: PieceView[] = [];
    for (const [fr, c, tr] of step.falls) {
      const v = this.views[fr][c];
      this.views[fr][c] = null;
      this.views[tr][c] = v;
      if (v) {
        landed.push(v);
        moves.push(this.tween({ targets: v, y: this.pos(tr, c).y, duration: 110 + 50 * (tr - fr), ease: "Quad.easeIn" }));
      }
    }
    const spawnCount: Record<number, number> = {};
    for (const [, c] of step.spawns) spawnCount[c] = (spawnCount[c] ?? 0) + 1;
    for (const [r, c, p] of step.spawns) {
      const v = this.makeView(r, c, p, r - spawnCount[c]).setAlpha(0.2);
      this.views[r][c] = v;
      landed.push(v);
      moves.push(
        this.tween({ targets: v, y: this.pos(r, c).y, alpha: 1, duration: 140 + 50 * spawnCount[c], ease: "Quad.easeIn" }),
      );
    }
    await Promise.all(moves);
    if (this.full && landed.length) {
      // landing squash
      await this.tween({ targets: landed, scaleY: 0.86, scaleX: 1.1, duration: 60, yoyo: true, ease: "Sine.easeOut" });
    }
    this.reconcile(step.board);
  }

  private async shuffleFx(board: BoardJ) {
    const all = this.views.flat().filter(Boolean) as PieceView[];
    const mid = (CELL * this.n) / 2;
    this.banner("Перековка!", COPPER);
    await this.tween({ targets: all, x: mid, y: mid, scale: 0.3, angle: 360, duration: 380, ease: "Cubic.easeIn" });
    all.forEach((v) => this.kill(v));
    this.views = this.views.map((row) => row.map(() => null));
    this.ringBurst(mid, mid, COPPER, 4);
    this.reconcile(board);
    const fresh = this.views.flat().filter(Boolean) as PieceView[];
    const targets = fresh.map((v) => ({ v, x: v.x, y: v.y }));
    fresh.forEach((v) => v.setPosition(mid, mid).setScale(0.3));
    await Promise.all(
      targets.map(({ v, x, y }, i) =>
        this.tween({ targets: v, x, y, scale: 1, duration: 360, delay: i * 4, ease: "Back.easeOut" }),
      ),
    );
  }

  // ------------------------------------------------------------------ fx
  private ringBurst(x: number, y: number, color: number, size: number) {
    const ring = this.add.image(x, y, "ring").setDepth(7).setTint(color).setScale(0.15).setBlendMode("ADD");
    this.tweens.add({
      targets: ring, scale: size, alpha: { from: 0.9, to: 0 }, duration: 420, ease: "Cubic.easeOut",
      onComplete: () => ring.destroy(),
    });
  }

  private beam(x: number, y: number, vertical: boolean, color: number) {
    const len = CELL * this.n;
    const b = this.add.image(vertical ? x : len / 2, vertical ? len / 2 : y, "beam").setDepth(7).setBlendMode("ADD").setTint(color);
    b.setDisplaySize(len, 34);
    if (vertical) b.setAngle(90);
    const sy = b.scaleY;
    this.tweens.add({ targets: b, scaleY: { from: sy * 1.8, to: 0 }, alpha: { from: 1, to: 0.2 }, duration: 380, ease: "Quad.easeOut", onComplete: () => b.destroy() });
    // the lance tips fly to the edges
    if (this.full) {
      for (const d of [-1, 1]) {
        const tip = this.add.image(x, y, "lance").setDepth(8).setScale(0.6).setBlendMode("ADD").setAngle(vertical ? 90 : 0);
        this.tweens.add({
          targets: tip, x: vertical ? x : d > 0 ? len + 40 : -40, y: vertical ? (d > 0 ? len + 40 : -40) : y,
          duration: 260, ease: "Quad.easeIn", onComplete: () => tip.destroy(),
        });
      }
    }
  }

  private specialFx(r: number, c: number, kind: string, step: Step) {
    const { x, y } = this.pos(r, c);
    const src = this.board[r]?.[c];
    const color = src ? COLORS[src[0]] : 0xffffff;
    const combo = kind.includes("+");
    if (kind.includes("rh") || combo) this.beam(x, y, false, color);
    if (kind.includes("rv") || combo) this.beam(x, y, true, color);
    if (kind.includes("bomb")) {
      const big = combo ? 2.6 : 1.7;
      this.ringBurst(x, y, color, big * 1.4);
      this.ringBurst(x, y, 0xffffff, big);
      const vx = this.add.image(x, y, "vortex").setDepth(8).setScale(0.5).setBlendMode("ADD").setTint(color);
      this.tweens.add({ targets: vx, scale: big * 1.6, angle: 540, alpha: { from: 1, to: 0 }, duration: 520, ease: "Cubic.easeOut", onComplete: () => vx.destroy() });
      this.sparks.explode(this.full ? 30 : 8, x, y);
    }
    if (kind.includes("prism")) {
      const rays = this.add.image(x, y, "rays").setDepth(8).setBlendMode("ADD").setScale(0.4);
      this.tweens.add({ targets: rays, scale: 4, angle: 120, alpha: { from: 1, to: 0 }, duration: 600, onComplete: () => rays.destroy() });
      // arcs of light to every gem the Core consumes
      const g = this.add.graphics().setDepth(8).setBlendMode("ADD");
      const targets = step.cleared.slice(0, this.full ? 30 : 10);
      for (const [tr, tc, p] of targets) {
        const t = this.pos(tr, tc);
        g.lineStyle(this.full ? 5 : 3, COLORS[p[0]] ?? 0xffffff, 0.9);
        const mx = (x + t.x) / 2 + (Math.random() - 0.5) * 60, my = (y + t.y) / 2 + (Math.random() - 0.5) * 60;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(mx, my);
        g.lineTo(t.x, t.y);
        g.strokePath();
      }
      this.tweens.add({ targets: g, alpha: 0, duration: 420, delay: 80, onComplete: () => g.destroy() });
    }
    const strength = combo ? 0.014 : kind.includes("bomb") || kind.includes("prism") ? 0.009 : 0.005;
    this.cameras.main.shake(this.full ? 200 : 90, this.full ? strength : strength / 2);
    if (this.full && combo) this.cameras.main.flash(160, 255, 240, 220);
  }

  private cascadeLabel: Phaser.GameObjects.Text | null = null;

  private cascadeText(combo: number) {
    if (this.cascadeLabel?.active) {
      this.tweens.killTweensOf(this.cascadeLabel);
      this.cascadeLabel.destroy();
    }
    const words = ["", "", "Каскад ×2", "Ланцюг ×3", "Буря ×4", "Нестримно ×" + combo];
    const text = words[Math.min(combo, 5)];
    const size = 46 + Math.min(combo, 6) * 6;
    const mid = (CELL * this.n) / 2;
    const t = this.add
      .text(mid, mid - 40, text, {
        fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        fontSize: `${size}px`, fontStyle: "900", color: "#fff4e0", stroke: "#7a2f10", strokeThickness: 10,
      })
      .setOrigin(0.5).setDepth(12).setScale(0.3).setAngle(-6);
    this.cascadeLabel = t;
    this.tweens.add({ targets: t, scale: 1, angle: 0, duration: 260, ease: "Back.easeOut" });
    this.tweens.add({ targets: t, y: mid - 120, alpha: 0, duration: 420, delay: 520, ease: "Quad.easeIn", onComplete: () => t.destroy() });
  }

  banner(text: string, color = COPPER) {
    const mid = (CELL * this.n) / 2;
    const band = this.add.image(mid, mid, "beam").setDepth(11).setTint(color).setAlpha(0.85);
    band.setDisplaySize(CELL * this.n, 120);
    const t = this.add
      .text(mid, mid, text, {
        fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        fontSize: "58px", fontStyle: "900", color: "#ffffff", stroke: "#2a0f05", strokeThickness: 10,
      })
      .setOrigin(0.5).setDepth(12);
    band.scaleY = 0;
    t.x = -300;
    this.tweens.add({ targets: band, scaleY: 120 / 32, duration: 180, ease: "Quad.easeOut" });
    this.tweens.add({ targets: t, x: mid, duration: 320, ease: "Back.easeOut" });
    this.tweens.add({
      targets: [band, t], alpha: 0, delay: 1000, duration: 300,
      onComplete: () => { band.destroy(); t.destroy(); },
    });
  }

  private glint(v: PieceView) {
    const gl = this.add.image(v.x - 30, v.y - 30, "glint").setDepth(3).setBlendMode("ADD").setAlpha(0);
    this.tweens.add({
      targets: gl, x: v.x + 30, y: v.y + 30, alpha: { from: 0.8, to: 0 }, duration: 420, ease: "Sine.easeInOut",
      onComplete: () => gl.destroy(),
    });
  }

  /** Tempering round: the forge heats up. */
  setHeat(mult: number) {
    if (mult === this.heat) return;
    const was = this.heat;
    this.heat = mult;
    const g = this.heatGlow.clear();
    const size = CELL * this.n;
    if (mult > 1) {
      for (let k = 0; k < 10; k++) {
        g.lineStyle(4, 0xff6a2a, 0.11 * (10 - k) / 10);
        g.strokeRoundedRect(k * 4, k * 4, size - k * 8, size - k * 8, 22);
      }
      if (was === 1) {
        this.banner(`ГАРТ ×${mult}`, 0xff5a1f);
        if (this.full) this.cameras.main.flash(260, 255, 120, 40);
        haptic("big");
      }
    } else {
      this.heatGlow.setAlpha(0);
    }
    this.applyAmbient();
  }

  /** Board-wide wave in the hero's colour when an ability fires. */
  abilitySurge(color: number) {
    const mid = (CELL * this.n) / 2;
    this.ringBurst(mid, mid, color, 6);
    if (!this.full) return;
    this.ringBurst(mid, mid, 0xffffff, 4);
    const cam = this.cameras.main;
    this.tweens.add({ targets: cam, zoom: 1.04, duration: 140, yoyo: true, ease: "Sine.easeInOut" });
    const all = this.views.flat().filter(Boolean) as PieceView[];
    all.forEach((v) => {
      const d = Math.hypot(v.x - mid, v.y - mid);
      this.tweens.add({ targets: v, scale: 1.15, duration: 110, yoyo: true, delay: d * 0.6 });
    });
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
