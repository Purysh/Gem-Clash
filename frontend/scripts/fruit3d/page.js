// 3D fruit renderer (runs in headless Chromium, see render.cjs).
// Every fruit is built from closed "solids" (skin, flesh) plus open extras (stem, leaf, crown).
// Cuts use clipping planes; the cut face is filled with stencil caps (one per solid and plane),
// textured with the fruit's cross-section (seeds, pit, core), so a sliced fruit shows real flesh.
import * as THREE from "three";

const P = window.P || {};
const S = P.size || 512;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: true });
renderer.setSize(S, S);
renderer.setClearColor(0, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.localClippingEnabled = true;
document.body.appendChild(renderer.domElement);

// ---------------------------------------------------------------- helpers
const rnd = (() => { let s = 12345; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const lerp = (a, b, t) => a + (b - a) * t;
const mixc = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function canvasTex(w, h, fn, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const cx = c.getContext("2d");
  fn(cx, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
function pixelTex(w, h, fn, srgb = true, after) {
  return canvasTex(w, h, (cx) => {
    const img = cx.createImageData(w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = fn(x / w, y / h), i = (y * w + x) * 4;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3] ?? 255;
    }
    cx.putImageData(img, 0, 0);
    if (after) after(cx, w, h);
  }, srgb);
}
// value noise
const NS = 256, perm = Array.from({ length: NS }, () => rnd());
const hash = (x, y) => perm[(((x * 73856093) ^ (y * 19349663)) >>> 0) % NS];
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
}
const fbm = (x, y, o = 4) => { let a = 0, f = 1, s = 0, w = 1; for (let i = 0; i < o; i++) { a += w * vnoise(x * f, y * f); s += w; f *= 2; w *= 0.5; } return a / s; };

/** Lathe solid from profile fn(t)->[r,y], t 0 (bottom pole) .. 1 (top pole); optional radial shaper(phi, t) multiplier. */
function lathe(profile, n = 96, seg = 160, shaper) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const [r, y] = profile(i / n); pts.push(new THREE.Vector2(Math.max(r, 1e-4), y)); }
  const g = new THREE.LatheGeometry(pts, seg);
  if (shaper) {
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), phi = Math.atan2(x, z), t = uv.getY(i);
      const k = shaper(phi, t);
      p.setX(i, x * k); p.setZ(i, z * k);
    }
  }
  g.computeVertexNormals();
  return g;
}
function scaledClone(g, k) { const c = g.clone(); c.scale(k, k, k); return c; }

// ---------------------------------------------------------------- cap textures (cross-sections)
// drawn on a 1024 canvas that covers 2.6 x 2.6 world units centred on the fruit axis
const CAPW = 2.6;
function capTex(draw) {
  const t = canvasTex(1024, 1024, (cx, w) => {
    cx.save(); cx.translate(w / 2, w / 2); cx.scale(w / CAPW, -w / CAPW); // world units, y up
    draw(cx); cx.restore();
  });
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}
const solidCap = (col) => capTex((cx) => { cx.fillStyle = col; cx.fillRect(-2, -2, 4, 4); });
function grain(cx, base, n, spread, alpha) {
  // fibrous flesh: many faint radial strokes
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, r0 = rnd() * spread, r1 = r0 + 0.05 + rnd() * 0.25;
    cx.strokeStyle = `rgba(${base},${alpha * rnd()})`; cx.lineWidth = 0.006 + rnd() * 0.01;
    cx.beginPath(); cx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); cx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); cx.stroke();
  }
}
function radial(cx, r, stops) {
  const g = cx.createRadialGradient(0, 0, 0, 0, 0, r);
  for (const [o, c] of stops) g.addColorStop(o, c);
  cx.fillStyle = g; cx.fillRect(-2, -2, 4, 4);
}
function seed(cx, x, y, a, l, w, col = "#3b200e") {
  cx.save(); cx.translate(x, y); cx.rotate(a);
  const g = cx.createLinearGradient(-w, 0, w, 0); g.addColorStop(0, col); g.addColorStop(0.45, "#7a4a22"); g.addColorStop(1, col);
  cx.fillStyle = g; cx.beginPath();
  cx.moveTo(0, l / 2); cx.bezierCurveTo(w, l / 4, w, -l / 3, 0, -l / 2); cx.bezierCurveTo(-w, -l / 3, -w, l / 4, 0, l / 2); cx.fill();
  cx.fillStyle = "rgba(255,240,200,0.35)"; cx.beginPath(); cx.ellipse(-w * 0.3, l * 0.1, w * 0.18, l * 0.2, 0, 0, 7); cx.fill();
  cx.restore();
}

