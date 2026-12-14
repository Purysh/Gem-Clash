import Phaser from "phaser";
import type { BoardJ, MatchEvent, PieceJ, Step } from "../api";
import { localSwapValid } from "./rules";
import { getPrefs, haptic } from "../telegram";
import { sfx, warmSounds } from "../sound";
import { BIT_SIZE, JUICE, drawBits, drawChunk, drawCoreSeed, drawDrop, drawFruit, drawHalf, drawPit, drawSeed, drawSplat, drawStreak, makeCanvas } from "./fruitArt";
import { FRUIT_SPRITES, boardArt, fruitUrl } from "./fruitSprites";

/*
 * GEM CLASH board — juicy 3D fruit look.
 * Five fruits (apple, pineapple, banana bunch, watermelon, plum) drawn procedurally with Canvas 2D;
 * a cleared fruit is sliced in half and splashes juice. Specials (Lance, Vortex, Core) and gilded fruit. Every effect has an
 * "eco" variant; the scene drops to eco by itself when the device can't keep ~34 fps.
 */

export const COLORS = [0xe8262b, 0x2f5fd8, 0xffd21a, 0x2fae3a, 0x8e2fd0];
export const COLOR_CSS = ["#e8262b", "#2f5fd8", "#ffd21a", "#2fae3a", "#8e2fd0"];
const GOLD = 0xffcf5a;
const COPPER = 0xd98a4e;
const CELL = 100;
const TEX = 96; // gem texture size
const R = 40; // piece radius inside the texture

type Cell = [number, number];
const CASCADE_SPEED = [1, 1.25, 1.5, 2, 3];
type PointsCb = (pts: number, x: number, y: number, gold: boolean) => void;
type Jelly = { sx: number; sy: number };
type PieceView = Phaser.GameObjects.Container & {
  pkey?: string;
  fruitImg?: Phaser.GameObjects.Image; // the fruit itself, animated in place by the idle loop
  base?: number; // its rest scale
  fi?: number; // fruit index
  ph?: number; // idle phase, so the board never moves in lockstep
  jel?: Jelly; // squash-and-stretch factors, tweened (survives reconcile)
  hopAt?: number; // start of a "wave" hop, in scene clock ms
  turnAt?: number; // start of an idle pseudo-3D turn, in scene clock ms
  lift?: number; // px the fruit floats up while selected
  leaf?: Phaser.GameObjects.Image; // separate leaf / crown layer that flutters on its own
  leafOff?: [number, number]; // leaf pivot relative to the body origin, in texture px
  shadow?: Phaser.GameObjects.Image; // soft contact shadow on the tile: shrinks and fades as the fruit rises
  lit?: Phaser.GameObjects.Image; // live highlight (ADD), frame = light direction, see make-fruit-light.py
  shd?: Phaser.GameObjects.Image; // matching shadow on the side away from the light
  kind?: "fruit" | "lance" | "vortex" | "core";
  oy?: number; // rest y of the fruit image inside the cell
  baseRot?: number; // a vertical Lance is the horizontal one turned 90 degrees
  orbit?: Phaser.GameObjects.Image[]; // juice drops circling the Core
};

/*
 * Idle life per fruit: sway (rad) and its speed, breathing (scale) and its speed, bob (px).
 * Apple swings on its stem, the pineapple bobs and waves its crown, the banana bunch swings slowly
 * from its stalk, the watermelon breathes heavily, the plum sways.
 */
const IDLE = [
  { sway: 0.05, swayF: 1.5, br: 0.014, brF: 2.0, bob: 0 },
  { sway: 0.035, swayF: 1.9, br: 0.018, brF: 2.2, bob: 2 },
  { sway: 0.11, swayF: 0.8, br: 0.008, brF: 1.2, bob: 0 },
  { sway: 0.018, swayF: 0.9, br: 0.03, brF: 1.2, bob: 0 },
  { sway: 0.045, swayF: 1.3, br: 0.016, brF: 1.8, bob: 1 },
];
/** How much of a cell a fruit fills: the 3D sprites carry transparent margins, so 1.0 looked small on phones. */
const FRUIT_K = 1.15; // owner's reference: fruit sits inside its tile with a little air around it
const BODY_OY = 0.32 * TEX * 0.92 * FRUIT_K; // fruit is anchored near its bottom so squashes stay planted
/** Flesh colour of the chunks that fly out of each fruit, and seed colour (-1: none). */
/** Where each leaf / crown layer is attached to its fruit (fraction of the sprite): it flutters around this point. */
/** Frame of lit_N / shd_N for the art's own light (up-left, 225 degrees in image space). */
const LIGHT_FRAME = 15;
const LEAF_PIVOT: Record<number, [number, number]> = { 0: [0.43, 0.25], 1: [0.5, 0.34], 4: [0.484, 0.152] };
// juice as it stains the tile: brighter and more saturated than the flesh
const STAIN = [0xff4d5e, 0xffb020, 0xffe04a, 0xff3b6a, 0xb04dff];
const SEEDS = [0x4a2a12, -1, -1, 0x161010, -1];

const isGilded = (p: PieceJ) => (p as unknown[])[2] === 1;
const pieceKey = (p: PieceJ) => `${p[0]}:${p[1]}:${isGilded(p) ? 1 : 0}`;

// ------------------------------------------------------------------- scene
export class BoardScene extends Phaser.Scene {
  private n = 7;
  private views: (PieceView | null)[][] = [];
  private board: BoardJ = [];
  private queue: Promise<void> = Promise.resolve();
  private selected: Cell | null = null;
  private selectRing!: Phaser.GameObjects.Image;
  private selShadow!: Phaser.GameObjects.Image;
  private dragStart: { cell: Cell; x: number; y: number } | null = null;
  private busy = 0;
  private spinners = new Set<Phaser.GameObjects.Image>();
  private pulsers = new Set<Phaser.GameObjects.Image>();
  private shards: Phaser.GameObjects.Particles.ParticleEmitter[] = [];
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private coins!: Phaser.GameObjects.Particles.ParticleEmitter;
  private embers!: Phaser.GameObjects.Particles.ParticleEmitter;
  private ice!: Phaser.GameObjects.Particles.ParticleEmitter;
  private bits: Phaser.GameObjects.Particles.ParticleEmitter[] = [];
  private cinders!: Phaser.GameObjects.Particles.ParticleEmitter;
  private ash!: Phaser.GameObjects.Particles.ParticleEmitter;
  /** the skill whose blow is being shown: each one destroys fruit its own way */
  private skillNow: string | null = null;
  private heatGlow!: Phaser.GameObjects.Graphics;
  private heat = 1;
  private lowFpsFrames = 0;
  private glintTimer = 0;
  private waveTimer = 4000;
  private chunks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private seeds!: Phaser.GameObjects.Particles.ParticleEmitter;
  private mist!: Phaser.GameObjects.Particles.ParticleEmitter;
  private clock = 0;
  public fx: "full" | "eco" = "full";
  public interactive = false;
  public onSwap: (a: Cell, b: Cell) => void = () => undefined;
  /** Second tap on a selected special: fire it where it stands. */
  public onTap: (a: Cell) => void = () => undefined;
  /** While set, the next tap on the board picks a cell for it (the rolling pin) instead of selecting. */
  public pick: ((a: Cell) => void) | null = null;
  /** A special was selected (its kind) or the selection is gone (null): the screen shows how to use it. */
  public onSpecialSelect: (kind: string | null) => void = () => undefined;
  private areaFx: Phaser.GameObjects.Graphics | null = null;
  public onReady: () => void = () => undefined;
  public onFxChange: (fx: "full" | "eco") => void = () => undefined;
  private pendingLocal: { a: Cell; b: Cell } | null = null;

  constructor() {
    super("board");
  }

  private get full() {
    return this.fx === "full";
  }

  preload() {
    // 3D-rendered fruit sprites; any that fail to load fall back to the Canvas drawing.
    // Pictures the loading screen has already downloaded and decoded go straight in; only the missing ones are fetched here.
    for (const key of FRUIT_SPRITES) {
      if (this.textures.exists(`${key}_3d`)) continue;
      const im = boardArt.get(key);
      if (im) this.textures.addImage(`${key}_3d`, im);
      else this.load.image(`${key}_3d`, fruitUrl(key));
    }
    // painted plates (GPT sheet, scripts/ui/banners.py): the cascade burst, the golden tile and medal of a x3 fruit
    for (const k of ["bn_burst", "gold_tile", "medal"])
      if (!this.textures.exists(k)) this.load.image(k, `${import.meta.env.BASE_URL}ui/${k}.webp?v=${__BUILD__}`);
    // live light: 24 highlight / shadow frames, one per light direction. Decoration only: never worth holding the board for.
    for (let i = 0; i < 5; i++) {
      for (const k of ["lit", "shd"]) {
        const im = boardArt.get(`${k}_${i}`);
        if (im && !this.textures.exists(`${k}_${i}_3d`)) this.textures.addSpriteSheet(`${k}_${i}_3d`, im, { frameWidth: 256, frameHeight: 256 });
      }
    }
  }

  /** Texture key for a fruit piece and the scale that maps it to the TEX-sized layout. */
  private fruitTex(key: string): [string, number] {
    const k3 = `${key}_3d`;
    if (this.textures.exists(k3)) {
      const w = this.textures.get(k3).getSourceImage().width || TEX;
      return [k3, TEX / w];
    }
    return [key, 1];
  }

  create() {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    this.fx = getPrefs().effects && !reduced ? "full" : "eco";
    this.makeTextures();
    warmSounds();
    this.drawSlab();
    this.heatGlow = this.add.graphics().setDepth(1).setAlpha(0);
    this.selectRing = this.add.image(0, 0, "select").setVisible(false).setDepth(1).setBlendMode("ADD").setScale(1.25);
    this.tweens.add({ targets: this.selectRing, scale: 1.4, alpha: 0.7, yoyo: true, repeat: -1, duration: 520, ease: "Sine.easeInOut" });
    this.selShadow = this.add.image(0, 0, "selshadow").setVisible(false).setDepth(1);
    this.makeEmitters();
    this.input.on(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    this.input.on(Phaser.Input.Events.POINTER_MOVE, this.onMove, this);
    this.input.on(Phaser.Input.Events.POINTER_UP, () => (this.dragStart = null));
    this.game.canvas.parentElement?.classList.remove("board-loading");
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
      else {
        s.setAlpha(s.getData("breath") ? 0.85 + 0.15 * pulse : pulse);
        const b0 = s.getData("breath") as number | undefined;
        if (b0) s.setScale(b0 * (0.94 + 0.1 * pulse), b0 * (1 - 0.04 * pulse));
      }
    }
    if (this.heat > 1) this.heatGlow.setAlpha(0.55 + 0.3 * Math.sin(this.clock / 300));
    if (!this.full) return;
    // automatic downgrade on weak devices
    const fps = this.game.loop.actualFps;
    this.lowFpsFrames = fps < 34 ? this.lowFpsFrames + 1 : Math.max(0, this.lowFpsFrames - 2);
    if (this.lowFpsFrames > 180) this.setFx("eco");
    this.idle();
    // now and then a soft wave of hops rolls across the board
    this.waveTimer -= dt;
    if (this.waveTimer <= 0 && !this.busy) {
      this.waveTimer = 5500 + Math.random() * 4000;
      const r0 = Math.random() * this.n, c0 = Math.random() * this.n;
      this.views.forEach((row, r) => row.forEach((v, c) => {
        if (v) v.hopAt = this.clock + Math.hypot(r - r0, c - c0) * 75;
      }));
    }
    // idle glints
    this.glintTimer -= dt;
    if (this.glintTimer <= 0 && !this.busy) {
      this.glintTimer = 900 + Math.random() * 900;
      const r = Math.floor(Math.random() * this.n), c = Math.floor(Math.random() * this.n);
      const v = this.views[r]?.[c];
      // now and then a fruit turns round in place (a pseudo-3D spin) instead of just catching the light
      if (v && v.kind === "fruit" && this.full && Math.random() < 0.4) v.turnAt = this.clock;
      else if (v) this.glint(v);
    }
  }

