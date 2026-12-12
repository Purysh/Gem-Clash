/*
 * Generates the 10 fruit models (5 whole + 5 halved) with the Tripo3D API.
 * Key comes from the environment only: TRIPO_API_KEY=... node scripts/tripo-fruits.cjs <out-dir> [--balance] [--only whole_0,half_0] [--set specials]
 * Never commit the key. Output: <out-dir>/whole_<i>.glb, half_<i>.glb (fed to render-fruits.cjs).
 */
const fs = require("fs");
const path = require("path");
const API = "https://api.tripo3d.ai/v2/openapi";
const KEY = process.env.TRIPO_API_KEY;
if (!KEY) throw new Error("TRIPO_API_KEY is not set");
const out = path.resolve(process.argv[2] || "models");
fs.mkdirSync(out, { recursive: true });

const STYLE = "single realistic fruit, photorealistic PBR textures, glossy fresh skin, studio product shot, centred, no plate, no background";
const FRUITS = [
  ["a ripe glossy red apple with a short stem and one small green leaf", "a red apple cut vertically in half, juicy pale cream flesh with seeds and core visible on the flat cut face"],
  ["a single large plump blueberry, dusty deep blue skin with crown-shaped calyx on top", "a large blueberry cut in half, juicy translucent green-purple flesh visible on the flat cut face"],
  ["a bright yellow lemon with textured glossy peel", "a lemon cut in half across, juicy yellow segments and white pith ring on the flat cut face"],
  ["a small round watermelon with striped dark and light green rind", "a round watermelon cut in half, bright red juicy flesh with black seeds and green rind ring on the flat cut face"],
  ["a ripe purple plum with a powdery bloom and short stem", "a purple plum cut in half, juicy golden-orange flesh with the stone on the flat cut face"],
];

// Special pieces: Lance = the fruit pierced by a skewer, Vortex = the fruit spiral-cut.
// Generated with --set specials -> lance_<i>.glb, vortex_<i>.glb
const SPECIALS = [
  ["a ripe glossy red apple pierced straight through the middle by a long thin wooden skewer sticking out on both sides, horizontal skewer", "a red apple spiral-cut into one continuous twisted spiral, red peel and pale juicy flesh on the spiral"],
  ["three large plump blueberries threaded in a row on a long thin wooden skewer, horizontal skewer", "a large blueberry with a juicy blue-purple spiral swirl carved around it, glossy"],
  ["a thick lemon wheel slice with peel and juicy yellow segments, pierced through the middle by a long thin wooden skewer sticking out on both sides, horizontal skewer", "a whole lemon with its peel cut into a long curling spiral twist unwinding around it"],
  ["a triangular watermelon slice with green rind, red juicy flesh and black seeds, pierced by a long thin wooden skewer sticking out on both sides, horizontal skewer", "a small round watermelon spiral-cut, alternating green rind and red flesh twisting in a spiral"],
  ["a ripe purple plum pierced straight through the middle by a long thin wooden skewer sticking out on both sides, horizontal skewer", "a purple plum spiral-cut into a twisted spiral, purple skin and golden-orange flesh"],
];

async function api(method, url, body) {
  const r = await fetch(API + url, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (j.code !== 0) throw new Error(`${method} ${url}: ${JSON.stringify(j)}`);
  return j.data;
}

async function generate(prompt, file) {
  if (fs.existsSync(file)) return console.log("skip", path.basename(file));
  const { task_id } = await api("POST", "/task", {
    type: "text_to_model", prompt: `${prompt}, ${STYLE}`, texture: true, pbr: true, texture_quality: "detailed",
  });
  console.log("task", path.basename(file), task_id);
  for (;;) {
    await new Promise((r) => setTimeout(r, 5000));
    const t = await api("GET", `/task/${task_id}`);
    if (t.status === "success") {
      const o = t.output || {};
      const url = o.pbr_model || o.model || o.base_model;
      const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
      fs.writeFileSync(file, buf);
      return console.log("saved", path.basename(file), buf.length, "bytes");
    }
    if (["failed", "cancelled", "banned", "expired", "unknown"].includes(t.status))
      throw new Error(`task ${task_id} ${t.status}`);
  }
}

(async () => {
  console.log("balance", await api("GET", "/user/balance"));
  if (process.argv.includes("--balance")) return;
  // --only whole_0,half_0 limits the batch (e.g. a trial run)
  const oi = process.argv.indexOf("--only");
  const only = oi > 0 ? process.argv[oi + 1].split(",") : null;
  const si = process.argv.indexOf("--set");
  const set = si > 0 && process.argv[si + 1] === "specials" ? SPECIALS : FRUITS;
  const names = set === SPECIALS ? ["lance", "vortex"] : ["whole", "half"];
  for (let i = 0; i < set.length; i++) {
    for (const k of [0, 1]) {
      const name = `${names[k]}_${i}`;
      if (only && !only.includes(name)) continue;
      await generate(set[i][k], path.join(out, `${name}.glb`));
    }
  }
  console.log("balance after", await api("GET", "/user/balance"));
})().catch((e) => { console.error(e.message); process.exit(1); });