function dots(cx, w, h, n, col, rx, ry, vmin = 0, vmax = 1) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = (vmin + rnd() * (vmax - vmin)) * h, k = 0.5 + rnd();
    cx.fillStyle = col; cx.globalAlpha = 0.25 + rnd() * 0.45;
    cx.beginPath(); cx.ellipse(x, y, rx * k, ry * k, 0, 0, 7); cx.fill();
  }
  cx.globalAlpha = 1;
}

// ---------------------------------------------------------------- materials
const skinMat = (o) => new THREE.MeshPhysicalMaterial({ roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.35, ...o });
// fine skin grain: breaks up the perfectly smooth "rubber" look
const grainBump = (fx, fy) => pixelTex(512, 512, (u, v) => { const q = 128 + (fbm(u * fx, v * fy, 4) - 0.5) * 200; return [q, q, q]; }, false);
// caps glow a little so the flesh stays juicy even when the cut faces away from the key light
const capMat = (map, o = {}) => new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: P.capGlow ?? 0.3, ...o });

// ---------------------------------------------------------------- fruit builders
const FRUITS = {};

FRUITS.apple = () => {
  const prof = (t) => {
    const th = t * Math.PI; // 0 bottom .. pi top
    let r = Math.sin(th) * (1 + 0.1 * -Math.cos(th)) * 1.0;
    let y = -Math.cos(th) * 0.86;
    y -= 0.34 * Math.exp(-(((Math.PI - th) / 0.34) ** 2)); // stem cavity
    y += 0.16 * Math.exp(-((th / 0.3) ** 2)); // calyx dimple
    r *= 1 - 0.1 * Math.exp(-(((Math.PI - th) / 0.25) ** 2));
    return [r, y];
  };
  const lobes = (phi, t) => 1 + 0.035 * Math.cos(5 * phi) * sstep(0.45, 0.05, t) + 0.015 * Math.cos(3 * phi + 1);
  const g = lathe(prof, 120, 180, lobes);
  const map = pixelTex(1024, 512, (u, v) => {
    // v: 0 = bottom pole row?  LatheGeometry uv.y = i/n along profile (bottom->top); canvas y=0 is uv.y=1 after flipY
    const tv = 1 - v; // 0 bottom .. 1 top
    const streak = fbm(u * 60, tv * 3, 3);
    const blotch = fbm(u * 6 + 3, tv * 4, 4);
    let c = mixc([150, 8, 14], [214, 28, 30], streak * 0.8 + blotch * 0.3);
    const top = sstep(0.82, 0.96, tv), bot = sstep(0.16, 0.03, tv);
    c = mixc(c, [196, 150, 40], top * 0.55 * (0.5 + blotch));
    c = mixc(c, [120, 40, 20], bot * 0.5);
    return c;
  }, true, (cx, w, h) => dots(cx, w, h, 1400, "#f3d27a", 1.6, 2.2, 0.08, 0.9));
  const bump = pixelTex(1024, 512, (u, v) => { const q = fbm(u * 60, (1 - v) * 3, 3) * 255; return [q, q, q]; }, false);
  const skin = skinMat({ map, bumpMap: bump, bumpScale: 0.5, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  const fleshCapV = capTex((cx) => {
    radial(cx, 1.05, [[0, "#fbf3d2"], [0.8, "#f6eabd"], [1, "#e9dfa0"]]);
    grain(cx, "200,180,120", 500, 0.9, 0.18);
    // core outline and seeds (longitudinal)
    cx.strokeStyle = "rgba(190,160,90,0.7)"; cx.lineWidth = 0.02;
    cx.beginPath(); cx.ellipse(0, 0.02, 0.26, 0.42, 0, 0, 7); cx.stroke();
    cx.strokeStyle = "rgba(170,140,80,0.6)"; cx.beginPath(); cx.moveTo(0, 0.4); cx.lineTo(0, 0.78); cx.stroke();
    cx.beginPath(); cx.moveTo(0, -0.4); cx.lineTo(0, -0.66); cx.stroke();
    cx.fillStyle = "rgba(225,205,150,0.8)"; cx.beginPath(); cx.ellipse(-0.1, 0, 0.08, 0.2, 0.15, 0, 7); cx.fill(); cx.beginPath(); cx.ellipse(0.1, 0, 0.08, 0.2, -0.15, 0, 7); cx.fill();
    seed(cx, -0.1, 0.02, 0.15, 0.24, 0.07); seed(cx, 0.1, 0.02, -0.15, 0.24, 0.07);
  });
  const fleshCapH = capTex((cx) => {
    radial(cx, 1.05, [[0, "#fbf3d2"], [0.8, "#f6eabd"], [1, "#e9dfa0"]]);
    grain(cx, "200,180,120", 500, 0.9, 0.18);
    cx.strokeStyle = "rgba(190,160,90,0.6)"; cx.lineWidth = 0.02; cx.beginPath(); cx.arc(0, 0, 0.36, 0, 7); cx.stroke();
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.3;
      cx.save(); cx.rotate(a);
      cx.fillStyle = "rgba(226,208,150,0.9)"; cx.beginPath(); cx.ellipse(0, 0.16, 0.06, 0.13, 0, 0, 7); cx.fill();
      if (k % 2 === 0) seed(cx, 0, 0.16, 0, 0.2, 0.065);
      cx.restore();
    }
  });
  const stemCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.45, 0), new THREE.Vector3(0.01, 0.75, 0), new THREE.Vector3(0.06, 0.98, 0.02), new THREE.Vector3(0.14, 1.12, 0.03)]);
  const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 30, 0.045, 12, false), skinMat({ color: 0x5a3416, roughness: 0.7, clearcoat: 0 }));
  const leaf = makeLeaf(0.62, 0.3, 0x2f9a2a, 0x8fdc4a);
  leaf.position.set(0.1, 1.02, 0.02); leaf.rotation.set(0.2, -0.5, -0.9);
  return {
    solids: [
      { geo: g, mat: skin, cap: { x: capMat(solidCap("#b5121a")), y: capMat(solidCap("#b5121a")) } },
      { geo: scaledClone(g, 0.965), mat: skin, cap: { x: capMat(fleshCapV), y: capMat(fleshCapH) } },
    ],
    extras: [stem, leaf],
  };
};