  /** Idle life: every fruit sways, breathes and bobs in its own way (cheap: no tweens, ~49 updates a frame). */
  private idle() {
    const t = this.clock / 1000;
    const sel = this.selected ? this.views[this.selected[0]]?.[this.selected[1]] : null;
    for (const row of this.views)
      for (const v of row) {
        const b = v?.fruitImg;
        if (!v || !b || !b.active) continue;
        const ph = v.ph ?? 0, j = v.jel ?? { sx: 1, sy: 1 }, base = v.base ?? 1;
        const ex = v === sel;
        let rot = v.baseRot ?? 0, br = 0, y = v.oy ?? 0;
        if (v.kind === "core") {
          // heartbeat: lub-dub once every 1.2 s, the juice drops orbit around it
          const k = (t / 1.2 + ph) % 1;
          br = 0.06 * Math.exp(-k * 14) + 0.04 * Math.exp(-Math.max(0, k - 0.18) * 14) * (k > 0.18 ? 1 : 0);
          v.orbit?.forEach((d, i) => {
            const a = t * 1.6 + (i / 5) * Math.PI * 2;
            d.setPosition(Math.cos(a) * 36, Math.sin(a) * 15 + 2).setScale(1.15 + 0.4 * Math.sin(a));
            d.setAlpha(0.65 + 0.35 * Math.sin(a));
          });
        } else if (v.kind === "vortex") {
          // a ticking bomb: quick double throb, a nervous wobble when selected
          const k = (t * 1.4 + ph) % 1;
          br = 0.04 * Math.exp(-k * 10);
          rot += (ex ? 0.12 : 0.05) * Math.sin(t * (ex ? 26 : 5) + ph);
        } else {
          const P = IDLE[v.fi ?? 0];
          rot += P.sway * Math.sin(t * P.swayF * (ex ? 4 : 1) + ph) * (ex ? 2.6 : 1);
          br = P.br * Math.sin(t * P.brF * 2 + ph);
          y -= P.bob * Math.abs(Math.sin(t * P.brF + ph));
        }
        const turn = 1, yaw = 0;
        let puff = 0, puffK = -1;
        if (v.turnAt !== undefined) {
          // "puff" (owner, 2026-12-13: no spinning, it shows the fruit is flat): the fruit swells towards the viewer,
          // rises a little and settles with a soft wobble while its highlight slides over it, so it reads as round
          const k = (this.clock - v.turnAt) / 950;
          if (k >= 1) v.turnAt = undefined;
          else if (k > 0) {
            puffK = k;
            puff = k < 0.3 ? Math.sin((k / 0.3) * (Math.PI / 2)) : Math.cos(((k - 0.3) / 0.7) * Math.PI * 2.5) * Math.exp(-3.2 * (k - 0.3));
            y -= 7 * Math.max(0, puff);
          }
        }
        if (v.hopAt !== undefined) {
          const k = (this.clock - v.hopAt) / 420;
          if (k >= 1) v.hopAt = undefined;
          else if (k > 0) {
            const s = Math.sin(Math.PI * k);
            y -= (v.kind === "fruit" ? 8 : 4) * s; // a small hop: nothing leaves its own tile
            br += k < 0.15 ? -0.08 * (k / 0.15) : 0.05 * s;
            rot += 0.06 * Math.sin(2 * Math.PI * k);
          }
        }
        y -= v.lift ?? 0;
        const sx = base * j.sx * (1 - br * 0.6) * turn * (1 + 0.1 * puff), sy = base * j.sy * (1 + br) * (1 + 0.13 * puff);
        b.setScale(sx, sy);
        b.rotation = rot;
        b.y = y;
        if (v.shadow) {
          const h = Math.max(0, (v.oy ?? 0) - y);
          v.shadow.setScale(0.95 * (1 - h * 0.012) * (1 + 0.05 * puff), 0.95 * (1 - h * 0.012)).setAlpha(0.5 * Math.max(0.25, 1 - h * 0.03));
        }
        if (v.lit && v.shd) {
          // the light stays put in the world: when the fruit tilts or turns, its highlight slides the other way;
          // a slow per-fruit drift keeps the board shimmering, a picked fruit rolls under the light
          let az = 225 - (rot * 180) / Math.PI + 14 * Math.sin(t * 0.7 + ph * 1.7);
          if (ex) az += 40 * Math.sin(t * 2.2);
          az -= (yaw * 180) / Math.PI * 1.6;
          if (puffK >= 0) az += 75 * Math.sin(Math.PI * puffK); // the highlight rolls over the swelling fruit
          const f = ((Math.round(az / 15) % 24) + 24) % 24;
          const a = Math.min(0.6, 0.22 + (v.lift ?? 0) * 0.02 + Math.max(0, (v.oy ?? 0) - y) * 0.012);
          for (const o of [v.lit, v.shd]) {
            if (o.frame.name !== String(f)) o.setFrame(f);
            o.setScale(sx, sy).setRotation(rot).setPosition(b.x, y);
          }
          v.lit.setAlpha(Math.min(0.85, a + 0.4 * Math.max(0, puff)));
        }
        if (v.leaf && v.leafOff) {
          // the leaf rides on the body and flutters around its own stalk (faster when the fruit is picked)
          const [ox, oy] = v.leafOff, cr = Math.cos(rot), sr = Math.sin(rot);
          const lx = ox * sx + Math.sin(yaw) * Math.abs(base) * TEX * 0.32, ly = oy * sy;
          v.leaf.setPosition(b.x + lx * cr - ly * sr, y + lx * sr + ly * cr).setScale(sx, sy);
          const amp = v.fi === 1 ? 0.06 : 0.13;
          v.leaf.rotation = rot + amp * Math.sin(t * (ex ? 9 : v.fi === 1 ? 2.6 : 3.4) + ph * 2) + (v.fi === 1 ? 0 : 0.04);
        }
      }
  }

  /** Squash-and-stretch with a wobbly settle (sx, sy: the starting deformation). */
  private jelly(v: PieceView | null | undefined, sx: number, sy: number, delay = 0, dur = 520) {
    if (!v?.jel || !this.full) return;
    this.tweens.killTweensOf(v.jel);
    this.tweens.add({
      targets: v.jel, sx: { from: sx, to: 1 }, sy: { from: sy, to: 1 },
      duration: dur, delay, ease: "Elastic.easeOut", easeParams: [1.1, 0.32],
    });
  }

  /** Stretch along the move, then wobble back on arrival. */
  private stretch(v: PieceView | null | undefined, horizontal: boolean, dur: number) {
    if (!v?.jel || !this.full) return;
    const [sx, sy] = horizontal ? [1.2, 0.84] : [0.84, 1.2];
    this.tweens.killTweensOf(v.jel);
    this.tweens.add({
      targets: v.jel, sx, sy, duration: dur * 0.6, ease: "Quad.easeOut",
      onComplete: () => this.jelly(v, horizontal ? 0.86 : 1.14, horizontal ? 1.14 : 0.86, dur * 0.4),
    });
  }

  setFx(fx: "full" | "eco") {
    if (this.fx === fx) return;
    this.fx = fx;
    if (fx === "eco")
      for (const v of this.views.flat()) {
        if (!v?.fruitImg) continue;
        if (v.jel) { this.tweens.killTweensOf(v.jel); v.jel.sx = v.jel.sy = 1; }
        v.fruitImg.setScale(v.base ?? 1).setRotation(v.baseRot ?? 0).setY(v.oy ?? 0);
        for (const o of [v.lit, v.shd]) o?.setFrame(LIGHT_FRAME).setScale(v.base ?? 1).setRotation(0).setY(v.oy ?? 0).setAlpha(0.22);
      }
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
    COLORS.forEach((_, i) => {
      for (const [key, draw] of [
        [`gem_${i}`, (c: CanvasRenderingContext2D) => drawFruit(c, i, h, h - 2, R * 0.92)],
        [`half_l_${i}`, (c: CanvasRenderingContext2D) => drawHalf(c, i, h, h, R * 0.92, -1)],
        [`half_r_${i}`, (c: CanvasRenderingContext2D) => drawHalf(c, i, h, h, R * 0.92, 1)],
      ] as const) {
        if (!this.textures.exists(key)) this.textures.addCanvas(key, makeCanvas(TEX, TEX, draw));
      }
    });
    if (!this.textures.exists("drop")) this.textures.addCanvas("drop", makeCanvas(16, 16, (c) => drawDrop(c, 16)));
    for (let k = 0; k < 3; k++)
      if (!this.textures.exists(`splat_${k}`)) this.textures.addCanvas(`splat_${k}`, makeCanvas(128, 128, (c) => drawSplat(c, 128, 31 + k * 17)));
    if (!this.textures.exists("coreseed")) this.textures.addCanvas("coreseed", makeCanvas(TEX, TEX, (c) => drawCoreSeed(c, TEX)));
    if (!this.textures.exists("seed")) this.textures.addCanvas("seed", makeCanvas(9, 13, (c) => drawSeed(c, 9, 13)));
    COLORS.forEach((_, i) => {
      if (this.textures.exists(`bits_${i}`)) return;
      const t = this.textures.addCanvas(`bits_${i}`, makeCanvas(BIT_SIZE * 3, BIT_SIZE, (c) => drawBits(c, i)))!;
      for (let k = 0; k < 3; k++) t.add(String(k), 0, k * BIT_SIZE, 0, BIT_SIZE, BIT_SIZE);
    });
    if (!this.textures.exists("chunk")) this.textures.addCanvas("chunk", makeCanvas(16, 16, (c) => drawChunk(c, 16)));
    if (!this.textures.exists("pit")) this.textures.addCanvas("pit", makeCanvas(18, 24, (c) => drawPit(c, 18, 24)));
    if (!this.textures.exists("streak")) this.textures.addCanvas("streak", makeCanvas(256, 24, (c) => drawStreak(c, 256, 24)));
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
    // Selection: a soft warm halo behind the fruit and a shadow under it (the fruit itself floats up)
    for (let k = 14; k > 0; k--) g.fillStyle(0xfff1b8, 0.05).fillCircle(CELL / 2, CELL / 2, k * 3.4);
    gen("select", CELL);
    for (let k = 8; k > 0; k--) g.fillStyle(0x000000, 0.07).fillEllipse(40, 12, k * 9, k * 2.6);
    gen("selshadow", 80, 24);
    // an ice cube: pale block, bright top face, a glint
    g.fillStyle(0x6fc9f0, 0.95).fillRoundedRect(1, 3, 18, 17, 4);
    g.fillStyle(0xbfeeff, 1).fillRoundedRect(1, 1, 18, 9, 4);
    g.fillStyle(0xffffff, 0.95).fillRect(4, 3, 6, 2);
    g.lineStyle(1.5, 0xe8fbff, 0.9).strokeRoundedRect(1, 1, 18, 19, 4);
    gen("cube", 20, 21);
    g.destroy();
  }

