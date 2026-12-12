/*
 * Renders 3D fruit models (GLB, e.g. from Tripo3D) into transparent PNG sprites for the board.
 * Usage: node scripts/render-fruits.cjs <models-dir> [--size 192] [--clip 1] [--slab 0:0.27]
 *   <models-dir>/whole_<i>.glb  -> public/fruits/gem_<i>.png
 *   <models-dir>/half_<i>.glb   -> public/fruits/half_l_<i>.png + mirrored half_r_<i>.png
 *   <models-dir>/lance_<i>.glb, vortex_<i>.glb -> special pieces (Lance laid along X)
 * Fruit order: 0 apple, 1 blueberry, 2 lemon, 3 watermelon, 4 plum.
 * Each model is centred, scaled to fit, lit from the top-left, with a soft contact shadow.
 * Rewrites src/game/fruitSprites.ts with the list of sprites produced.
 */
const fs = require("fs");
const path = require("path");
const http = require("http");
const { chromium } = require("playwright");

const args = process.argv.slice(2);
const dir = path.resolve(args[0] || "models");
const size = Number(args[args.indexOf("--size") + 1]) || 192;
const root = path.resolve(__dirname, "..");
// --clip 1,3: cut these fruits from their whole model instead of half_<i>.glb (when Tripo's half
// shows no cut face). Flesh colours: centre, middle, outer, skin ring, seeds.
const FLESH = {
  0: ["#fff6d8", "#fbeab0", "#f3dc98", "#c8202a", "#5a3a20"],
  1: ["#cfe0a0", "#b2c47e", "#8e9a66", "#4a2f78", "#6f5a92"],
  2: ["#fff3a0", "#ffe060", "#ffd23a", "#f4f0d0", "#f6e9b0"],
  3: ["#ff5a6a", "#ff3a50", "#f03048", "#3a8a2a", "#1a1010"],
  4: ["#ffcf70", "#ffb648", "#f59a30", "#5a1f6a", "#a0602a"],
};
const SLAB = {};
const sl = args.indexOf("--slab");
if (sl >= 0) for (const pair of args[sl + 1].split(",")) { const [i, f] = pair.split(":"); SLAB[Number(i)] = Number(f); }
const ci = args.indexOf("--clip");
const CLIP = {};
if (ci >= 0) for (const n of args[ci + 1].split(",")) CLIP[Number(n)] = FLESH[Number(n)];
const outDir = path.join(root, "public", "fruits");
fs.mkdirSync(outDir, { recursive: true });

const PAGE = `<!doctype html><html><body style="margin:0;background:transparent">
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
const S = ${size};
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(S, S); renderer.setClearColor(0, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
renderer.localClippingEnabled = true; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
window.renderModel = async (url, kind, flesh) => {
  const scene = new THREE.Scene();
  scene.environment = envTex;
  const cam = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
  cam.position.set(0, 0.9, 6); cam.lookAt(0, 0, 0);
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(-2, 5, 3); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 8;
  Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
  scene.add(key, new THREE.HemisphereLight(0xfff4e0, 0x404050, 0.6));
  const rim = new THREE.DirectionalLight(0xffffff, 0.8); rim.position.set(3, 1, -3); scene.add(rim);
  const gltf = await new GLTFLoader().loadAsync(url);
  const obj = gltf.scene;
  obj.traverse((m) => { if (m.isMesh) { m.castShadow = true; } });
  // halves: Tripo outputs vary, so find the cut face (the largest flat area, by area-weighted
  // triangle normals) and turn it toward the camera, tilted right: the left half flies left.
  if (kind === "half") {
    obj.updateMatrixWorld(true);
    const bins = new Map();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c3 = new THREE.Vector3(), n = new THREE.Vector3();
    obj.traverse((m) => {
      if (!m.isMesh) return;
      const pos = m.geometry.attributes.position, idx = m.geometry.index;
      const cnt = idx ? idx.count : pos.count;
      for (let t = 0; t < cnt; t += 3) {
        const [i0, i1, i2] = idx ? [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)] : [t, t + 1, t + 2];
        a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
        c3.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
        n.crossVectors(b.clone().sub(a), c3.clone().sub(a));
        const area = n.length(); if (!area) continue; n.divideScalar(area);
        const key = [n.x, n.y, n.z].map((v) => Math.round(v * 6)).join(",");
        const e = bins.get(key) || { area: 0, v: new THREE.Vector3() };
        e.area += area; e.v.addScaledVector(n, area); bins.set(key, e);
      }
    });
    let best = null, total = 0;
    for (const e of bins.values()) { total += e.area; if (!best || e.area > best.area) best = e; }
    console.log("cut face share", (best.area / total).toFixed(3), best.v.clone().normalize().toArray().map((v) => v.toFixed(2)).join(","));
    const target = new THREE.Vector3(0.55, 0.15, 0.82).normalize();
    obj.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(best.v.normalize(), target));
    obj.updateMatrixWorld(true);
  }
  if (kind === "lance") {
    // the skewer is the longest extent: lay it along X, tilted a little toward the camera
    const b0 = new THREE.Box3().setFromObject(obj), s0 = b0.getSize(new THREE.Vector3());
    if (s0.y >= s0.x && s0.y >= s0.z) obj.rotateZ(Math.PI / 2);
    else if (s0.z >= s0.x && s0.z >= s0.y) obj.rotateY(Math.PI / 2);
    const g0 = new THREE.Group(); scene.add(g0); g0.add(obj); g0.rotation.y = -0.35; g0.updateMatrixWorld(true);
    scene.remove(g0); obj.applyMatrix4(g0.matrixWorld);
  }
  const box = new THREE.Box3().setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const k = kind === "lance"
    ? Math.min(1.5 / Math.max(sz.y, sz.z * 0.8), 2.15 / sz.x)
    : 1.45 / Math.max(sz.x, sz.y, sz.z * 0.8);
  obj.position.sub(c.multiplyScalar(k)); obj.scale.setScalar(k);
  const g = new THREE.Group(); g.add(obj); scene.add(g);
  if (kind === "lance" && flesh) {
    // --slab i:f trims a stray second skewer: keep only |y| < f x skewer length
    const h = flesh * sz.x * k;
    const planes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), h), new THREE.Plane(new THREE.Vector3(0, 1, 0), h)];
    obj.traverse((m) => { if (m.isMesh) [].concat(m.material).forEach((mt) => { mt.clippingPlanes = planes; }); });
  }
  if (kind === "clip") {
    // no usable halved model: cut the whole one in 3D and cap the cut with a flesh disc
    const target = new THREE.Vector3(0.55, 0.15, 0.82).normalize();
    g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), target);
    const plane = new THREE.Plane(target.clone().negate(), 0);
    obj.traverse((m) => { if (m.isMesh) [].concat(m.material).forEach((mt) => { mt.clippingPlanes = [plane]; }); });
    const tc = document.createElement("canvas"); tc.width = tc.height = 256;
    const x = tc.getContext("2d"), f = flesh;
    const gr = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, f[0]); gr.addColorStop(0.55, f[1]); gr.addColorStop(0.86, f[2]); gr.addColorStop(0.93, f[3]); gr.addColorStop(1, f[3]);
    x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    x.fillStyle = f[4];
    for (let s2 = 0; s2 < 14; s2++) { const a2 = s2 * 2.4, r2 = 30 + (s2 % 3) * 14; x.beginPath(); x.ellipse(128 + Math.cos(a2) * r2, 128 + Math.sin(a2) * r2, 4, 2.5, a2, 0, 7); x.fill(); }
    const tex = new THREE.CanvasTexture(tc); tex.colorSpace = THREE.SRGBColorSpace;
    const cap = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3 }));
    cap.rotation.y = Math.PI / 2; cap.scale.set(sz.z * k * 0.49, sz.y * k * 0.49, 1);
    g.add(cap);
  }
  const floorY = -sz.y * k / 2;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.28 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = floorY - 0.001; floor.receiveShadow = true;
  scene.add(floor);
  renderer.render(scene, cam);
  // bright, juicy look for the board: boost saturation and contrast a little
  const cv = document.createElement("canvas"); cv.width = cv.height = S;
  const cx = cv.getContext("2d"); cx.filter = "saturate(1.45) contrast(1.1) brightness(1.04)";
  cx.drawImage(renderer.domElement, 0, 0);
  return cv.toDataURL("image/png");
};
window.ready = true;
</script></body></html>`;