function makeLeaf(len, wid, dark, light) {
  // a curved leaf: shape in XY, bent along its length, vein texture
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  sh.bezierCurveTo(wid * 0.9, len * 0.2, wid * 0.7, len * 0.75, 0, len);
  sh.bezierCurveTo(-wid * 0.7, len * 0.75, -wid * 0.9, len * 0.2, 0, 0);
  const g = new THREE.ShapeGeometry(sh, 24);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, 0.18 * (y / len) ** 2 * len - 0.25 * x * x / wid);
  }
  g.computeVertexNormals();
  // uv from position
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / wid / 2 + 0.5, p.getY(i) / len);
  const map = canvasTex(256, 512, (cx, w, h) => {
    const gr = cx.createLinearGradient(0, h, 0, 0);
    gr.addColorStop(0, "#" + dark.toString(16).padStart(6, "0")); gr.addColorStop(1, "#" + light.toString(16).padStart(6, "0"));
    cx.fillStyle = gr; cx.fillRect(0, 0, w, h);
    cx.strokeStyle = "rgba(230,255,190,0.55)"; cx.lineWidth = 5;
    cx.beginPath(); cx.moveTo(w / 2, h); cx.lineTo(w / 2, 0); cx.stroke();
    cx.lineWidth = 2;
    for (let k = 1; k < 8; k++) { const y = h - (k / 8) * h; cx.beginPath(); cx.moveTo(w / 2, y); cx.lineTo(w * 0.1, y - h * 0.08); cx.moveTo(w / 2, y); cx.lineTo(w * 0.9, y - h * 0.08); cx.stroke(); }
  });
  return new THREE.Mesh(g, skinMat({ map, side: THREE.DoubleSide, roughness: 0.45, clearcoat: 0.4 }));
}