  private drawSlab() {
    const g = this.add.graphics().setDepth(0);
    for (let r = 0; r < this.n; r++)
      for (let c = 0; c < this.n; c++) {
        // owner's reference (2026-12-12): every cell is its own rounded violet tile with a soft rim and a gap
        const x = c * CELL + 3, y = r * CELL + 3, w = CELL - 6, rad = 14;
        g.fillStyle(0x0d0822, 0.6).fillRoundedRect(x, y + 2, w, w, rad);
        g.fillStyle(0x221b46, 1).fillRoundedRect(x, y, w, w, rad);
        g.fillStyle(0x282050, 1).fillRoundedRect(x + 2, y + 2, w - 4, w * 0.5, { tl: rad - 2, tr: rad - 2, bl: 6, br: 6 });
        g.fillStyle(0x221b46, 1).fillRoundedRect(x + 2, y + w * 0.32, w - 4, w * 0.66, rad - 2);
        g.lineStyle(2, 0x41357a, 0.5).strokeRoundedRect(x + 1, y + 1, w - 2, w - 2, rad - 1);
      }
  }

  private makeEmitters() {
    this.shards = JUICE.map((tint) =>
      this.add.particles(0, 0, "drop", {
        emitting: false,
        speed: { min: 160, max: 460 },
        gravityY: 1100,
        lifespan: { min: 380, max: 760 },
        scale: { start: 1.0, end: 0.25 },
        alpha: { start: 1, end: 0.2 },
        tint,
        maxAliveParticles: 300,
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
    // flesh chunks, seeds and citrus mist: tinted per fruit right before each burst
    this.chunks = this.add.particles(0, 0, "chunk", {
      emitting: false,
      speed: { min: 150, max: 400 },
      angle: { min: 195, max: 345 },
      gravityY: 1350,
      lifespan: { min: 520, max: 860 },
      scale: { min: 0.7, max: 1.25 },
      rotate: { min: 0, max: 360 },
      alpha: { start: 1, end: 0, ease: "Quad.easeIn" },
      maxAliveParticles: 160,
    }).setDepth(8);
    this.seeds = this.add.particles(0, 0, "seed", {
      emitting: false,
      speed: { min: 180, max: 430 },
      angle: { min: 190, max: 350 },
      gravityY: 1450,
      lifespan: { min: 600, max: 900 },
      scale: { min: 0.8, max: 1.15 },
      rotate: { min: 0, max: 360 },
      alpha: { start: 1, end: 0, ease: "Quad.easeIn" },
      maxAliveParticles: 120,
    }).setDepth(8);
    this.mist = this.add.particles(0, 0, "dot", {
      emitting: false,
      speed: { min: 70, max: 280 },
      angle: { min: 200, max: 340 },
      gravityY: 320,
      lifespan: { min: 380, max: 620 },
      scale: { start: 0.55, end: 0 },
      alpha: { start: 0.9, end: 0 },
      tint: 0xfff27a,
      blendMode: "ADD",
      maxAliveParticles: 160,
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
    // juicy pieces of each fruit: wedges with skin, glistening lumps of flesh, scraps of peel
    this.bits = COLORS.map((_, i) =>
      this.add.particles(0, 0, `bits_${i}`, {
        frame: ["0", "1", "1", "2"],
        emitting: false,
        speed: { min: 120, max: 360 },
        angle: { min: 200, max: 340 },
        gravityY: 1300,
        lifespan: { min: 520, max: 880 },
        scale: { min: 0.8, max: 1.45 },
        rotate: { start: 0, end: 420 },
        alpha: { start: 1, end: 0, ease: "Cubic.easeIn" },
        maxAliveParticles: 120,
      }).setDepth(8),
    );
    // ice cubes scatter far across the board, bounce-less, tumbling
    this.ice = this.add.particles(0, 0, "cube", {
      emitting: false,
      speed: { min: 220, max: 820 },
      angle: { min: 0, max: 360 },
      gravityY: 1500,
      lifespan: { min: 700, max: 1200 },
      scale: { min: 0.55, max: 1.25 },
      rotate: { start: 0, end: 540 },
      alpha: { start: 1, end: 0, ease: "Quad.easeIn" },
      maxAliveParticles: 260,
    }).setDepth(10);
    // burning fruit crumbles into cinders that drift up and dark ash that falls
    this.cinders = this.add.particles(0, 0, "dot", {
      emitting: false,
      speed: { min: 30, max: 140 },
      angle: { min: 240, max: 300 },
      gravityY: -260,
      lifespan: { min: 600, max: 1200 },
      scale: { start: 0.6, end: 0 },
      tint: [0xffd36b, 0xff8a2a, 0xff4a1a],
      blendMode: "ADD",
      maxAliveParticles: 260,
    }).setDepth(9);
    this.ash = this.add.particles(0, 0, "chunk", {
      emitting: false,
      speed: { min: 40, max: 160 },
      angle: { min: 0, max: 360 },
      gravityY: 700,
      lifespan: { min: 500, max: 900 },
      scale: { min: 0.35, max: 0.8 },
      rotate: { min: 0, max: 360 },
      tint: 0x2a1a14,
      alpha: { start: 0.9, end: 0 },
      maxAliveParticles: 160,
    }).setDepth(8);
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
    v.fruitImg = undefined;
    const [color, sp] = p;
    v.pkey = pieceKey(p);
    v.kind = "fruit";
    v.baseRot = 0;
    v.orbit = undefined;
    v.ph ??= Math.random() * Math.PI * 2;
    v.jel ??= { sx: 1, sy: 1 };
    v.lift ??= 0;
    if (sp === "prism") {
      // the Core: a beating golden fruit stone with five juice drops in orbit
      const rays = this.add.image(0, 0, "rays").setScale(0.7).setAlpha(0.5).setBlendMode("ADD");
      rays.setData("spin", 0.9);
      this.spinners.add(rays);
      v.orbit = JUICE.map((tint, i) => this.add.image(Math.cos(i * 1.257) * 36, Math.sin(i * 1.257) * 15, "drop").setTint(tint));
      const [ck, cs] = this.fruitTex(this.textures.exists("core3_3d") ? "core3" : "core");
      const seed = this.add.image(0, 0, ck === "core" ? "coreseed" : ck);
      v.kind = "core";
      v.fruitImg = seed;
      v.base = ck === "core" ? 1.12 : (ck === "core3_3d" ? 0.98 : 1.18) * cs; // painted art must stay inside its tile
      v.oy = 0;
      v.add([rays, ...v.orbit, seed]);
    } else {
      const lance = sp === "rh" || sp === "rv", vortex = sp === "bomb";
      // 2D art: the bomb is its own sprite; a lance is the plain fruit under a big double arrow
      // 3D renders: a toy rocket for the lance, a round bomb with a lit fuse (older 2D art as fallback)
      const blade = sp === "rh" ? `knife_${color}` : `dagger_${color}`;
      const rocket = lance && this.textures.exists(`${blade}_3d`);
      const bomb3 = vortex && this.textures.exists(`bomb3_${color}_3d`);
      const bombArt = vortex && (bomb3 || this.textures.exists(`vortex_${color}_3d`));
      const layered = !lance && !vortex && this.textures.exists(`leaf_${color}_3d`) && this.textures.exists(`body_${color}_3d`);
      const lit = !lance && !vortex && this.textures.exists(`lit_${color}_3d`);
      const [gk, gs] = this.fruitTex(rocket ? blade : bomb3 ? `bomb3_${color}` : bombArt ? `vortex_${color}` : layered ? `body_${color}` : `gem_${color}`);
      const body = this.add.image(0, 0, gk).setScale(0.92 * gs * FRUIT_K);
      v.fruitImg = body;
      v.fi = color;
      if (rocket) {
        v.kind = "lance";
        // the owner's painted blades: a knife lies along the row, a dagger points down the column
        v.base = 0.96 * gs; // owner, 2026-12-13: nothing may stick out of its own tile
        v.oy = 0;
        v.baseRot = 0; // radians, kept by the idle animation
        body.setRotation(v.baseRot);
      } else if (bombArt) {
        v.kind = "vortex";
        v.base = (bomb3 ? 0.96 : 1.3) * gs;
        v.oy = 0;
      } else {
        v.kind = lance ? "lance" : "fruit";
        v.base = 0.92 * FRUIT_K * gs;
        body.setOrigin(0.5, 0.82);
        v.oy = BODY_OY;
      }
      body.y = v.oy;
      v.shadow = undefined;
      if (v.kind === "fruit") {
        v.shadow = this.add.image(0, CELL * 0.37, "selshadow").setAlpha(0.5).setScale(0.95);
        v.add(v.shadow);
      }
      v.add(body);
      v.leaf = undefined;
      v.lit = v.shd = undefined;
      if (lit) {
        // the light is drawn, not painted: a shadow and a highlight that slide over the fruit as it moves
        // painted art stays as the owner drew it; the live highlight only shimmers on top, no extra shadow
        v.shd = this.add.image(0, v.oy, `shd_${color}_3d`, LIGHT_FRAME).setOrigin(body.originX, body.originY).setScale(body.scaleX).setVisible(false);
        v.lit = this.add.image(0, v.oy, `lit_${color}_3d`, LIGHT_FRAME).setOrigin(body.originX, body.originY).setScale(body.scaleX).setBlendMode("ADD");
        v.add([v.shd, v.lit]);
      }
      if (layered) {
        const [px, py] = LEAF_PIVOT[color] ?? [0.5, 0.3];
        const [lk] = this.fruitTex(`leaf_${color}`);
        const w = body.width, h = body.height;
        v.leaf = this.add.image(0, v.oy, lk).setOrigin(px, py);
        v.leafOff = [(px - 0.5) * w, (py - 0.82) * h];
        // placed and sized like the body from the start: in eco mode the idle loop never moves it
        const bs = body.scaleX;
        v.leaf.setScale(bs).setPosition(v.leafOff[0] * bs, v.oy + v.leafOff[1] * bs);
        v.add(v.leaf);
      }
      if (rocket) {
        // two glints at both ends of the blade's axis show which way it cuts
        const k = TEX / 2;
        for (const d of [-1, 1]) {
          const fx = sp === "rh" ? d * 0.74 * k : 0, fy = sp === "rh" ? 0 : d * 0.74 * k;
          const f = this.add.image(fx, fy, "flare").setBlendMode("ADD").setScale(0.8).setTint(JUICE[color] ?? 0xffffff);
          f.setData("spin", d * 6);
          this.spinners.add(f);
          this.pulsers.add(f);
          v.addAt(f, 0);
        }
      } else if (lance) {
        const [ak, as] = this.fruitTex("arrow");
        const l = this.add.image(0, 0, ak === "arrow" ? "lance" : ak).setScale(ak === "arrow" ? 0.86 : 1.02 * as);
        if (sp === "rv") l.setAngle(90);
        l.setData("breath", l.scaleX);
        this.pulsers.add(l);
        v.add(l);
      } else if (vortex && bombArt) {
        // the lit fuse: a spark that twinkles at the fuse tip
        const k = (TEX * (bomb3 ? 1.0 : 1.3)) / 192;
        const [sx, sy] = bomb3 ? [0.29 * TEX, -0.31 * TEX] : [72 * k, -62 * k]; // the painted star on the fuse
        const f = this.add.image(sx, sy, "flare").setBlendMode("ADD").setScale(1.1);
        f.setData("spin", 5);
        this.spinners.add(f);
        this.pulsers.add(f);
        v.add(f);
      } else if (vortex) {
        const vx = this.add.image(0, 0, "vortex").setScale(0.8);
        vx.setData("spin", 3.2);
        this.spinners.add(vx);
        v.addAt(vx, 0);
      }
    }
    if (isGilded(p)) this.gild(v);
  }

  /**
   * A golden fruit (worth several times the points) must be told apart at a glance (owner, 2026-12-14: the thin ring
   * read as an ordinary fruit). It lies on a tile of cast gold that breathes with light, a glint sweeps over it,
   * stars twinkle in the corners and a medal in the corner says how much it multiplies.
   */
  private gild(v: PieceView) {
    if (!this.textures.exists("gold_tile")) {
      v.addAt(this.add.image(0, 0, "gold_rim").setScale(0.94), 0);
      return;
    }
    const tile = this.add.image(0, 0, "gold_tile");
    tile.setScale((CELL * 0.97) / tile.width);
    const glow = this.add.image(0, 0, "dot").setBlendMode("ADD").setTint(0xffd34d).setScale(4.4).setAlpha(0.5);
    glow.setData("breath", glow.scaleX);
    this.pulsers.add(glow);
    v.addAt(tile, 0);
    v.addAt(glow, 0);
    for (const [fx, fy, sp] of [[-0.33, -0.33, 1.6], [0.34, 0.1, -2.2]] as const) {
      const f = this.add.image(CELL * fx, CELL * fy, "flare").setBlendMode("ADD").setScale(0.9);
      f.setData("spin", sp);
      this.spinners.add(f);
      this.pulsers.add(f);
      v.add(f);
    }
    const medal = this.add.image(CELL * 0.31, CELL * 0.29, "medal");
    medal.setScale((CELL * 0.4) / medal.width);
    const txt = this.add.text(medal.x, medal.y - CELL * 0.045, `×${this.gildMult}`, {
      fontFamily: "Nunito, Rubik, system-ui, sans-serif", fontSize: "21px", fontStyle: "900", color: "#7a3a00",
    }).setOrigin(0.5);
    v.add([medal, txt]);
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
      if (v) this.tweens.add({ targets: v, scale: 1, lift: 0, duration: 140, ease: "Quad.easeOut" });
    }
    if (this.selected && this.areaFx?.visible) this.onSpecialSelect(null);
    this.selected = null;
    this.selectRing?.setVisible(false);
    this.selShadow?.setVisible(false);
    this.areaFx?.setVisible(false);
  }

  /** Glow over the cells a selected special will hit: its row, its column or the 3x3 square. */
  private showArea(cell: Cell, kind: string) {
    const g = (this.areaFx ??= this.add.graphics().setDepth(1).setBlendMode("ADD"));
    this.tweens.killTweensOf(g);
    g.clear().setVisible(true).setAlpha(0.3);
    const [r, c] = cell, n = this.n;
    g.fillStyle(kind === "bomb" ? 0xff8a3a : 0xffe14d, 1);
    if (kind === "rh") g.fillRoundedRect(4, r * CELL + 8, n * CELL - 8, CELL - 16, 26);
    else if (kind === "rv") g.fillRoundedRect(c * CELL + 8, 4, CELL - 16, n * CELL - 8, 26);
    else if (kind === "bomb") {
      const r0 = Math.max(0, r - 1), c0 = Math.max(0, c - 1), r1 = Math.min(n - 1, r + 1), c1 = Math.min(n - 1, c + 1);
      g.fillRoundedRect(c0 * CELL + 6, r0 * CELL + 6, (c1 - c0 + 1) * CELL - 12, (r1 - r0 + 1) * CELL - 12, 30);
    } else g.setVisible(false);
    this.tweens.add({ targets: g, alpha: 0.55, yoyo: true, repeat: -1, duration: 420, ease: "Sine.easeInOut" });
    this.onSpecialSelect(kind);
  }

  private onDown(p: Phaser.Input.Pointer) {
    if (!this.interactive || this.busy) return;
    const cell = this.cellAt(p.x, p.y);
    if (!cell) return;
    if (this.pick) {
      const fn = this.pick;
      this.pick = null;
      this.clearSelection();
      this.interactive = false;
      haptic("tap");
      fn(cell);
      return;
    }
    if (this.selected) {
      const [r0, c0] = this.selected;
      if (Math.abs(r0 - cell[0]) + Math.abs(c0 - cell[1]) === 1) {
        const a = this.selected;
        this.clearSelection();
        this.trySwap(a, cell);
        return;
      }
      const again = r0 === cell[0] && c0 === cell[1] && !!this.board[r0]?.[c0]?.[1];
      this.clearSelection();
      if (again) {
        // second tap on the same special: it fires
        this.dragStart = null;
        this.interactive = false;
        haptic("tap");
        this.onTap(cell);
        return;
      }
    }
    this.selected = cell;
    const { x, y } = this.pos(cell[0], cell[1]);
    this.selectRing.setPosition(x, y).setVisible(true);
    this.selShadow.setPosition(x, y + CELL * 0.36).setVisible(true);
    const v = this.views[cell[0]][cell[1]];
    if (v) {
      v.lift ??= 0;
      this.tweens.add({ targets: v, scale: 1.1, lift: 12, duration: 160, ease: "Back.easeOut" });
    }
    this.dragStart = { cell, x: p.x, y: p.y };
    const sp = this.board[cell[0]]?.[cell[1]]?.[1];
    if (sp) this.showArea(cell, String(sp));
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
      this.jelly(va, 1.15, 0.85, 0, 420);
      this.jelly(vb, 0.9, 1.1, 0, 420);
      sfx.invalid();
      haptic("error");
      this.busy--;
      return;
    }
    const horiz = a[0] === b[0];
    this.stretch(va, horiz, 150);
    this.stretch(vb, horiz, 150);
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

  /** How much a golden fruit multiplies its points (shown on its medal). */
  public gildMult = 3;

  playEvent(ev: MatchEvent, isMine: boolean, onPoints: PointsCb, gildedMult = 3) {
    this.gildMult = gildedMult;
    return this.enqueue(async () => {
      // an event can arrive before the first board is drawn (slow start, the bot moves first): nothing to animate yet,
      // the board itself comes with setBoard
      if (!this.views.length) return;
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
            this.stretch(va, a[0] === b[0], 190);
            this.stretch(vb, a[0] === b[0], 190);
            await Promise.all([
              this.tween({ targets: va, x: pb.x, y: pb.y, scale: 1, duration: 190, ease: "Cubic.easeInOut" }),
              this.tween({ targets: vb, x: pa.x, y: pa.y, duration: 190, ease: "Cubic.easeInOut" }),
            ]);
            this.views[a[0]][a[1]] = vb;
            this.views[b[0]][b[1]] = va;
          }
        }
      }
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
        // long cascades speed up so one move never drags: x1, x1.25, x1.5, x2, then x3
        const k = CASCADE_SPEED[Math.min(Math.max(combo, 1), CASCADE_SPEED.length) - 1];
        this.tweens.timeScale = k;
        this.time.timeScale = k;
        await this.playStep(steps[i], combo, pts, onPoints);
      }
      this.tweens.timeScale = 1;
      this.time.timeScale = 1;
    });
  }

