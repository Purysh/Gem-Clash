// Procedural 3D-look fruit art for GEM CLASH (original, drawn with Canvas 2D).
// Apple, blueberry, banana, kiwi, grapes (fallback shapes) + cut halves, juice drops, splats, blade streak.

type Fruit = { skin: [string, string, string]; flesh: [string, string]; juice: string; shape: string };

export const FRUITS: Fruit[] = [
  { skin: ["#ff9a8a", "#e8262b", "#6e0710"], flesh: ["#fff6d8", "#f3df9e"], juice: "#ffe9a8", shape: "apple" },
  { skin: ["#9fc4ff", "#2f5fd8", "#0c1a5c"], flesh: ["#d8f0c8", "#8d6fc4"], juice: "#6a4bd1", shape: "berry" },
  // slots 2-4 are banana, kiwi and grapes on the board (sprites); the Canvas fallback keeps simple round shapes
  { skin: ["#fff7a0", "#ffd21a", "#a86d00"], flesh: ["#fff5c8", "#ffe9a0"], juice: "#ffe24a", shape: "lemon" },
  { skin: ["#c9ff6e", "#62d02a", "#2a8a16"], flesh: ["#d8ff9a", "#a8e05a"], juice: "#8ee03a", shape: "melon" },
  { skin: ["#f0b8ff", "#a63ae8", "#4c0f86"], flesh: ["#e4f7c4", "#c9ec9a"], juice: "#b04dff", shape: "plum" },
];
export const FRUIT_NAMES = ["яблука", "чорниці", "банани", "ківі", "виноград"];
/** Juice colour per fruit as 0xRRGGBB (used to tint drops and splats). */
export const JUICE = FRUITS.map((f) => parseInt(f.juice.slice(1), 16));

function prng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function outline(f: Fruit, x: number, y: number, r: number): Path2D {
  const p = new Path2D();
  if (f.shape === "lemon") {
    p.ellipse(x, y, r * 1.08, r * 0.82, -0.3, 0, Math.PI * 2);
    return p;
  }
  if (f.shape === "plum") {
    p.ellipse(x, y, r * 0.86, r, 0.15, 0, Math.PI * 2);
    return p;
  }
  if (f.shape === "apple") {
    for (let i = 0; i <= 80; i++) {
      const t = (i / 80) * Math.PI * 2;
      const rr = r * (1 - 0.12 * Math.max(0, -Math.sin(t)) ** 6);
      const px = Math.cos(t) * rr * 1.04;
      let py = Math.sin(t) * rr * 0.96;
      if (py < -r * 0.7 && Math.abs(px) < r * 0.3) py += r * 0.16 * (1 - Math.abs(px) / (r * 0.3));
      if (i) p.lineTo(x + px, y + py + r * 0.04);
      else p.moveTo(x + px, y + py + r * 0.04);
    }
    p.closePath();
    return p;
  }
  p.arc(x, y, r, 0, Math.PI * 2);
  return p;
}