FRUITS.plum = () => {
  const prof = (t) => {
    const th = t * Math.PI;
    let r = Math.sin(th) * 0.95, y = -Math.cos(th) * 1.02;
    y -= 0.12 * Math.exp(-(((Math.PI - th) / 0.3) ** 2));
    return [r, y];
  };
  const groove = (phi) => 1 - 0.05 * Math.exp(-((phi / 0.14) ** 2)) - 0.012 * Math.cos(phi);
  const g = lathe(prof, 120, 180, groove);
  const map = pixelTex(1024, 512, (u, v) => {
    const n = fbm(u * 8, v * 6, 4), d = fbm(u * 40, v * 30, 2);
    let c = mixc([78, 20, 120], [150, 56, 190], n);
    c = mixc(c, [150, 120, 190], sstep(0.55, 0.9, d) * 0.35); // waxy bloom
    return c;
  });
  const rough = pixelTex(512, 256, (u, v) => { const q = 120 + fbm(u * 40, v * 30, 2) * 120; return [q, q, q]; }, false);
  const skin = skinMat({ map, roughnessMap: rough, roughness: 1, bumpMap: grainBump(60, 40), bumpScale: 0.15, clearcoat: 0.15, clearcoatRoughness: 0.5, sheen: 0.45, sheenColor: new THREE.Color(0xb8a0dc), sheenRoughness: 0.5 });
  const pit = (cx, w, h) => {
    const gr = cx.createRadialGradient(-w * 0.2, h * 0.2, 0, 0, 0, Math.max(w, h));
    gr.addColorStop(0, "#b77a45"); gr.addColorStop(1, "#6d3e1c");
    cx.fillStyle = gr; cx.beginPath(); cx.ellipse(0, 0, w, h, 0, 0, 7); cx.fill();
    cx.strokeStyle = "rgba(60,30,10,0.6)"; cx.lineWidth = 0.012;
    for (let k = 0; k < 7; k++) { cx.beginPath(); cx.ellipse(0, 0, w * (0.3 + k * 0.1), h * (0.3 + k * 0.1), 0, 0.2 * k, 0.2 * k + 2); cx.stroke(); }
  };
  const flesh = (stretch) => capTex((cx) => {
    radial(cx, 1.0, [[0, "#f6c445"], [0.55, "#f3b130"], [0.9, "#e58a22"], [1, "#b2362e"]]);
    grain(cx, "255,230,140", 400, 0.8, 0.25);
    cx.fillStyle = "rgba(200,110,30,0.5)"; cx.beginPath(); cx.ellipse(0, 0, 0.42, 0.42 * stretch, 0, 0, 7); cx.fill();
    pit(cx, 0.34, 0.34 * stretch);
  });
  const stem = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.75, 0), new THREE.Vector3(0.02, 1.0, 0), new THREE.Vector3(0.08, 1.18, 0.02)]), 20, 0.035, 10, false), skinMat({ color: 0x4e2e12, roughness: 0.7, clearcoat: 0 }));
  const leaf = makeLeaf(0.6, 0.26, 0x2c8a26, 0x88d846);
  leaf.position.set(0.06, 1.1, 0.02); leaf.rotation.set(0.15, -0.4, -1.0);
  return {
    solids: [
      { geo: g, mat: skin, cap: { x: capMat(solidCap("#4a1460")), y: capMat(solidCap("#4a1460")) } },
      { geo: scaledClone(g, 0.97), mat: skin, cap: { x: capMat(flesh(1.35)), y: capMat(flesh(1)) } },
    ],
    extras: [stem, leaf],
  };
};