  private async playStep(step: Step, combo: number, pts: number, onPoints: PointsCb) {
    if (step.kind === "shuffle") return this.shuffleFx(step.board);
    // conversions (abilities, Core combos): the gem is re-forged in place
    // each strike re-forges its fruit its own way (lightning, leaf whirl, vortex, coin rain, fireball)
    const how = this.full ? this.skillNow : null;
    let convWait = step.kind === "convert" ? 300 : 180;
    step.converted.forEach(([r, c, p], k) => {
      const v = this.views[r][c];
      if (!v) return;
      const { x, y } = this.pos(r, c);
      convWait = Math.max(convWait, this.convertFx(v, p, how, k, x, y));
    });
    if (step.converted.length) await this.wait(convWait);
    if (step.kind === "convert") {
      this.skillNow = null;
      this.reconcile(step.board);
      return;
    }
    // specials go off first, after a short wind-up so the blast reads as caused by them
    if (step.triggered.length && this.full) await this.chargeUp(step);
    for (const [r, c, kind] of step.triggered) this.specialFx(r, c, kind, step);
    if (step.triggered.length) {
      sfx.special(step.triggered[0][2]);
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
    const per = this.full ? 10 : 3;
    if (step.cleared.length >= 2) this.slash(step.cleared.map(([r, c]) => this.pos(r, c)));
    // fruit of the match that forges a special flies into it instead of being sliced
    const forgeTo = (r: number, c: number, p: PieceJ) => {
      if (!this.full || p[1]) return null;
      const t = step.created.find(([cr, cc, cp]) => cp[0] === p[0] && (cr === r || cc === c) && Math.abs(cr - r) + Math.abs(cc - c) <= 4)
        ?? step.created.find(([cr, cc, cp]) => cp[0] === p[0] && Math.abs(cr - r) + Math.abs(cc - c) <= 3);
      return t ? this.pos(t[0], t[1]) : null;
    };
    // how the blade meets each fruit: along its row, down its column, or blasted into quarters
    const gone = new Set(step.cleared.map(([r, c]) => `${r},${c}`));
    const blast = step.triggered.length > 0 || step.kind === "combo" || step.kind === "prism";
    const cutOf = (r: number, c: number, p: PieceJ): "v" | "h" | "x" => {
      if (blast) return "x";
      const same = (rr: number, cc: number) => gone.has(`${rr},${cc}`) && step.cleared.some(([a, b, q]) => a === rr && b === cc && q[0] === p[0]);
      const row = same(r, c - 1) || same(r, c + 1), col = same(r - 1, c) || same(r + 1, c);
      if (row && col) return "x";
      return row ? "h" : "v";
    };
    // each blow destroys fruit its own way: skills first, then the specials that went off, else a plain cut
    const trig = step.triggered.map((t) => String(t[2]));
    const skill = step.kind === "ability" ? this.skillNow : null;
    if (step.kind === "ability") this.skillNow = null;
    const style = skill === "inferno" ? "burn" : skill === "frost" ? "ice"
      : step.kind === "prism" || trig.some((k) => k.includes("prism")) ? "zap"
      : trig.some((k) => k.includes("bomb")) ? "tear"
      : skill === "volt" || trig.some((k) => k.includes("rh") || k.includes("rv")) ? "blade" : "cut";
    const src0 = step.triggered[0] ? this.pos(step.triggered[0][0], step.triggered[0][1]) : null;
    const bladeCut = (r: number, c: number): "v" | "h" | "x" => {
      for (const [tr, tc, k] of step.triggered) {
        const kk = String(k);
        if (tr === r && (kk.includes("rh") || kk.includes("+"))) return "h";
        if (tc === c && (kk.includes("rv") || kk.includes("+"))) return "v";
      }
      return "h";
    };
    step.cleared.forEach(([r, c, p], k) => {
      const v = this.views[r][c];
      this.views[r][c] = null;
      const { x, y } = this.pos(r, c);
      sx += x;
      sy += y;
      if (v) dying.push(v);
      const fruit = p[1] === "prism" ? -1 : p[0];
      const into = v ? forgeTo(r, c, p) : null;
      if (v && into) {
        v.setDepth(4);
        this.tweens.add({ targets: v, x: into.x, y: into.y, scale: 0.55, duration: 170, ease: "Cubic.easeIn" });
        this.shards[fruit]?.explode(3, x, y);
      } else if (v && fruit >= 0) {
        v.setVisible(false);
        const far = src0 ? Math.hypot(x - src0.x, y - src0.y) : 0;
        const crowd = step.cleared.length;
        if (style === "burn") this.burnFruit(fruit, x, y, k * 18);
        else if (style === "ice") this.freezeFruit(fruit, x, y, k * 16, crowd);
        else if (style === "zap") this.zapFruit(fruit, x, y, k * 22, src0 ?? { x, y: -40 });
        else if (style === "tear") this.breakFruit(fruit, x, y, far * 0.6, "bomb", crowd, src0 ?? undefined);
        // the blade sweeps outwards from the special, cutting along its line
        else if (style === "blade") this.breakFruit(fruit, x, y, far * 0.45, bladeCut(r, c) === "v" ? "v" : "h", crowd);
        else this.breakFruit(fruit, x, y, Math.min(k * 15, 60), "match", crowd, undefined, cutOf(r, c, p));
      } else if (v) {
        this.tweens.add({ targets: v, scale: 0, alpha: 0, duration: 200, ease: "Back.easeIn" });
      }
      if (fruit >= 0) this.shards[fruit]?.explode(per, x, y);
      if (isGilded(p)) {
        gold = true;
        this.coins.explode(this.full ? 6 : 2, x, y);
      }
    });
    // every fruit kind sounds like itself; one voice per kind keeps big cascades clean
    const kinds = new Map<number, number>();
    for (const [, , p] of step.cleared) if (p[1] !== "prism") kinds.set(p[0], (kinds.get(p[0]) ?? 0) + 1);
    if (kinds.size) [...kinds].forEach(([fi, cnt], k) => sfx.fruit(fi, cnt, k * 40));
    else if (step.cleared.length) sfx.splash(step.cleared.length);
    if (this.full && (kinds.get(3) ?? 0) >= 3 && !step.triggered.length) this.cameras.main.shake(140, 0.0035);
    if (step.cleared.length) {
      const cx = sx / step.cleared.length, cy = sy / step.cleared.length;
      const color = COLORS[step.cleared[0][2][0]] ?? 0xffffff;
      this.ringBurst(cx, cy, color, 0.9 + Math.min(step.cleared.length, 12) * 0.08);
      if (gold) sfx.gold();
      if (pts > 0) onPoints(pts, cx, cy, gold);
    }
    if (dying.length) {
      await this.wait(270 + Math.min(dying.length, 10) * 10);
      dying.forEach((v) => this.kill(v));
    }
    // newly forged specials
    for (const [r, c, p] of step.created) {
      const v = this.makeView(r, c, p).setScale(0).setDepth(3);
      this.views[r][c] = v;
      const { x, y } = this.pos(r, c);
      this.tweens.add({ targets: v, scale: 1, angle: { from: -120, to: 0 }, duration: 320, ease: "Back.easeOut" });
      this.jelly(v, 0.7, 1.35, 120, 640);
      sfx.forge();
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
    if (landed.length) {
      // landing: squash into the cell and wobble back (non-blocking, the jelly survives reconcile)
      landed.forEach((v) => this.jelly(v, 1.2, 0.78, Math.round(v.x / CELL) * 14, 560));
      sfx.land();
      if (this.full) await this.wait(50);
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
  /**
   * Wind-up before specials fire (~140 ms): a Lance draws back, a Vortex spins up and pulls its 3x3 in,
   * a Core swells. A combo first slams its two specials together while the board dims.
   */
  private async chargeUp(step: Step) {
    const first = step.triggered[0];
    const isCombo = String(first[2]).includes("+");
    const tasks: Promise<void>[] = [];
    if (isCombo) {
      const [r, c] = first;
      const at = this.pos(r, c);
      const partner = [[0, 1], [0, -1], [1, 0], [-1, 0]]
        .map(([dr, dc]) => [r + dr, c + dc] as Cell)
        .find(([pr, pc]) => this.board[pr]?.[pc]?.[1] && this.views[pr]?.[pc]);
      const vm = this.views[r][c], vp = partner ? this.views[partner[0]][partner[1]] : null;
      const dim = this.add.rectangle(CELL * this.n / 2, CELL * this.n / 2, CELL * this.n, CELL * this.n, 0x05080a, 0).setDepth(3.5);
      this.tweens.add({ targets: dim, fillAlpha: 0.45, duration: 140, yoyo: true, hold: 140, onComplete: () => dim.destroy() });
      [vm, vp].forEach((v) => v?.setDepth(5));
      if (vp) tasks.push(this.tween({ targets: vp, x: at.x, y: at.y, angle: 180, scale: 0.9, duration: 200, ease: "Cubic.easeIn" }));
      if (vm) tasks.push(this.tween({ targets: vm, scale: 1.35, angle: -60, duration: 200, ease: "Back.easeIn" }));
      this.cameras.main.zoomTo(1.05, 200, "Sine.easeOut");
      sfx.comboCharge();
      await Promise.all(tasks);
      this.cameras.main.zoomTo(1, 260, "Sine.easeOut");
      this.cameras.main.flash(120, 255, 250, 235);
      return;
    }
    for (const [r, c, kind] of step.triggered.slice(0, 4)) {
      const v = this.views[r]?.[c];
      if (!v) continue;
      v.setDepth(5);
      if (kind === "bomb") {
        const at = this.pos(r, c);
        tasks.push(this.tween({ targets: v, angle: 200, scale: 1.25, duration: 150, ease: "Quad.easeIn" }));
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            const n = (dr || dc) ? this.views[r + dr]?.[c + dc] : null;
            if (n) this.tweens.add({ targets: n, x: n.x + (at.x - n.x) * 0.28, y: n.y + (at.y - n.y) * 0.28, angle: 25, duration: 150, ease: "Quad.easeIn" });
          }
      } else if (kind === "prism") {
        tasks.push(this.tween({ targets: v, scale: 1.4, duration: 150, ease: "Back.easeIn" }));
      } else {
        // the lance draws back along its own axis, then snaps
        const horiz = kind === "rh";
        tasks.push(this.tween({ targets: v, scaleX: horiz ? 0.7 : 1.15, scaleY: horiz ? 1.15 : 0.7, duration: 120, ease: "Quad.easeOut" }));
      }
    }
    await Promise.all(tasks);
  }

  /**
   * A strike re-forges a fruit, each its own way; returns how long the board should wait for it (ms).
   *  volt: a bolt from above flattens the fruit into a blade; forest: a whirl of leaves spins it into a watermelon;
   *  cosmos: a violet vortex twists it away and the Lightning rises out; king: coins rain on the tile and a Bomb pops up;
   *  inferno: a fireball drops and leaves a Bomb.
   */
  private convertFx(v: PieceView, p: PieceJ, skill: string | null, k: number, x: number, y: number): number {
    const swap = () => v.active && this.dress(v, p);
    const pop = (delay: number, color: number) => this.time.delayedCall(delay, () => {
      if (!v.active) return;
      swap();
      v.setScale(0.2).setAngle(0);
      this.tweens.add({ targets: v, scale: 1, duration: 260, ease: "Back.easeOut", easeParams: [2.4] });
      this.jelly(v, 0.75, 1.3, 100, 560);
      this.ringBurst(x, y, color, 0.8);
      this.sparks.setParticleTint(color);
      this.sparks.explode(10, x, y);
      this.sparks.setParticleTint(0xffffff);
    });
    v.setDepth(4);
    this.time.delayedCall(900, () => v.active && v.setDepth(2));
    if (skill === "volt") {
      const d = 90 + k * 170;
      this.time.delayedCall(d, () => {
        this.bolt({ x: x + (Math.random() - 0.5) * 80, y: -30 }, { x, y }, 0xffe14a, 300);
        this.cameras.main.shake(70, 0.003);
        this.tweens.add({ targets: v, scaleY: 0.25, scaleX: 1.35, duration: 90, ease: "Quad.easeIn" });
      });
      pop(d + 100, 0xffe14a);
      return d + 330;
    }
    if (skill === "forest") {
      const d = k * 45;
      this.time.delayedCall(d, () => {
        // leaves circle in on the fruit while it spins small
        for (let j = 0; j < 5; j++) {
          const lf = this.add.image(x, y, "chunk").setDepth(6).setTint(j % 2 ? 0x3fbf3f : 0x9be04a).setScale(1.3, 0.7);
          const a0 = (j / 5) * Math.PI * 2;
          this.tweens.addCounter({ from: 0, to: 1, duration: 260, onUpdate: (tw) => {
            const t = tw.getValue() ?? 0, a = a0 + t * 5, r = 46 * (1 - t * 0.85);
            lf.setPosition(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8).setRotation(a);
          }, onComplete: () => lf.destroy() });
        }
        this.tweens.add({ targets: v, angle: 360, scale: 0.15, duration: 210, ease: "Cubic.easeIn" });
      });
      pop(d + 220, 0x58d657);
      return d + 420;
    }
    if (skill === "cosmos") {
      const hole = this.add.image(x, y, "vortex").setDepth(3.5).setTint(0x5a22a8).setScale(0.1).setAlpha(0.95);
      const rim = this.add.image(x, y, "rays").setDepth(3.4).setBlendMode("ADD").setTint(0xb07aff).setScale(0.2);
      this.tweens.add({ targets: hole, scale: 1.25, angle: 400, duration: 420, ease: "Cubic.easeOut" });
      this.tweens.add({ targets: rim, scale: 1.5, angle: -200, duration: 420, ease: "Cubic.easeOut" });
      this.tweens.add({ targets: v, angle: 540, scale: 0, duration: 230, delay: 180, ease: "Cubic.easeIn" });
      pop(430, 0xc79bff);
      this.tweens.add({ targets: [hole, rim], scale: 0, alpha: 0, duration: 240, delay: 460, onComplete: () => { hole.destroy(); rim.destroy(); } });
      return 700;
    }
    if (skill === "king" || skill === "inferno") {
      const gold = skill === "king";
      const glow = this.add.image(x, y, "dot").setDepth(3.5).setBlendMode("ADD").setTint(gold ? 0xffc83a : 0xff6a1a).setScale(1).setAlpha(0);
      this.tweens.add({ targets: glow, alpha: 0.85, scale: 4, duration: 260, yoyo: true, hold: 120, onComplete: () => glow.destroy() });
      const d = k * 110;
      if (gold) {
        for (let j = 0; j < 7; j++) {
          const cn = this.add.image(x + (Math.random() - 0.5) * 50, y - 230 - Math.random() * 60, "coin").setDepth(9).setScale(1.2);
          this.tweens.add({ targets: cn, x: x + (Math.random() - 0.5) * 16, y, angle: 360, duration: 230, delay: 120 + j * 32, ease: "Quad.easeIn",
            onComplete: () => { this.sparks.explode(2, x, y); cn.destroy(); } });
        }
        this.tweens.add({ targets: v, scale: 0.8, duration: 120, delay: 200, yoyo: true, repeat: 1 });
        pop(380, 0xffc83a);
        this.time.delayedCall(380, () => this.coins.explode(8, x, y));
        return 620;
      }
      const ball = this.add.image(x - 60, y - 260, "dot").setDepth(9).setBlendMode("ADD").setTint(0xff7a1a).setScale(2.6);
      this.tweens.add({ targets: ball, x, y, duration: 170, delay: d, ease: "Quad.easeIn", onComplete: () => {
        ball.destroy();
        this.cinders.explode(12, x, y);
      } });
      pop(d + 170, 0xff7a1a);
      return d + 330;
    }
    // any other conversion (Lightning combos): flipped over in place
    this.tweens.add({ targets: v, scaleX: 0, duration: 110, yoyo: true, ease: "Sine.easeIn", onYoyo: swap });
    this.sparks.explode(this.full ? 8 : 3, x, y);
    return 0;
  }

  /** A fruit picture (whole, half, quarter, layer) standing exactly where the fruit stood; `crop` is in fractions of the frame. */
  private part(key: string, i: number, x: number, y: number, crop?: [number, number, number, number]) {
    const has = (k: string) => this.textures.exists(k) || this.textures.exists(`${k}_3d`);
    const [k, s] = this.fruitTex(has(key) ? key : has(`half_l_${i}`) ? `half_l_${i}` : `gem_${i}`);
    const o = this.add.image(x, y, k).setScale(0.92 * FRUIT_K * s).setDepth(3);
    if (crop) o.setCrop(crop[0] * o.width, crop[1] * o.height, crop[2] * o.width, crop[3] * o.height);
    return o;
  }

  /**
   * A loose piece on a short arc: it flies, tumbles, then shrinks and fades. Speeds are px/s; with the usual
   * 300 ms life a piece never travels further than about half a cell, so it does not cover the neighbours.
   */
  private toss(o: Phaser.GameObjects.Image, vx: number, vy: number, rot: number, dur = 300, g = 620) {
    const x0 = o.x, y0 = o.y, a0 = o.angle, sx = o.scaleX, sy = o.scaleY;
    const life = dur * (this.full ? 1 : 0.7);
    this.tweens.addCounter({ from: 0, to: 1, duration: life, onUpdate: (tw) => {
      if (!o.active) return;
      const t = tw.getValue() ?? 0, s = (t * dur) / 1000;
      const k = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
      o.setPosition(x0 + vx * s, y0 + vy * s + 0.5 * g * s * s);
      o.setAngle(a0 + rot * t);
      o.setScale(sx * (0.2 + 0.8 * k), sy * (0.2 + 0.8 * k));
      o.setAlpha(Math.min(1, k * 1.6));
    }, onComplete: () => o.destroy() });
  }

  /** A soft cloud of juice that swells and thins out. */
  private puff(x: number, y: number, color: number, size = 1) {
    for (let k = 0; k < (this.full ? 3 : 1); k++) {
      const c = this.add.image(x + (Math.random() - 0.5) * 22, y + (Math.random() - 0.5) * 16, "dot").setDepth(2.8).setTint(color).setAlpha(0.55).setScale(1.4 * size);
      this.tweens.add({ targets: c, scale: (3.2 + Math.random()) * size, alpha: 0, y: c.y - 10, duration: 300 + k * 40, ease: "Quad.easeOut", onComplete: () => c.destroy() });
    }
  }

  /** The stain a fruit leaves on its tile: it spreads, then dries up before the move is over. */
  private stain(i: number, x: number, y: number, size = 1) {
    if (!this.full) return;
    const sp = this.add.image(x, y, `splat_${Math.floor(Math.random() * 3)}`).setDepth(1).setTint(STAIN[i]);
    sp.setRotation(Math.random() * Math.PI * 2).setScale(0.3).setAlpha(0);
    this.tweens.add({ targets: sp, scale: (0.6 + Math.random() * 0.12) * size, alpha: 0.6, duration: 120, ease: "Back.easeOut" });
    this.tweens.add({ targets: sp, alpha: 0, duration: 420, delay: 520, onComplete: () => sp.destroy() });
  }

  /**
   * Every fruit dies its own way (designed with GPT, 2026-12-14): a short wind-up, then
   *  apple: squashes, cracks with a white snap into four crisp pieces, the leaf flutters down, seeds fly;
   *  pineapple: hops, the crown pops off like a cork and the body slides apart into three golden rings and cubes;
   *  banana: the bunch whips back and its pieces fly up in a fan, creamy crumbs and a yellow mist;
   *  watermelon: swells to 115 % and bursts: rind wedges, a big red splash and a rain of seeds;
   *  plum: is squeezed soft, the skin snaps open, the stone shoots up out of a violet cloud.
   * The blow shapes it: a Knife parts it up and down, a Dagger left and right, a Bomb throws scorched pieces
   * away from the blast, ice makes frosted shards. Pieces stay within about half a cell of their own tile.
   */
  private breakFruit(i: number, x: number, y: number, delay: number, blow: "match" | "h" | "v" | "bomb" | "ice",
    crowd: number, away?: { x: number; y: number }, cut: "v" | "h" | "x" = "x") {
    const big = crowd > 14;
    const ant = !this.full || big ? 0 : [60, 70, 60, 80, 50][i] ?? 60;
    const o = this.ghost(i, x, y).setVisible(false);
    this.time.delayedCall(delay, () => {
      o.setVisible(true);
      const s = o.scale;
      if (ant) {
        if (blow === "h" || blow === "v") {
          // the blade is coming: the fruit flattens along its path
          this.tweens.add({ targets: o, scaleX: s * (blow === "h" ? 1.16 : 0.88), scaleY: s * (blow === "h" ? 0.88 : 1.16), duration: ant, ease: "Quad.easeOut" });
        } else if (blow === "bomb" && away) {
          const d = Math.hypot(x - away.x, y - away.y) || 1;
          this.tweens.add({ targets: o, x: x + ((x - away.x) / d) * 7, y: y + ((y - away.y) / d) * 7, scale: s * 0.9, duration: ant, ease: "Quad.easeOut" });
        } else if (i === 0) this.tweens.add({ targets: o, scaleX: s * 1.14, scaleY: s * 0.86, angle: -8, duration: ant, ease: "Quad.easeOut" });
        else if (i === 1) this.tweens.add({ targets: o, y: y - 8, angle: 7, scaleY: s * 1.06, duration: ant, ease: "Quad.easeOut" });
        else if (i === 2) this.tweens.add({ targets: o, angle: -16, scaleX: s * 0.94, duration: ant, ease: "Back.easeOut" });
        else if (i === 3) {
          this.tweens.add({ targets: o, scale: s * 1.15, duration: ant, ease: "Quad.easeIn" });
          o.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
          this.time.delayedCall(ant * 0.4, () => o.active && o.clearTint().setTintMode(Phaser.TintModes.MULTIPLY));
        } else this.tweens.add({ targets: o, scaleX: s * 1.2, scaleY: s * 0.8, duration: ant, ease: "Quad.easeOut" });
      }
      this.time.delayedCall(ant, () => {
        o.destroy();
        this.shatter(i, x, y, blow, crowd, away, cut);
      });
    });
  }

  private shatter(i: number, x: number, y: number, blow: "match" | "h" | "v" | "bomb" | "ice", crowd: number,
    away?: { x: number; y: number }, cut: "v" | "h" | "x" = "x") {
    const k = crowd > 14 ? 0.35 : crowd > 7 ? 0.65 : 1;
    const n = (m: number) => Math.max(1, Math.round(m * k * (this.full ? 1 : 0.35)));
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const sgn = () => (Math.random() < 0.5 ? -1 : 1);
    // where the blow pushes the pieces
    let bx = 0, by = 0, power = 1;
    if (blow === "bomb" && away) {
      const d = Math.hypot(x - away.x, y - away.y) || 1;
      bx = ((x - away.x) / d) * 110;
      by = ((y - away.y) / d) * 110;
      power = 1.25;
    }
    const tint = blow === "bomb" ? 0xd9a184 : blow === "ice" ? 0xbfeaff : 0xffffff;
    const fly = (o: Phaser.GameObjects.Image, vx: number, vy: number, rot: number, dur = 300, g = 620) => {
      if (tint !== 0xffffff) o.setTint(tint);
      this.toss(o, vx * power + bx, vy * power + by, rot, dur, g);
    };
    const quarters = (speed: number, up: number, spin: number) =>
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([dx, dy], q) =>
        fly(this.part(`q${q}_${i}`, i, x, y), dx * rnd(speed * 0.7, speed), dy * rnd(speed * 0.5, speed * 0.8) - up, dx * rnd(spin * 0.4, spin)));
    // the snap of the cut: a short white streak across the fruit
    if (this.full && blow !== "bomb") {
      const ang = blow === "h" || cut === "h" ? rnd(-0.15, 0.15) : blow === "v" || cut === "v" ? Math.PI / 2 + rnd(-0.15, 0.15) : rnd(-0.9, 0.9);
      const st = this.add.image(x, y, "streak").setDepth(6).setBlendMode("ADD").setRotation(ang);
      st.setDisplaySize(CELL * 0.95, 13);
      this.tweens.add({ targets: st, alpha: 0, scaleY: st.scaleY * 0.2, duration: 150, onComplete: () => st.destroy() });
    }
    const simple = !this.full || crowd > 14;
    if (blow === "h" || blow === "v" || simple) {
      // a clean cut: the two halves part away from the blade and tumble
      if (blow === "v" || (simple && blow !== "h" && cut === "v")) {
        fly(this.part(`half_l_${i}`, i, x, y), -rnd(120, 165), -rnd(30, 70), -rnd(40, 90));
        fly(this.part(`half_r_${i}`, i, x, y), rnd(120, 165), -rnd(30, 70), rnd(40, 90));
      } else {
        const side = sgn();
        fly(this.part(`half_t_${i}`, i, x, y), side * rnd(20, 50), -rnd(170, 210), side * rnd(40, 100), 300, 900);
        fly(this.part(`half_b_${i}`, i, x, y), -side * rnd(10, 30), rnd(40, 70), -side * rnd(15, 40), 260, 500);
      }
    } else if (i === 0) {
      quarters(150, 50, 120);
    } else if (i === 1) {
      // three rings of the body slide apart like a cut stack
      const bands: [number, number][] = [[0.28, 0.24], [0.52, 0.2], [0.72, 0.28]];
      bands.forEach(([top, h], b) => {
        const dir = b % 2 ? 1 : -1;
        fly(this.part(`body_${i}`, i, x, y, [0, top, 1, h]), dir * rnd(110, 160), (b - 1) * 50 - 30, dir * rnd(10, 28), 300, 520);
      });
    } else if (i === 2) {
      // the bunch flies apart upwards, like an opened fan
      [-150, -112, -68, -30].forEach((deg, q) => {
        const a = (deg * Math.PI) / 180, sp = rnd(170, 215);
        fly(this.part(`q${q}_${i}`, i, x, y), Math.cos(a) * sp, Math.sin(a) * sp, (q < 2 ? -1 : 1) * rnd(90, 160), 320, 900);
      });
    } else if (i === 3) {
      quarters(185, 20, 150);
    } else {
      // the skin snaps open like two shells
      [`half_l_${i}`, `half_r_${i}`].forEach((key, h) => {
        const dir = h ? 1 : -1;
        const o = this.part(key, i, x, y);
        if (tint !== 0xffffff) o.setTint(tint);
        this.tweens.add({ targets: o, x: x + dir * 15, angle: dir * 32, duration: 90, ease: "Back.easeOut",
          onComplete: () => this.toss(o, dir * 60 + bx, -40 + by, dir * 50, 240, 900) });
      });
    }
    // what makes each fruit its own
    if (blow !== "ice") {
      this.juiceSplash(i, x, y, k * (i === 3 ? 1.4 : 1));
      this.stain(i, x, y, i === 3 ? 1.25 : 1);
    }
    this.bits[i]?.explode(n(i === 3 ? 7 : 4), x, y);
    if (SEEDS[i] >= 0) {
      this.seeds.setParticleTint(SEEDS[i]);
      this.seeds.explode(n(i === 3 ? 9 : 3), x, y);
    }
    if (simple) return;
    if (i === 0 || i === 4) {
      // the leaf lets go and flutters down
      const lf = this.part(`leaf_${i}`, i, x, y);
      const side = sgn();
      this.tweens.add({ targets: lf, x: x + side * 20, duration: 140, yoyo: true, repeat: 1, ease: "Sine.easeInOut" });
      this.tweens.add({ targets: lf, angle: side * 50, duration: 140, yoyo: true, repeat: 1, ease: "Sine.easeInOut" });
      this.tweens.add({ targets: lf, y: y + 30, alpha: 0, duration: 430, ease: "Quad.easeIn", onComplete: () => lf.destroy() });
    }
    if (i === 1) {
      // the crown pops off like a cork
      this.toss(this.part(`leaf_${i}`, i, x, y), rnd(-40, 40), -300, sgn() * rnd(160, 300), 380, 1500);
      this.chunks.setParticleTint(0xffc83a);
      this.chunks.explode(n(6), x, y);
      this.shards[1]?.explode(n(8), x, y);
      const pop = this.add.image(x, y, "ring").setDepth(7).setTint(JUICE[1]).setScale(0.1).setBlendMode("ADD");
      this.tweens.add({ targets: pop, scale: 0.55, alpha: { from: 0.9, to: 0 }, duration: 260, ease: "Quad.easeOut", onComplete: () => pop.destroy() });
    }
    if (i === 2) {
      this.chunks.setParticleTint(0xfff3c4);
      this.chunks.explode(n(6), x, y);
      this.mist.explode(n(12), x, y - 6);
    }
    if (i === 3) {
      this.shards[3]?.explode(n(10), x, y);
      this.puff(x, y, STAIN[3], 0.9);
      if (crowd <= 5) this.cameras.main.shake(70, 0.0022);
    }
    if (i === 4) {
      this.puff(x, y, 0xa24dff, 1);
      if (crowd <= 8 || Math.random() < 0.4) {
        const pit = this.add.image(x, y, "pit").setDepth(8).setRotation(Math.random() * 6);
        this.toss(pit, sgn() * rnd(40, 90) + bx * 0.4, -330, sgn() * 540, 460, 1500);
      }
    }
    if (blow === "bomb") {
      // soot and sparks of the blast
      this.ash.explode(n(4), x, y);
      this.sparks.setParticleTint(0xffc46b);
      this.sparks.explode(n(5), x, y);
      this.sparks.setParticleTint(0xffffff);
    }
  }

  /** A stand-in for a dying fruit: the same art, free from the board's bookkeeping. */
  private ghost(i: number, x: number, y: number) {
    const [k, s] = this.fruitTex(`gem_${i}`);
    return this.add.image(x, y, k).setScale(0.92 * FRUIT_K * s).setDepth(3);
  }

  /** A jagged bolt of lightning between two points: a wide coloured glow under a thin white core. */
  private bolt(from: { x: number; y: number }, to: { x: number; y: number }, color: number, life = 260) {
    const g = this.add.graphics().setDepth(9).setBlendMode("ADD");
    const n = 6;
    const pts = Array.from({ length: n - 1 }, (_, k) => {
      const t = (k + 1) / n;
      return [from.x + (to.x - from.x) * t + (Math.random() - 0.5) * 34, from.y + (to.y - from.y) * t + (Math.random() - 0.5) * 34];
    });
    for (const [w, col, a] of [[11, color, 0.45], [3, 0xffffff, 1]] as const) {
      g.lineStyle(w, col, a).beginPath().moveTo(from.x, from.y);
      pts.forEach(([px, py]) => g.lineTo(px, py));
      g.lineTo(to.x, to.y).strokePath();
    }
    this.tweens.add({ targets: g, alpha: 0, duration: life, onComplete: () => g.destroy() });
  }

  /** Lightning: a bolt strikes, the fruit trembles and flickers white, then falls apart into glowing motes of its own colour. */
  private zapFruit(i: number, x: number, y: number, delay: number, from: { x: number; y: number }) {
    const o = this.ghost(i, x, y).setVisible(false);
    this.time.delayedCall(delay, () => {
      o.setVisible(true);
      const col = JUICE[i] ?? 0xfff27a;
      this.bolt(from, { x, y }, col);
      const shake = this.full ? 130 : 40;
      this.tweens.addCounter({ from: 0, to: 1, duration: shake, onUpdate: (tw) => {
        if (!o.active) return;
        const t = tw.getValue() ?? 0;
        o.setPosition(x + (Math.random() - 0.5) * 7, y + (Math.random() - 0.5) * 5);
        o.setTint(0xffffff).setTintMode(Math.floor(t * 6) % 2 ? Phaser.TintModes.FILL : Phaser.TintModes.MULTIPLY);
      }, onComplete: () => {
        // it glows from within, swells and is gone; motes of its colour drift outwards
        o.setPosition(x, y).clearTint().setTintMode(Phaser.TintModes.MULTIPLY).setBlendMode("ADD");
        this.tweens.add({ targets: o, scale: o.scale * 1.5, alpha: 0, duration: 200, ease: "Quad.easeOut", onComplete: () => o.destroy() });
        const core = this.add.image(x, y, "dot").setDepth(4).setBlendMode("ADD").setTint(0xfff6c0).setScale(1.2);
        this.tweens.add({ targets: core, scale: 3.2, alpha: 0, duration: 240, ease: "Quad.easeOut", onComplete: () => core.destroy() });
        if (this.full) {
          const a0 = Math.random() * 6.28;
          for (let k = 0; k < 6; k++) {
            const a = a0 + (k / 6) * Math.PI * 2, d = 34 + Math.random() * 14;
            const m = this.add.image(x, y, "flare").setDepth(8).setBlendMode("ADD").setTint(col).setScale(1.3);
            this.tweens.add({ targets: m, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, scale: 0.2, alpha: 0, angle: 180, duration: 330, ease: "Quad.easeOut", onComplete: () => m.destroy() });
          }
        }
        this.sparks.setParticleTint(col);
        this.sparks.explode(this.full ? 14 : 5, x, y);
        this.sparks.setParticleTint(0xffffff);
      } });
    });
  }

  /** Fire: the fruit chars and trembles, then crumbles into rising cinders and falling ash. */
  private burnFruit(i: number, x: number, y: number, delay: number) {
    const o = this.ghost(i, x, y).setVisible(false);
    this.time.delayedCall(delay, () => {
      o.setVisible(true).setTint(0xffa060);
      const glow = this.add.image(x, y, "dot").setDepth(2.5).setBlendMode("ADD").setTint(0xff6a1a).setScale(2.6).setAlpha(0.8);
      this.tweens.addCounter({ from: 0, to: 1, duration: 240, onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        o.setTint(Phaser.Display.Color.GetColor(255 - 200 * t, 160 - 125 * t, 96 - 70 * t));
        o.x = x + (Math.random() - 0.5) * 4 * t;
      }, onComplete: () => {
        this.cinders.explode(this.full ? 16 : 6, x, y);
        this.ash.explode(this.full ? 7 : 3, x, y + 8);
        this.tweens.add({ targets: o, scaleY: 0, y: y + 30, alpha: 0, duration: 260, ease: "Quad.easeIn", onComplete: () => o.destroy() });
        this.tweens.add({ targets: glow, alpha: 0, scale: 3.4, duration: 320, onComplete: () => glow.destroy() });
      } });
    });
  }

  /** Ice: a blue chill runs over the fruit, it stiffens under a crust of frost, cracks, and breaks into frosted pieces and ice cubes. */
  private freezeFruit(i: number, x: number, y: number, delay: number, crowd = 1) {
    const o = this.ghost(i, x, y).setVisible(false);
    this.time.delayedCall(delay, () => {
      o.setVisible(true);
      const frost = this.add.image(x, y, "cube").setDepth(3.5).setScale(CELL / 22).setAlpha(0).setBlendMode("ADD");
      this.tweens.add({ targets: frost, alpha: 0.6, duration: 150 });
      this.tweens.addCounter({ from: 0, to: 1, duration: 150, onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        if (o.active) o.setTint(Phaser.Display.Color.GetColor(255 - 96 * t, 255 - 25 * t, 255));
      } });
      this.tweens.add({ targets: o, scale: o.scale * 1.06, duration: 150, yoyo: true });
      // the crack: two white lines snap across the frozen fruit just before it breaks
      this.time.delayedCall(210, () => {
        for (const a of [0.6, -0.9]) {
          const st = this.add.image(x, y, "streak").setDepth(6).setBlendMode("ADD").setRotation(a + Math.random() * 0.3);
          st.setDisplaySize(CELL * 0.8, 9);
          this.tweens.add({ targets: st, alpha: 0, duration: 160, onComplete: () => st.destroy() });
        }
      });
      this.time.delayedCall(260, () => {
        o.destroy();
        frost.destroy();
        this.shatter(i, x, y, "ice", crowd);
        this.ice.explode(this.full ? (crowd > 8 ? 6 : 10) : 4, x, y);
        this.sparks.setParticleTint(0xcff4ff);
        this.sparks.explode(this.full ? 6 : 2, x, y);
        this.sparks.setParticleTint(0xffffff);
      });
    });
  }