export function drawFruit(ctx: CanvasRenderingContext2D, i: number, x: number, y: number, r: number, shadow = true) {
  const f = FRUITS[i];
  const p = outline(f, x, y, r);
  if (shadow) {
    ctx.save();
    const sh = ctx.createRadialGradient(x + r * 0.1, y + r * 0.9, 1, x + r * 0.1, y + r * 0.9, r * 0.85);
    sh.addColorStop(0, "rgba(0,0,0,.45)");
    sh.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.ellipse(x + r * 0.1, y + r * 0.9, r * 0.85, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x + r * 0.1, y + r * 0.1, r * 1.15);
  g.addColorStop(0, f.skin[0]);
  g.addColorStop(0.45, f.skin[1]);
  g.addColorStop(1, f.skin[2]);
  ctx.fillStyle = g;
  ctx.fill(p);
  ctx.save();
  ctx.clip(p);
  if (f.shape === "melon") {
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = "#0b4214";
    ctx.lineWidth = r * 0.16;
    for (let k = -3; k <= 3; k++) {
      ctx.beginPath();
      for (let j = 0; j <= 20; j++) {
        const yy = y - r + (j * r) / 10;
        const xx = x + k * r * 0.33 * Math.cos(((yy - y) / r) * 1.2) + Math.sin(j * 1.3 + k) * r * 0.04;
        if (j) ctx.lineTo(xx, yy);
        else ctx.moveTo(xx, yy);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  if (f.shape === "lemon") {
    const rnd = prng(9);
    ctx.fillStyle = "rgba(150,90,0,.18)";
    for (let k = 0; k < 60; k++) {
      const a = rnd() * 7, d = rnd() * r;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.03, 0, 7);
      ctx.fill();
    }
  }
  if (f.shape === "plum" || f.shape === "berry") {
    const b = ctx.createLinearGradient(x, y - r, x, y + r);
    b.addColorStop(0, "rgba(255,255,255,0)");
    b.addColorStop(1, "rgba(220,230,255,.22)");
    ctx.fillStyle = b;
    ctx.fill(p);
  }
  const rim = ctx.createRadialGradient(x - r * 0.2, y - r * 0.2, r * 0.7, x, y, r * 1.08);
  rim.addColorStop(0, "rgba(255,255,255,0)");
  rim.addColorStop(1, "rgba(255,255,255,.22)");
  ctx.fillStyle = rim;
  ctx.fill(p);
  const oc = ctx.createLinearGradient(x, y, x, y + r);
  oc.addColorStop(0, "rgba(0,0,0,0)");
  oc.addColorStop(1, "rgba(0,0,0,.25)");
  ctx.fillStyle = oc;
  ctx.fill(p);
  ctx.restore();
  // specular
  ctx.save();
  ctx.translate(x - r * 0.38, y - r * 0.42);
  ctx.rotate(-0.6);
  const s = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.32);
  s.addColorStop(0, "rgba(255,255,255,.95)");
  s.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = s;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.32, r * 0.17, 0, 0, 7);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "rgba(255,255,255,.9)";
  ctx.beginPath();
  ctx.ellipse(x - r * 0.42, y - r * 0.46, r * 0.08, r * 0.05, -0.6, 0, 7);
  ctx.fill();
  // details
  if (f.shape === "apple" || f.shape === "plum") {
    ctx.strokeStyle = "#5a3410";
    ctx.lineWidth = r * 0.1;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.72);
    ctx.quadraticCurveTo(x + r * 0.05, y - r * 0.95, x + r * 0.16, y - r * 1.12);
    ctx.stroke();
    if (f.shape === "apple") {
      ctx.save();
      ctx.translate(x + r * 0.42, y - r * 0.98);
      ctx.rotate(-0.5);
      const lg = ctx.createLinearGradient(-r * 0.3, 0, r * 0.3, 0);
      lg.addColorStop(0, "#9ff27a");
      lg.addColorStop(1, "#1f8a2a");
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.34, r * 0.15, 0, 0, 7);
      ctx.fill();
      ctx.restore();
    }
  }
  if (f.shape === "berry") {
    ctx.fillStyle = "#0c1a5c";
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x, y - r * 0.62);
      ctx.lineTo(x + Math.cos(a) * r * 0.2, y - r * 0.62 + Math.sin(a) * r * 0.12);
      ctx.lineTo(x + Math.cos(a + 0.6) * r * 0.08, y - r * 0.62 + Math.sin(a + 0.6) * r * 0.05);
      ctx.fill();
    }
  }
  if (f.shape === "lemon") {
    ctx.fillStyle = f.skin[2];
    ctx.beginPath();
    ctx.ellipse(x + r * 1.0, y - r * 0.33, r * 0.1, r * 0.07, -0.3, 0, 7);
    ctx.fill();
  }
}