FRUITS.watermelon = () => {
  const N = 11;
  const prof = (t) => { const th = t * Math.PI; let r = Math.sin(th), y = -Math.cos(th) * 0.96; y -= 0.06 * Math.exp(-(((Math.PI - th) / 0.3) ** 2)); return [r, y]; };
  const g = lathe(prof, 120, 200);
  const stripes = (u, v) => { const wave = 0.1 * Math.sin(v * Math.PI * 2 * 5) + 0.006 * Math.sin(v * Math.PI * 2 * 17); return ((u * N + wave) % 1 + 1) % 1; };
  const map = pixelTex(2048, 1024, (u, v) => {
    const f = stripes(u, v), df = 0.44, n = fbm(u * 80, v * 40, 3);
    let c;
    if (f < df) { const t = Math.abs(f / df - 0.5) * 2; c = mixc([10, 70, 14], [4, 44, 8], t * t); }
    else { const t = Math.abs((f - df) / (1 - df) - 0.5) * 2; c = mixc([150, 214, 50], [52, 132, 14], t ** 1.3); }
    c = mixc(c, [16, 70, 14], sstep(0.1, 0.0, Math.min(v, 1 - v)) * 0.85);
    return mixc(c, [c[0] * 0.8, c[1] * 0.85, c[2] * 0.8], n * 0.4);
  });
  const skin = skinMat({ map, roughness: 0.4, bumpMap: grainBump(90, 60), bumpScale: 0.2, clearcoat: 0.45, clearcoatRoughness: 0.3 });
  const flesh = (horiz) => capTex((cx) => {
    radial(cx, 0.92, [[0, "#ff4a5c"], [0.7, "#f2354a"], [0.93, "#ff7a7a"], [1, "#f6c8a0"]]);
    grain(cx, "255,190,190", 700, 0.85, 0.22);
    // seeds on a ring (horizontal cut) / two curved rows (vertical cut)
    const ring = horiz ? 14 : 12;
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2 + rnd() * 0.2, rr = 0.48 + rnd() * 0.1;
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr * (horiz ? 1 : 1.05);
      seed(cx, x, y, a + Math.PI / 2, 0.11, 0.045, "#120a06");
    }
  });
  const stem = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.82, 0), new THREE.Vector3(0.01, 1.0, 0), new THREE.Vector3(0.06, 1.13, 0), new THREE.Vector3(0.18, 1.2, 0), new THREE.Vector3(0.32, 1.17, 0)]), 40, 0.07, 14, false), skinMat({ color: 0x8a5a1a, roughness: 0.6, clearcoat: 0.2 }));
  return {
    solids: [
      { geo: g, mat: skin, cap: { x: capMat(solidCap("#d9ecb0")), y: capMat(solidCap("#d9ecb0")) } },
      { geo: scaledClone(g, 0.9), mat: skin, cap: { x: capMat(flesh(false)), y: capMat(flesh(true)) } },
    ],
    extras: [stem],
  };
};

FRUITS.pineapple = () => {
  const H = 1.18;
  const prof = (t) => { const th = t * Math.PI; return [Math.sin(th) ** 0.85 * 0.86, -Math.cos(th) * H]; };
  // diamond scales: displace outward on a diagonal grid
  const NU = 13, NV = 9;
  const cell = (u, v) => { const a = u * NU + v * NV, b = u * NU - v * NV; const fa = a - Math.floor(a), fb = b - Math.floor(b); return [fa, fb, Math.floor(a), Math.floor(b)]; };
  const bumpAt = (u, v) => { const [fa, fb] = cell(u, v); return Math.min(Math.sin(fa * Math.PI), Math.sin(fb * Math.PI)); };
  const g = lathe(prof, 140, 220, (phi, t) => {
    const u = ((phi / (2 * Math.PI)) % 1 + 1) % 1;
    const s = Math.sin(t * Math.PI);
    return 1 + 0.06 * (bumpAt(u, t) ** 0.6) * s;
  });
  const map = pixelTex(2048, 1024, (u, v) => {
    const tv = 1 - v;
    const [fa, fb, ia, ib] = cell(u, tv);
    const e = Math.min(Math.sin(fa * Math.PI), Math.sin(fb * Math.PI));
    const ctr = Math.hypot(fa - 0.5, fb - 0.5);
    const tone = hash(ia & 255, ib & 255);
    let c = mixc([238, 168, 40], [214, 120, 22], tone * 0.6 + ctr);
    c = mixc([120, 64, 14], c, sstep(0.0, 0.35, e)); // grooves
    if (ctr < 0.09) c = mixc(c, [96, 60, 22], 0.8); // spike dot
    c = mixc(c, [150, 120, 40], sstep(0.22, 0.04, Math.min(tv, 1 - tv)) * 0.6);
    return c;
  });
  const skin = skinMat({ map, roughness: 0.62, bumpMap: grainBump(120, 80), bumpScale: 0.35, clearcoat: 0.15, clearcoatRoughness: 0.5 });
  const flesh = (horiz) => capTex((cx) => {
    radial(cx, 0.85, [[0, "#fff2a8"], [0.25, "#fde27a"], [0.85, "#f6c93a"], [1, "#e8a62a"]]);
    grain(cx, "255,250,200", 900, 0.8, 0.3);
    cx.fillStyle = "rgba(255,248,210,0.85)";
    if (horiz) { cx.beginPath(); cx.arc(0, 0, 0.18, 0, 7); cx.fill(); }
    else { cx.fillRect(-0.12, -1.3, 0.24, 2.6); }
    // eyes just under the skin
    cx.fillStyle = "rgba(150,90,30,0.55)";
    for (let k = 0; k < 26; k++) { const a = (k / 26) * Math.PI * 2; cx.beginPath(); cx.ellipse(Math.cos(a) * 0.78, Math.sin(a) * (horiz ? 0.78 : 1.07), 0.03, 0.05, a, 0, 7); cx.fill(); }
  });
  // crown: layered blades
  const crown = new THREE.Group();
  const bladeMat = skinMat({ roughness: 0.5, clearcoat: 0.3, side: THREE.DoubleSide, map: canvasTex(64, 256, (cx, w, h) => { const gr = cx.createLinearGradient(0, h, 0, 0); gr.addColorStop(0, "#1f6a22"); gr.addColorStop(0.6, "#3aa236"); gr.addColorStop(1, "#8fd65a"); cx.fillStyle = gr; cx.fillRect(0, 0, w, h); cx.fillStyle = "rgba(255,255,255,0.18)"; cx.fillRect(w * 0.45, 0, w * 0.1, h); }) });
  const blade = (len, w) => {
    const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.quadraticCurveTo(-w * 0.35, len * 0.6, 0, len); sh.quadraticCurveTo(w * 0.35, len * 0.6, w / 2, 0); sh.lineTo(-w / 2, 0);
    const bg = new THREE.ShapeGeometry(sh, 12); const p = bg.attributes.position, uv = bg.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, 0.35 * (y / len) ** 2 * len + Math.abs(x) * 0.6); uv.setXY(i, x / w + 0.5, y / len); }
    bg.computeVertexNormals(); return new THREE.Mesh(bg, bladeMat);
  };
  const rings = [[10, 0.8, 0.95, 0.2], [9, 0.98, 0.6, 0.2], [7, 1.08, 0.3, 0.18], [5, 1.0, 0.08, 0.16]];
  rings.forEach(([n, len, tilt, w], ri) => { for (let k = 0; k < n; k++) { const b = blade(len, w); const a = (k / n) * Math.PI * 2 + ri * 0.4; b.rotation.order = "YXZ"; b.rotation.set(-tilt, a, 0); b.position.y = H - 0.08; crown.add(b); } });
  return {
    solids: [
      { geo: g, mat: skin, cap: { x: capMat(solidCap("#a86a1e")), y: capMat(solidCap("#a86a1e")) } },
      { geo: scaledClone(g, 0.93), mat: skin, cap: { x: capMat(flesh(false)), y: capMat(flesh(true)) } },
    ],
    extras: [crown],
    fit: 2.65,
  };
};