  /** A burst of juice: a crown of stretched drops, a wet flash, and a stain that runs down the tile. */
  private juiceSplash(i: number, x: number, y: number, k = 1) {
    const col = STAIN[i] ?? 0xffffff;
    const n = this.full ? Math.max(3, Math.round(7 * k)) : 2;
    const a0 = Math.random() * Math.PI * 2;
    for (let j = 0; j < n; j++) {
      const a = a0 + (j / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.5, d = 20 + Math.random() * 16;
      const dr = this.add.image(x, y, "drop").setDepth(2.6).setTint(col).setRotation(a + Math.PI / 2).setScale(0.5, 0.9);
      this.tweens.add({ targets: dr, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, scaleX: 0.9, scaleY: 2.2, duration: 150, ease: "Quad.easeOut",
        onComplete: () => this.tweens.add({ targets: dr, scaleX: 0.3, scaleY: 0.3, alpha: 0, y: dr.y + 10, duration: 220, ease: "Quad.easeIn", onComplete: () => dr.destroy() }) });
    }
    if (!this.full) return;
    const shine = this.add.image(x, y, "dot").setDepth(2.6).setBlendMode("ADD").setTint(col).setScale(1.2).setAlpha(0.9);
    this.tweens.add({ targets: shine, scale: 2.6, alpha: 0, duration: 240, ease: "Quad.easeOut", onComplete: () => shine.destroy() });
    // the stain trickles: two thin runs of juice slide down from the splat and dry up
    for (let j = 0; j < 2; j++) {
      const rx = x + (Math.random() - 0.5) * 34, ry = y + 6 + Math.random() * 10;
      const run = this.add.image(rx, ry, "drop").setDepth(1).setTint(col).setScale(0.55, 0.7).setAlpha(0.75).setOrigin(0.5, 0);
      this.tweens.add({ targets: run, scaleY: 2.4 + Math.random(), duration: 500, delay: 120, ease: "Sine.easeOut" });
      this.tweens.add({ targets: run, alpha: 0, duration: 500, delay: 900, onComplete: () => run.destroy() });
    }
  }

  /** A quick blade streak across the matched fruit. */
  private slash(pts: { x: number; y: number }[]) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    const w = x1 - x0, h = y1 - y0;
    const ang = w >= h ? (Math.random() - 0.5) * 0.25 : Math.PI / 2 + (Math.random() - 0.5) * 0.25;
    const len = Math.max(w, h) + CELL * 1.4;
    const st = this.add.image((x0 + x1) / 2, (y0 + y1) / 2, "streak").setDepth(9).setBlendMode("ADD").setRotation(ang);
    st.setDisplaySize(len, 26);
    const sx = st.scaleX;
    st.scaleX = sx * 0.2;
    this.tweens.add({ targets: st, scaleX: sx, duration: 90, ease: "Quad.easeOut" });
    this.tweens.add({ targets: st, alpha: 0, scaleY: 0.2 * st.scaleY, duration: 200, delay: 90, onComplete: () => st.destroy() });
    sfx.swish();
  }

