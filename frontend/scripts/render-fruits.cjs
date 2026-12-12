/*
 * Renders 3D fruit models (GLB, e.g. from Tripo3D) into transparent PNG sprites for the board.
 * Usage: node scripts/render-fruits.cjs <models-dir> [--size 192]
 *   <models-dir>/whole_<i>.glb  -> public/fruits/gem_<i>.png
 *   <models-dir>/half_<i>.glb   -> public/fruits/half_l_<i>.png + mirrored half_r_<i>.png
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
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
window.renderModel = async (url, kind) => {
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
  // halves: Tripo outputs vary; the cut face is assumed to point +Z (toward camera) after export
  const box = new THREE.Box3().setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const k = 1.45 / Math.max(sz.x, sz.y, sz.z * 0.8);
  obj.position.sub(c.multiplyScalar(k)); obj.scale.setScalar(k);
  const g = new THREE.Group(); g.add(obj); scene.add(g);
  const floorY = -sz.y * k / 2;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.28 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = floorY - 0.001; floor.receiveShadow = true;
  scene.add(floor);
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL("image/png");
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
    if (fs.existsSync(path.join(dir, `half_${i}.glb`))) {
      const png = await page.evaluate((u) => window.renderModel(u, "half"), `/models/half_${i}.glb`);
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