FRUITS.banana = () => {
  // a hand of three bananas: gently curved, five-sided fingers with a thin neck, joined at one crown on the right,
  // stacked back to front; every finger runs left-right so vertical cuts cross it once
  const finger = (curve, R, scale) => {
    const segs = 110, rad = 50, frames = curve.computeFrenetFrames(segs, false);
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const s = i / segs, P0 = curve.getPointAt(s), N = frames.normals[i], B = frames.binormals[i];
      // s: 0 tip .. 1 stalk end
      const prof = Math.pow(sstep(0, 0.16, s), 0.6) * lerp(1, 0.34, sstep(0.7, 0.92, s)) * Math.pow(sstep(1, 0.975, s), 0.4) * (1 - 0.1 * s);
      for (let j = 0; j <= rad; j++) {
        const a = (j / rad) * Math.PI * 2, seg = (2 * Math.PI) / 5;
        const poly = Math.pow(Math.cos(Math.PI / 5) / Math.cos(((a % seg) + seg) % seg - Math.PI / 5), 0.3);
        const rr = R * scale * prof * poly;
        pos.push(P0.x + rr * (Math.cos(a) * N.x + Math.sin(a) * B.x), P0.y + rr * (Math.cos(a) * N.y + Math.sin(a) * B.y), P0.z + rr * (Math.cos(a) * N.z + Math.sin(a) * B.z));
        uvs.push(j / rad, s);
      }
    }
    for (let i = 0; i < segs; i++) for (let j = 0; j < rad; j++) { const a = i * (rad + 1) + j, b = a + rad + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
    g.computeVertexNormals(); return g;
  };
  const map = pixelTex(512, 1024, (u, v) => {
    const s = 1 - v, n = fbm(u * 8, s * 24, 4); // s: 0 tip .. 1 stalk
    let c = mixc([236, 196, 36], [252, 222, 74], n);
    const edge = Math.abs(Math.cos(u * Math.PI * 5)); c = mixc(c, [196, 150, 26], sstep(0.9, 1, edge) * 0.4); // the five ridges
    c = mixc(c, [150, 166, 52], sstep(0.72, 0.9, s) * 0.55); // green neck
    c = mixc(c, [104, 80, 34], sstep(0.92, 1, s) * 0.8); // dry stalk end
    c = mixc(c, [52, 36, 20], sstep(0.04, 0.0, s)); // dark tip
    return c;
  }, true, (cx, w, h) => dots(cx, w, h, 160, "#7a4a1a", 1.6, 2.4, 0.15, 0.75));
  const bump = pixelTex(256, 512, (u, v) => { const q = 128 + (fbm(u * 30, v * 60, 3) - 0.5) * 120; return [q, q, q]; }, false);
  const skin = skinMat({ map, bumpMap: bump, bumpScale: 0.25, roughness: 0.52, clearcoat: 0.25, clearcoatRoughness: 0.4 });
  const fcap = capTex((cx) => {
    radial(cx, 0.4, [[0, "#f3e2b0"], [1, "#fbf1cf"]]);
    grain(cx, "220,200,150", 200, 1.2, 0.15);
  });
  const crownP = new THREE.Vector3(0.86, 0.36, 0);
  const fingers = [0, 1, 2].map((k) => {
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8; // 0 tip .. 1 stalk
      const x = -0.95 + 1.68 * t - 0.06 * k;
      const y = 0.22 - 0.34 * k - 0.24 * Math.sin(Math.PI * t * 0.95) + 0.1 * (1 - t) ** 2 + 0.11 * t * t * k;
      pts.push(new THREE.Vector3(x, y, (k - 1) * 0.2 * (1 - t * t)));
    }
    pts.push(crownP.clone().add(new THREE.Vector3(-0.04, -0.02 * k, 0)));
    return new THREE.CatmullRomCurve3(pts);
  });
  const solids = [];
  fingers.forEach((c) => {
    solids.push({ geo: finger(c, 0.2, 1), mat: skin, cap: { x: capMat(solidCap("#d9b83a")), y: capMat(solidCap("#d9b83a")) } });
    solids.push({ geo: finger(c, 0.2, 0.88), mat: skin, cap: { x: capMat(fcap), y: capMat(fcap) } });
  });
  const crownMat = skinMat({ color: 0x5e4220, roughness: 0.75, clearcoat: 0 });
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.3, 12), crownMat);
  crown.position.copy(crownP).add(new THREE.Vector3(0.12, 0.04, 0)); crown.rotation.z = -1.2;
  const cut = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 12), skinMat({ color: 0x3a2812, roughness: 0.9 }));
  cut.position.copy(crown.position).add(new THREE.Vector3(0.14, 0.05, 0)); cut.rotation.z = -1.2;
  return { solids, extras: [crown, cut], fit: 2.45 };
};