  private ringBurst(x: number, y: number, color: number, size: number) {
    const ring = this.add.image(x, y, "ring").setDepth(7).setTint(color).setScale(0.15).setBlendMode("ADD");
    this.tweens.add({
      targets: ring, scale: size, alpha: { from: 0.9, to: 0 }, duration: 420, ease: "Cubic.easeOut",
      onComplete: () => ring.destroy(),
    });
  }

  private beam(x: number, y: number, vertical: boolean, color: number, fi = -1) {
    const len = CELL * this.n;
    const b = this.add.image(vertical ? x : len / 2, vertical ? len / 2 : y, "beam").setDepth(7).setBlendMode("ADD").setTint(color);
    b.setDisplaySize(len, 34);
    if (vertical) b.setAngle(90);
    const sy = b.scaleY;
    this.tweens.add({ targets: b, scaleY: { from: sy * 1.8, to: 0 }, alpha: { from: 1, to: 0.2 }, duration: 380, ease: "Quad.easeOut", onComplete: () => b.destroy() });
    // the lance tips fly to the edges
    if (this.full) {
      for (const d of [-1, 1]) {
        const bk = vertical ? `dagger_${fi}_3d` : `knife_${fi}_3d`;
        const rk = fi >= 0 && this.textures.exists(bk) ? bk : null;
        // a blade flies to each edge, leaving glints behind it
        const tip = rk
          ? this.add.image(x, y, rk).setDepth(8).setScale((TEX * 1.0) / this.textures.get(rk).getSourceImage().width)
              .setAngle(vertical ? (d > 0 ? 0 : 180) : d > 0 ? 45 : 225) // the knife art points up-right
          : this.add.image(x, y, "lance").setDepth(8).setScale(0.6).setBlendMode("ADD").setAngle(vertical ? 90 : 0);
        const tx = vertical ? x : d > 0 ? len + 60 : -60, ty = vertical ? (d > 0 ? len + 60 : -60) : y;
        this.tweens.add({ targets: tip, x: tx, y: ty, duration: rk ? 380 : 260, ease: "Quad.easeIn", onComplete: () => tip.destroy() });
        if (rk) {
          for (let k = 1; k <= 6; k++) {
            this.time.delayedCall(k * 45, () => {
              if (!tip.active) return;
              const puff = this.add.image(tip.x, tip.y, "flare").setDepth(7).setBlendMode("ADD").setTint(k % 2 ? color : 0xffffff).setScale(1.4);
              this.tweens.add({ targets: puff, scale: 0.2, alpha: 0, duration: 380, onComplete: () => puff.destroy() });
              this.sparks.explode(2, tip.x, tip.y);
            });
          }
        }
      }
    }
  }