function cutFace(ctx: CanvasRenderingContext2D, f: Fruit, x: number, y: number, rx: number, ry: number) {
  const ringed = f.shape === "melon" || f.shape === "lemon";
  if (ringed) {
    ctx.fillStyle = f.shape === "melon" ? "#2fae3a" : "#ffd21a";
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, 7);
    ctx.fill();
    ctx.fillStyle = f.shape === "melon" ? "#e9ffd8" : "#fffbe0";
    ctx.beginPath();
    ctx.ellipse(x, y, rx * 0.9, ry * 0.93, 0, 0, 7);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(x - rx * 0.3, y - ry * 0.3, 1, x, y, Math.max(rx, ry));
  g.addColorStop(0, f.flesh[0]);
  g.addColorStop(1, f.flesh[1]);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x, y, rx * (ringed ? 0.84 : 1), ry * (ringed ? 0.87 : 1), 0, 0, 7);
  ctx.fill();
  if (f.shape === "lemon") {
    ctx.strokeStyle = "rgba(255,255,230,.9)";
    ctx.lineWidth = 2;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * rx * 0.84, y + Math.sin(a) * ry * 0.87);
      ctx.stroke();
    }
  }
  if (f.shape === "melon") {
    ctx.fillStyle = "#2a1208";
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(a) * rx * 0.45, y + Math.sin(a) * ry * 0.5, rx * 0.08, ry * 0.05, a, 0, 7);
      ctx.fill();
    }
  }
  if (f.shape === "apple") {
    ctx.fillStyle = "#5a3410";
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(x, y + d * ry * 0.15, rx * 0.12, ry * 0.06, 0, 0, 7);
      ctx.fill();
    }
  }
  if (f.shape === "plum") {
    ctx.fillStyle = "#8a4a12";
    ctx.beginPath();
    ctx.ellipse(x, y, rx * 0.3, ry * 0.36, 0, 0, 7);
    ctx.fill();
  }
  if (f.shape === "berry") {
    ctx.fillStyle = "rgba(120,80,200,.6)";
    ctx.beginPath();
    ctx.ellipse(x, y, rx * 0.45, ry * 0.4, 0, 0, 7);
    ctx.fill();
  }
  ctx.strokeStyle = "rgba(255,255,255,.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, 7);
  ctx.stroke();
}

/** One half of a fruit cut vertically; side -1 = left half, 1 = right half. */
export function drawHalf(ctx: CanvasRenderingContext2D, i: number, x: number, y: number, r: number, side: -1 | 1) {
  const f = FRUITS[i];
  ctx.save();
  ctx.beginPath();
  ctx.rect(side < 0 ? x - r * 2 : x, y - r * 2, r * 2, r * 4);
  ctx.clip();
  drawFruit(ctx, i, x, y, r, false);
  ctx.restore();
  cutFace(ctx, f, x, y, r * 0.3, r * 0.9);
}

export function makeCanvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (ctx) draw(ctx);
  return c;
}

export function drawDrop(ctx: CanvasRenderingContext2D, s: number) {
  const g = ctx.createRadialGradient(s * 0.4, s * 0.4, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.35, "#f2f2f2");
  g.addColorStop(1, "rgba(220,220,220,.75)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s / 2 - 1, 0, 7);
  ctx.fill();
}

export function drawSplat(ctx: CanvasRenderingContext2D, s: number, seed: number) {
  const rnd = prng(seed);
  const c = s / 2;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(c, c, s * 0.22, 0, 7);
  ctx.fill();
  for (let k = 0; k < 26; k++) {
    const a = rnd() * 7, d = rnd() * s * 0.36, r = s * (0.03 + rnd() * 0.09);
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, r, 0, 7);
    ctx.fill();
  }
}

export function drawStreak(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.65, "rgba(255,255,255,1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.quadraticCurveTo(w / 2, 0, w, h / 2);
  ctx.quadraticCurveTo(w / 2, h * 0.7, 0, h / 2);
  ctx.fill();
}