// ---------------------------------------------------------------- scene + render
function studioEnv() {
  const es = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: "varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader: "varying vec3 p; void main(){ float h = p.y; vec3 top = vec3(0.55,0.52,0.6), mid = vec3(0.16,0.13,0.22), bot = vec3(0.03,0.03,0.05); vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.8)) : mix(mid, bot, pow(-h, 0.6)); gl_FragColor = vec4(c, 1.0); }",
  }));
  es.add(dome);
  const box = (w, h, x, y, z, col, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); es.add(m); };
  box(5, 4, -5, 5, 4, 0xffffff, 2.2); // key softbox, upper left front
  box(2, 6, 6, 1, -3, 0xcfe6ff, 1.0); // cool strip, right back
  box(6, 1.5, 0, -2, 6, 0xffe2c0, 0.35); // warm bounce from below front
  return new THREE.PMREMGenerator(renderer).fromScene(es, 0.03).texture;
}
const ENV = studioEnv();
const cam = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
cam.position.set(0, P.cy ?? 0.85, 7.2); cam.lookAt(0, P.ly ?? 0.1, 0);
function lights(scene) {
  const key = new THREE.DirectionalLight(0xffffff, P.key ?? 3.2); key.position.set(-4.5, 5, 3);
  const fill = new THREE.DirectionalLight(0xfff0dc, P.fill ?? 0.5); fill.position.set(4, 0.5, 4);
  const rim = new THREE.DirectionalLight(0xbfe8ff, P.rim ?? 1.2); rim.position.set(2.5, 1, -3.5);
  const rim2 = new THREE.DirectionalLight(0xffe6c8, (P.rim ?? 1.6) * 0.6); rim2.position.set(-3, 0, -3);
  scene.add(key, fill, rim, rim2, new THREE.HemisphereLight(0xffffff, 0x302040, P.hemi ?? 0.6));
}