  private specialFx(r: number, c: number, kind: string, step: Step) {
    const { x, y } = this.pos(r, c);
    const src = this.board[r]?.[c];
    const color = src ? COLORS[src[0]] : 0xffffff;
    const combo = kind.includes("+");
    const juice = src && src[0] >= 0 ? JUICE[src[0]] : color;
    const fi = src && src[0] >= 0 ? src[0] : -1;
    if (kind.includes("rh") || combo) this.beam(x, y, false, juice, fi);
    if (kind.includes("rv") || combo) this.beam(x, y, true, juice, fi);
    if (this.full && (kind.includes("rh") || kind.includes("rv")) && src && src[0] >= 0) {
      // the lance leaves a trail of juice drops along its line
      for (let k = 0; k < this.n; k++) {
        const [px, py] = kind.includes("rv") && !combo ? [x, (k + 0.5) * CELL] : [(k + 0.5) * CELL, y];
        this.time.delayedCall(Math.abs(kind.includes("rv") ? py - y : px - x) * 0.35, () => this.shards[src[0]]?.explode(2, px, py));
      }
    }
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

  private cascadeLabel: Phaser.GameObjects.Container | null = null;

  /** "Каскад ×2"-style callout: a sunburst, a big outlined word with a juicy gradient and a ×N badge. */
  private cascadeText(combo: number) {
    if (this.cascadeLabel?.active) {
      this.tweens.killTweensOf(this.cascadeLabel);
      this.cascadeLabel.destroy();
    }
    const words = ["", "", "Каскад", "Ланцюг", "Буря", "Нестримно"];
    const palette = [
      ["#fff7b0", "#ffc21a", "#ff8a00"], // gold
      ["#fff7b0", "#ffc21a", "#ff8a00"],
      ["#fff7b0", "#ffc21a", "#ff8a00"],
      ["#e6fbff", "#6fe0ff", "#2f8bff"], // ice blue
      ["#ffe0f4", "#ff7ad0", "#c23cff"], // pink-violet
      ["#fff0d0", "#ff9a3a", "#ff2a4a"], // fire
    ][Math.min(combo, 5)];
    const mid = (CELL * this.n) / 2;
    const box = this.add.container(mid, mid - 30).setDepth(12);
    const burst = this.add.image(0, 0, "rays").setScale(3.2).setTint(Phaser.Display.Color.HexStringToColor(palette[1]).color).setAlpha(0.32).setBlendMode("ADD");
    burst.setData("spin", 1.2);
    this.spinners.add(burst);
    const size = 50 + Math.min(combo, 6) * 4;
    const font = "Nunito, Rubik, system-ui, sans-serif";
    const word = this.add.text(0, -4, words[Math.min(combo, 5)], {
      fontFamily: font, fontSize: `${size}px`, fontStyle: "900",
      color: "#ffffff", stroke: "#4a1470", strokeThickness: 12,
      shadow: { offsetX: 0, offsetY: 6, color: "#4a1470", blur: 0, fill: true, stroke: true },
    }).setOrigin(0.5);
    // the painted burst (GPT) carries the word; the colour of the rays behind it still tells how long the chain is
    const plate = this.textures.exists("bn_burst") ? this.add.image(0, 0, "bn_burst") : null;
    if (plate) plate.setDisplaySize(Math.max(300, word.width + 130), Math.max(300, word.width + 130) * 0.62);
    else {
      const gr = word.context.createLinearGradient(0, 0, 0, word.height);
      gr.addColorStop(0.15, palette[0]);
      gr.addColorStop(0.55, palette[1]);
      gr.addColorStop(0.9, palette[2]);
      word.setFill(gr);
    }
    const badge = this.add.text((plate ? plate.displayWidth * 0.36 : word.width / 2 + 6), -size * 0.95, `×${combo}`, {
      fontFamily: font, fontSize: `${Math.round(size * 0.8)}px`, fontStyle: "900",
      color: "#ffffff", stroke: "#4a1470", strokeThickness: 11,
      shadow: { offsetX: 0, offsetY: 5, color: "#4a1470", blur: 0, fill: true, stroke: true },
    }).setOrigin(0.5).setAngle(12);
    const bg = badge.context.createLinearGradient(0, 0, 0, badge.height);
    bg.addColorStop(0.2, "#ffffff");
    bg.addColorStop(0.9, palette[1]);
    badge.setFill(bg);
    if (plate) box.add(plate);
    box.addAt(burst, 0);
    box.add([word, badge]);
    box.setScale(0.2).setAngle(-8);
    this.cascadeLabel = box;
    this.tweens.add({ targets: box, scale: 1, angle: -3, duration: 300, ease: "Back.easeOut", easeParams: [2.2] });
    this.tweens.add({ targets: badge, scale: { from: 1.6, to: 1 }, duration: 260, delay: 140, ease: "Back.easeOut" });
    if (this.full)
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const sp = this.add.image(mid, mid - 30, "flare").setDepth(12).setBlendMode("ADD").setScale(2.2);
        this.tweens.add({ targets: sp, x: mid + Math.cos(a) * 230, y: mid - 30 + Math.sin(a) * 120, scale: 0.4, alpha: 0, duration: 650, ease: "Quad.easeOut", onComplete: () => sp.destroy() });
      }
    this.tweens.add({ targets: box, y: mid - 130, alpha: 0, scale: 1.12, duration: 380, delay: 760, ease: "Quad.easeIn", onComplete: () => box.destroy() });
  }