/** White teardrop seed (tinted per fruit: dark brown apple pips, black watermelon seeds). */
export function drawSeed(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(1, "#9a9a9a");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(w / 2, 1);
  ctx.bezierCurveTo(w - 1, h * 0.35, w - 1, h - 1, w / 2, h - 1);
  ctx.bezierCurveTo(1, h - 1, 1, h * 0.35, w / 2, 1);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.9)";
  ctx.beginPath();
  ctx.ellipse(w * 0.4, h * 0.45, w * 0.12, h * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Juicy flesh chunk: a soft rounded cube with a wet highlight (tinted per fruit). */
export function drawChunk(ctx: CanvasRenderingContext2D, s: number) {
  const g = ctx.createLinearGradient(0, 0, s, s);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.55, "#e6e6e6");
  g.addColorStop(1, "#a8a8a8");
  ctx.fillStyle = g;
  const r = s * 0.28;
  ctx.beginPath();
  ctx.roundRect(1, 1, s - 2, s - 2, r);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.85)";
  ctx.beginPath();
  ctx.ellipse(s * 0.34, s * 0.3, s * 0.18, s * 0.09, -0.6, 0, Math.PI * 2);
  ctx.fill();
}

/** Plum stone. */
export function drawPit(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createRadialGradient(w * 0.38, h * 0.32, 1, w / 2, h / 2, w * 0.6);
  g.addColorStop(0, "#f0b878");
  g.addColorStop(0.6, "#b0682c");
  g.addColorStop(1, "#5c2c0c");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, w / 2 - 1, h / 2 - 1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(70,30,8,.55)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(w / 2, 3);
  ctx.quadraticCurveTo(w * 0.62, h / 2, w / 2, h - 3);
  ctx.stroke();
}

/** The Core: a glowing golden fruit stone ("the fruit's heart"). */
export function drawCoreSeed(ctx: CanvasRenderingContext2D, s: number) {
  const cx = s / 2, cy = s / 2;
  const halo = ctx.createRadialGradient(cx, cy, s * 0.1, cx, cy, s * 0.5);
  halo.addColorStop(0, "rgba(255,240,180,.9)");
  halo.addColorStop(0.45, "rgba(255,200,90,.35)");
  halo.addColorStop(1, "rgba(255,160,40,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, s, s);
  const w = s * 0.27, h = s * 0.36;
  const seed = new Path2D();
  seed.moveTo(cx, cy - h);
  seed.bezierCurveTo(cx + w * 1.25, cy - h * 0.55, cx + w * 1.1, cy + h * 0.8, cx, cy + h);
  seed.bezierCurveTo(cx - w * 1.1, cy + h * 0.8, cx - w * 1.25, cy - h * 0.55, cx, cy - h);
  const g = ctx.createRadialGradient(cx - w * 0.35, cy - h * 0.35, 1, cx, cy, h * 1.1);
  g.addColorStop(0, "#fffbe0");
  g.addColorStop(0.35, "#ffd45a");
  g.addColorStop(0.8, "#e08a10");
  g.addColorStop(1, "#8a4a00");
  ctx.fillStyle = g;
  ctx.fill(seed);
  ctx.strokeStyle = "rgba(120,60,0,.45)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.85);
  ctx.quadraticCurveTo(cx + w * 0.28, cy, cx, cy + h * 0.85);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,.85)";
  ctx.beginPath();
  ctx.ellipse(cx - w * 0.38, cy - h * 0.4, w * 0.18, h * 0.22, -0.4, 0, Math.PI * 2);
  ctx.fill();
}

/** One loose grape that rolls off a broken bunch. */
export function drawGrape(ctx: CanvasRenderingContext2D, d: number) {
  const g = ctx.createRadialGradient(d * 0.36, d * 0.32, 1, d / 2, d / 2, d * 0.55);
  g.addColorStop(0, "#f0b8ff");
  g.addColorStop(0.55, "#a63ae8");
  g.addColorStop(1, "#4c0f86");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(d / 2, d / 2, d / 2 - 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#2b0f45";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,.85)";
  ctx.beginPath();
  ctx.ellipse(d * 0.36, d * 0.33, d * 0.09, d * 0.15, -0.6, 0, Math.PI * 2);
  ctx.fill();
}