const threeDir = path.dirname(require.resolve("three"));
const threeRoot = path.resolve(threeDir, "..");
const types = { ".js": "text/javascript", ".glb": "model/gltf-binary", ".html": "text/html" };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split("?")[0]);
  let file;
  if (u === "/") return res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  if (u.startsWith("/three/")) file = path.join(threeRoot, u.slice(7));
  else if (u.startsWith("/models/")) file = path.join(dir, path.basename(u));
  if (!file || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  page.on("pageerror", (e) => console.error("page:", e.message));
  page.on("console", (m) => console.log("  ", m.text()));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.ready === true);
  const made = [];
  const save = (name, dataUrl) => {
    fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(dataUrl.split(",")[1], "base64"));
    made.push(name);
    console.log("wrote", name);
  };
  for (let i = 0; i < 5; i++) {
    if (fs.existsSync(path.join(dir, `whole_${i}.glb`)))
      save(`gem_${i}`, await page.evaluate((u) => window.renderModel(u, "whole"), `/models/whole_${i}.glb`));
    for (const sp of ["lance", "vortex"])
      if (fs.existsSync(path.join(dir, `${sp}_${i}.glb`)))
        save(`${sp}_${i}`, await page.evaluate(([u, k, f]) => window.renderModel(u, k, f), [`/models/${sp}_${i}.glb`, sp === "lance" ? "lance" : "whole", sp === "lance" ? SLAB[i] : undefined]));
    const clip = CLIP[i] && fs.existsSync(path.join(dir, `whole_${i}.glb`));
    if (clip || fs.existsSync(path.join(dir, `half_${i}.glb`))) {
      const png = clip
        ? await page.evaluate(([u, f]) => window.renderModel(u, "clip", f), [`/models/whole_${i}.glb`, CLIP[i]])
        : await page.evaluate((u) => window.renderModel(u, "half"), `/models/half_${i}.glb`);
      save(`half_l_${i}`, png);
      const mirrored = await page.evaluate(async (src) => {
        const img = new Image(); img.src = src; await img.decode();
        const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height;
        const cx = cv.getContext("2d"); cx.translate(img.width, 0); cx.scale(-1, 1); cx.drawImage(img, 0, 0);
        return cv.toDataURL("image/png");
      }, png);
      save(`half_r_${i}`, mirrored);
    }
  }
  await browser.close();
  server.close();
  const ts = path.join(root, "src", "game", "fruitSprites.ts");
  const src = fs.readFileSync(ts, "utf8")
    .replace(/FRUIT_SPRITE_SIZE = \d+/, `FRUIT_SPRITE_SIZE = ${size}`)
    .replace(/FRUIT_SPRITES: string\[\] = \[[^\]]*\]/, `FRUIT_SPRITES: string[] = ${JSON.stringify(made)}`);
  fs.writeFileSync(ts, src);
  console.log(`${made.length} sprites -> public/fruits, fruitSprites.ts updated`);
})();