  banner(text: string, color = COPPER) {
    const mid = (CELL * this.n) / 2;
    const band = this.add.image(mid, mid, "beam").setDepth(11).setTint(color).setAlpha(0.85);
    band.setDisplaySize(CELL * this.n, 120);
    const t = this.add
      .text(mid, mid, text, {
        fontFamily: "Rubik, system-ui, sans-serif",
        fontSize: "58px", fontStyle: "900", color: "#ffffff", stroke: "#2b0f45", strokeThickness: 12,
        shadow: { offsetX: 0, offsetY: 6, color: "#2b0f45", blur: 0, fill: true, stroke: true },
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
    if (v.kind !== "fruit") return;
    const st = this.add.image(v.x - 16 + Math.random() * 8, v.y - 18 + Math.random() * 8, "flare").setDepth(7).setBlendMode("ADD").setScale(0).setAngle(Math.random() * 40);
    this.tweens.add({ targets: st, scale: 1.25, angle: st.angle + 90, duration: 260, yoyo: true, ease: "Sine.easeInOut", onComplete: () => st.destroy() });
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

  /** A skill fires: remember it (its blow destroys fruit its own way) and play its own opening. */
  skillBlow(skill: string, color: number) {
    this.skillNow = skill;
    this.abilitySurge(color);
    if (!this.full) return;
    const W = CELL * this.n, mid = W / 2;
    const cam = this.cameras.main;
    if (skill === "frost") {
      // a cold snap: the board flashes icy and frost crystals fall from the top
      cam.flash(140, 120, 190, 255);
      for (let k = 0; k < 14; k++) this.time.delayedCall(k * 25, () => this.ice.explode(2, Math.random() * W, -10));
    } else if (skill === "inferno") {
      cam.flash(140, 200, 90, 30);
      for (let k = 0; k < 16; k++) this.time.delayedCall(k * 20, () => this.cinders.explode(4, Math.random() * W, W - Math.random() * 40));
    } else if (skill === "cosmos") {
      // a black hole opens in the middle: every fruit leans towards it, then springs back
      const hole = this.add.image(mid, mid, "vortex").setDepth(9).setTint(0x3a1466).setScale(0.2);
      const rim = this.add.image(mid, mid, "rays").setDepth(9).setBlendMode("ADD").setTint(0xb07aff).setScale(0.3);
      this.tweens.add({ targets: [hole, rim], scale: 2.2, angle: 360, duration: 520, ease: "Cubic.easeOut", yoyo: true, hold: 120,
        onComplete: () => { hole.destroy(); rim.destroy(); } });
      (this.views.flat().filter(Boolean) as PieceView[]).forEach((v) => {
        const dx = mid - v.x, dy = mid - v.y;
        this.tweens.add({ targets: v, x: v.x + dx * 0.12, y: v.y + dy * 0.12, angle: 25, duration: 420, yoyo: true, ease: "Sine.easeInOut" });
      });
    } else if (skill === "forest") {
      // leaves and petals swirl over the board
      for (let k = 0; k < 12; k++) this.time.delayedCall(k * 30, () => {
        this.chunks.setParticleTint(k % 3 ? 0x3fbf3f : 0xff8fc8);
        this.chunks.explode(3, Math.random() * W, Math.random() * W);
      });
    } else if (skill === "king") {
      // the royal decree: a shower of gold coins from the top
      for (let k = 0; k < 10; k++) this.time.delayedCall(k * 35, () => this.coins.explode(3, Math.random() * W, 20));
      cam.flash(120, 200, 160, 60);
    } else if (skill === "volt") {
      // crackling: sparks run across the board before the blades fly
      for (let k = 0; k < 10; k++) this.time.delayedCall(k * 30, () => {
        this.sparks.setParticleTint(0xfff27a);
        this.sparks.explode(6, Math.random() * W, Math.random() * W);
        this.sparks.setParticleTint(0xffffff);
      });
    }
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
  parent.classList.add("board-loading"); // a spinner until the art is in (removed in create)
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