/**
 * Render one piece. planes: list of [nx, ny, nz, c] in the fruit's local frame (keep side: n.p + c > 0).
 * axis of each plane picks the cap texture: |nx| largest -> "x" cap, else "y".
 */
window.render = (name, opt = {}) => {
  const fr = FRUITS[name]();
  const scene = new THREE.Scene(); lights(scene);
  scene.environment = ENV; scene.environmentIntensity = P.env ?? 0.8;
  const root = new THREE.Group(), fruit = new THREE.Group();
  root.add(fruit); scene.add(root);
  // normalise size
  const box = new THREE.Box3();
  fr.solids.forEach((s) => { s.geo.computeBoundingBox(); box.union(s.geo.boundingBox); });
  fr.extras.forEach((e) => box.expandByObject(e));
  const sz = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const k = (fr.fit ?? 2.45) / Math.max(sz.x, sz.y, sz.z);
  fruit.scale.setScalar(k); fruit.position.set(-ctr.x * k, -ctr.y * k, -ctr.z * k);
  fruit.rotation.y = 0;
  root.rotation.set(opt.rx ?? 0, opt.ry ?? 0, opt.rz ?? 0);
  root.position.set(...(opt.pos ?? [0, 0, 0]));
  const spin = new THREE.Group(); // turntable spin is applied to the fruit inside the cut frame
  fruit.parent.remove(fruit); spin.add(fruit); root.add(spin); spin.rotation.y = opt.spin ?? 0;
  root.updateMatrixWorld(true);

  const local = (opt.planes ?? []).map(([x, y, z, c]) => new THREE.Plane(new THREE.Vector3(x, y, z).normalize(), c));
  const world = local.map((p) => p.clone().applyMatrix4(root.matrixWorld));
  let order = 1;
  for (const s of fr.solids) {
    const vis = new THREE.Mesh(s.geo, s.mat.clone());
    vis.material.clippingPlanes = world; vis.material.clipShadows = true;
    fruit.add(vis);
    local.forEach((lp, i) => {
      const others = world.filter((_, j) => j !== i);
      const base = { depthWrite: false, depthTest: false, colorWrite: false, stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, clippingPlanes: [world[i], ...others].filter((p, j) => j > 0 || true) };
      // stencil passes are clipped by THIS plane and the others (the cap is where the inside shows through)
      const back = new THREE.MeshBasicMaterial({ ...base, side: THREE.BackSide, clippingPlanes: world, stencilFail: THREE.IncrementWrapStencilOp, stencilZFail: THREE.IncrementWrapStencilOp, stencilZPass: THREE.IncrementWrapStencilOp });
      const front = new THREE.MeshBasicMaterial({ ...base, side: THREE.FrontSide, clippingPlanes: world, stencilFail: THREE.DecrementWrapStencilOp, stencilZFail: THREE.DecrementWrapStencilOp, stencilZPass: THREE.DecrementWrapStencilOp });
      const m1 = new THREE.Mesh(s.geo, back), m2 = new THREE.Mesh(s.geo, front);
      m1.renderOrder = order; m2.renderOrder = order;
      fruit.add(m1, m2);
      const axis = Math.abs(lp.normal.x) >= Math.abs(lp.normal.y) ? "x" : "y";
      const cm = s.cap[axis].clone();
      Object.assign(cm, { stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp, clippingPlanes: others, polygonOffset: true, polygonOffsetFactor: -order, polygonOffsetUnits: -order, side: THREE.DoubleSide });
      const capMesh = new THREE.Mesh(new THREE.PlaneGeometry(CAPW, CAPW), cm);
      // cap lives in the root frame (the cut frame), facing the removed side
      const n = lp.normal;
      capMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.clone().negate());
      if (axis === "y") capMesh.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0));
      capMesh.position.copy(n.clone().multiplyScalar(-lp.constant));
      // the cross-section texture is drawn in fruit units: scale the cap by the fruit scale
      capMesh.scale.setScalar(k);
      capMesh.renderOrder = order + 0.5;
      capMesh.onAfterRender = (r) => r.clearStencil();
      root.add(capMesh);
      order += 1;
    });
    if (!local.length) order += 1;
  }
  for (const e of fr.extras) {
    e.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.clippingPlanes = world; } });
    fruit.add(e);
  }
  renderer.clear();
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL("image/png");
};
window.ready = true;
