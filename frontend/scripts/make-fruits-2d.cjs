// 2D fruit art generator for GEM CLASH: writes PNG sprites (256 px) into frontend/public/fruits.
// NOTE 2026-12-12: board fruit gem_N / half_l_N / half_r_N now come from the owner-supplied 2.5D art (cut out, see docs/PROGRESS.md); running this script overwrites them.
// node scripts/make-fruits-2d.cjs public/fruits [--sheet /tmp/sheet.png]   (FRUIT_SET=E|A|B|C|D|old, default E)
const { chromium } = require("playwright");
const { BODIES, CLIPS } = require("./fruit-shapes-2d.cjs");
const fs = require("fs");
const OUT = process.argv[2];
const INK = "#2b0f45";
const SW = 7; // outline width (viewBox 192)

// ---------- palette per fruit: body gradient (light, mid, dark), flesh, seed
const F = [
  { name: "apple", g: ["#ff8a7a", "#f2243a", "#a30a2c"], flesh: "#fff3cf", fleshEdge: "#ffe08a", seed: "#5a2a10" },
  { name: "berry", g: ["#8ec5ff", "#2f74ff", "#16329e"], flesh: "#d9f0e2", fleshEdge: "#a8d8ff", seed: "#2f5bb8" },
  { name: "lemon", g: ["#fff8a8", "#ffd21a", "#e09000"], flesh: "#fff6b0", fleshEdge: "#ffe04a", seed: "#f3c400" },
  { name: "melon", g: ["#a6f07a", "#33b84a", "#126b2a"], flesh: "#ff4d63", fleshEdge: "#ffffff", seed: "#2b1a1a" },
  { name: "plum", g: ["#f0a8ff", "#b23cf0", "#5b138f"], flesh: "#ffcf5a", fleshEdge: "#ffe9a8", seed: "#8a4a12" },
];

// fruit sets for slots 2 (yellow), 3 (green), 4 (purple); apple and blueberry stay
const EXTRA = {
  banana: { g: ["#fff6a0", "#ffd83a", "#f0a800"], flesh: "#fff3c8", fleshEdge: "#ffe9a0" },
  banana3: { g: ["#fff6a0", "#ffd83a", "#f0a800"], flesh: "#fff3c8", fleshEdge: "#ffe9a0" },
  lemon2: { g: ["#fffde0", "#ffe640", "#f5b800"], flesh: "#fff6b0", fleshEdge: "#ffe04a" },
  pineapple: { g: ["#ffe08a", "#ffa21a", "#c85a00"], flesh: "#fff0a0", fleshEdge: "#ffd84a" },
  grapes: { g: ["#f0b8ff", "#a63ae8", "#4c0f86"], flesh: "#e4f7c4", fleshEdge: "#c9ec9a" },
  plum2: { g: ["#e7a6ff", "#8e2fd8", "#3a0a6e"], flesh: "#ffcf5a", fleshEdge: "#ffe9a8" },
  melon2: { g: ["#b8ff8a", "#3fc457", "#137a2e"], flesh: "#ff4d63", fleshEdge: "#ffffff" },
  kiwi: { g: ["#c9ff6e", "#62d02a", "#2a8a16"], flesh: "#a8e05a", fleshEdge: "#d8ff9a" },
  pear: { g: ["#e6ff8a", "#7bd43a", "#2f8a1e"], flesh: "#fbf6d8", fleshEdge: "#eef5b0" },
};
const SETS = {
  E: ["apple", "pineapple", "banana3", "melon2", "plum2"], // user's pick 2026-12-12: apple, pineapple, banana, watermelon, plum
  A: ["apple", "berry", "banana", "melon", "grapes"], B: ["apple", "berry", "banana3", "kiwi", "grapes"],
  C: ["apple", "berry", "lemon2", "melon2", "plum2"], D: ["apple", "berry", "pineapple", "pear", "grapes"], old: ["apple", "berry", "lemon", "melon", "plum"],
};
const CUT_STRIP = new Set(["apple", "berry", "lemon", "melon", "plum", "lemon2", "plum2", "melon2", "kiwi", "pear", "pineapple"]);
const SET = SETS[process.env.FRUIT_SET || "E"];
SET.forEach((name, k) => { if (EXTRA[name]) F[k] = { name, ...EXTRA[name] }; });

const grad = (id, [a, b, c], cx = "36%", cy = "30%") =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="75%"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></radialGradient>`;
const shine = (x, y, rx, ry, rot = -30, o = 0.85) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${x} ${y})" fill="#fff" opacity="${o}"/>`;
const leaf = (x, y, rot = 0, s = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M0 0 C10 -20 38 -24 50 -14 C40 4 16 10 0 0Z" fill="url(#leafG)" stroke="${INK}" stroke-width="${SW * 0.8}" stroke-linejoin="round"/><path d="M6 -2 C18 -10 30 -13 42 -13" stroke="#1d7a2e" stroke-width="3" fill="none" stroke-linecap="round"/></g>`;
const COMMON = `<linearGradient id="leafG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9cff6a"/><stop offset="1" stop-color="#22a447"/></linearGradient>`;

// body outlines (centred in 192x192, a little room for the board's bounce)
const SHAPES = {
  apple: "M96 58 C80 44 40 44 36 86 C32 128 62 166 84 164 C90 163 92 160 96 160 C100 160 102 163 108 164 C130 166 160 128 156 86 C152 44 112 44 96 58 Z",
  berry: "M96 42 C132 42 158 70 158 104 C158 140 130 166 96 166 C62 166 34 140 34 104 C34 70 60 42 96 42 Z",
  lemon: "M22 112 C18 104 24 96 34 92 C44 64 78 46 112 48 C140 50 160 62 168 78 C178 80 184 88 178 98 C182 128 152 156 112 160 C78 164 44 152 34 126 C26 124 22 118 22 112 Z",
  melon: "M96 40 C142 40 170 74 170 106 C170 140 140 168 96 168 C52 168 22 140 22 106 C22 74 50 40 96 40 Z",
  plum: "M98 44 C138 42 162 78 160 114 C158 146 132 168 96 168 C60 168 34 146 32 114 C30 80 56 46 98 44 Z",
};

function fruitBody(i, id = `b${i}`) {
  const f = F[i];
  if (BODIES[f.name]) return `<defs>${COMMON}<clipPath id="clip${id}">${CLIPS[f.name]}</clipPath></defs>${BODIES[f.name]()}`;
  const p = SHAPES[f.name];
  let deco = "";
  if (f.name === "apple") deco = `<path d="M96 64 C96 52 99 42 106 32" stroke="#6b3a12" stroke-width="8" fill="none" stroke-linecap="round"/>${leaf(104, 42, -20, 0.95)}` + shine(66, 88, 13, 24, -25) + shine(76, 64, 5, 5, 0, 0.9);
  if (f.name === "berry") deco = `<path d="M96 42 l7 14 l15 -3 l-9 12 l9 12 l-15 -3 l-7 14 l-7 -14 l-15 3 l9 -12 l-9 -12 l15 3 z" transform="translate(0 -6) scale(1)" fill="#1b2f86" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><circle cx="96" cy="62" r="6" fill="#0e1d5c"/>` + shine(66, 96, 12, 22, -30) + shine(74, 72, 5, 5, 0, .9) + `<circle cx="126" cy="132" r="4" fill="#fff" opacity=".35"/><circle cx="112" cy="146" r="3" fill="#fff" opacity=".3"/>`;
  if (f.name === "lemon") deco = [[70, 90], [100, 76], [130, 88], [88, 120], [120, 124], [146, 108], [60, 124]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#e8a400" opacity=".45"/>`).join("") + leaf(110, 50, -35, 0.8) + shine(62, 98, 10, 24, -60) + shine(84, 72, 5, 5, 0, .9);
  if (f.name === "melon") {
    const stripes = [-56, -30, -6, 18, 42].map((dx, k) => `<path d="M${96 + dx * 0.55} 44 C${96 + dx * 1.25} 70 ${96 + dx * 0.95} 82 ${96 + dx * 1.3} 104 C${96 + dx * 1.0} 126 ${96 + dx * 1.3} 140 ${96 + dx * 0.6} 166" stroke="#0f5a22" stroke-width="${k % 2 ? 9 : 11}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
    deco = `<g clip-path="url(#clip${id})">${stripes}</g><path d="M96 40 C95 32 98 26 104 22" stroke="#6b3a12" stroke-width="7" fill="none" stroke-linecap="round"/>` + shine(60, 88, 11, 24, -25, .7) + shine(70, 66, 5, 5, 0, .85);
  }
  if (f.name === "plum") deco = `<path d="M98 48 C86 74 84 120 96 162" stroke="#7a1fb0" stroke-width="6" fill="none" stroke-linecap="round" opacity=".8"/><path d="M98 46 C97 36 100 30 106 26" stroke="#6b3a12" stroke-width="7" fill="none" stroke-linecap="round"/>${leaf(104, 34, -10, 0.7)}` + shine(64, 96, 11, 24, -25) + shine(72, 72, 5, 5, 0, .9);
  return `<defs>${COMMON}${grad(`g${id}`, f.g)}<clipPath id="clip${id}"><path d="${p}"/></clipPath>
    <radialGradient id="rim${id}" cx="70%" cy="80%" r="60%"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></radialGradient></defs>
    <path d="${p}" fill="url(#g${id})"/><path d="${p}" fill="url(#rim${id})"/>
    ${deco}
    <path d="${p}" fill="none" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>`;
}

// a cut half: the left or right half of the fruit, with its flesh showing on the cut
function half(i, side) {
  const f = F[i];
  // a bunch of bananas breaks apart into one banana and the other two, peeled ends showing
  if (f.name === "banana3") return `<defs>${COMMON}</defs><g transform="translate(${side < 0 ? -6 : 4} 0)">${BODIES.banana3(side < 0 ? [1, 2] : [0])}</g>`;
  const id = `h${i}${side}`;
  const clipX = side < 0 ? "0 0 96 192" : "96 0 96 192";
  const [x, y, w, h] = clipX.split(" ").map(Number);
  const cutCx = 96;
  let seeds = "";
  if (f.name === "apple") seeds = `<path d="M90 96 q6 -8 12 0 q-6 8 -12 0z" fill="${f.seed}"/><path d="M90 118 q6 -8 12 0 q-6 8 -12 0z" fill="${f.seed}"/>`;
  if (f.name === "melon") seeds = [88, 110, 132].map((yy) => `<ellipse cx="${96 + (yy % 2 ? 4 : -4)}" cy="${yy}" rx="3" ry="5" fill="${f.seed}"/>`).join("");
  if (f.name === "plum") seeds = `<ellipse cx="96" cy="108" rx="9" ry="16" fill="${f.seed}" stroke="${INK}" stroke-width="3"/>`;
  if (f.name === "lemon") seeds = [0, 60, 120].map((a) => `<line x1="96" y1="104" x2="${96 + 11 * Math.sin(a * Math.PI / 180)}" y2="${104 - 40 * Math.cos(a * Math.PI / 180)}" stroke="${f.fleshEdge}" stroke-width="3"/>`).join("");
  if (f.name === "berry") seeds = `<circle cx="96" cy="104" r="6" fill="${f.seed}" opacity=".5"/>`;
  if (f.name === "grapes") seeds = [74, 128].map((yy) => `<ellipse cx="96" cy="${yy}" rx="7" ry="15" fill="${f.fleshEdge}" stroke="${INK}" stroke-width="3"/><ellipse cx="96" cy="${yy}" rx="2.4" ry="4.5" fill="#8a5a1c"/>`).join("");
  if (f.name === "kiwi") seeds = [86, 104, 122].map((yy) => `<ellipse cx="96" cy="${yy}" rx="2.5" ry="4.5" fill="#1a1208"/>`).join("");
  return `<g transform="translate(${side < 0 ? 0 : 0} 0)"><defs><clipPath id="c${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath></defs>
    <g clip-path="url(#c${id})">${fruitBody(i, id)}</g>
    ${CUT_STRIP.has(f.name) ? `<g clip-path="url(#clip${id})"><ellipse cx="${cutCx}" cy="105" rx="13" ry="70" fill="${f.fleshEdge}"/><ellipse cx="${cutCx}" cy="105" rx="9" ry="66" fill="${f.flesh}"/>${seeds}</g>` : seeds}
    <path d="M96 30 L96 176" stroke="${INK}" stroke-width="0"/></g>`;
}

// bold double arrow: lance overlay (horizontal; the board rotates it for columns)
function arrow() {
  return `<defs><linearGradient id="ar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#bff1ff"/></linearGradient>
  <filter id="gl" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="5"/></filter></defs>
  <path d="M6 96 L40 66 L40 84 L152 84 L152 66 L186 96 L152 126 L152 108 L40 108 L40 126 Z" fill="#7fe3ff" filter="url(#gl)" opacity=".9"/>
  <path d="M6 96 L40 66 L40 84 L152 84 L152 66 L186 96 L152 126 L152 108 L40 108 L40 126 Z" fill="url(#ar)" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
  <path d="M46 90 L146 90" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".9"/>`;
}

// the lance as a single sprite (fruit + arrow) for UI pictures
function lance(i) {
  return `<g transform="translate(19 14) scale(.8)">${fruitBody(i, `l${i}`)}</g><g transform="translate(0 6)">${arrow()}</g>`;
}

// bomb in the fruit's colour, mini fruit on its face, fuse with a spark
function bomb(i) {
  const f = F[i];
  return `<defs>${grad(`bg${i}`, f.g, "34%", "30%")}<radialGradient id="sp${i}"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#fff38a"/><stop offset="1" stop-color="#ff7a1a" stop-opacity="0"/></radialGradient></defs>
  <path d="M128 52 C138 34 154 30 166 36" stroke="#6b3a12" stroke-width="7" fill="none" stroke-linecap="round"/>
  <path d="M128 52 C138 34 154 30 166 36" stroke="#c98a4a" stroke-width="3" fill="none" stroke-linecap="round" stroke-dasharray="4 5"/>
  <rect x="106" y="44" width="34" height="26" rx="6" transform="rotate(35 123 57)" fill="#5a5a74" stroke="${INK}" stroke-width="6"/>
  <circle cx="92" cy="110" r="62" fill="url(#bg${i})" stroke="${INK}" stroke-width="${SW}"/>
  <circle cx="92" cy="110" r="62" fill="none" stroke="#fff" stroke-width="4" opacity=".25" transform="translate(-3 -3)"/>
  <g transform="translate(58 78) scale(.36)">${fruitBody(i, `bm${i}`)}</g>
  <circle cx="92" cy="114" r="34" fill="none" stroke="#fff" stroke-width="5" opacity=".75"/>
  ${shine(58, 84, 10, 20, -35, .8)}
  <circle cx="168" cy="34" r="22" fill="url(#sp${i})"/>
  <path d="M168 18 L172 30 L184 34 L172 38 L168 50 L164 38 L152 34 L164 30Z" fill="#fff" stroke="#ffb02e" stroke-width="2"/>`;
}

// rainbow core: five fruit-coloured segments, glossy dome, white star
function core() {
  const segs = F.map((f, k) => {
    const a0 = (k / 5) * Math.PI * 2 - Math.PI / 2, a1 = a0 + (Math.PI * 2) / 5;
    const R = 66, cx = 96, cy = 100;
    return `<path d="M${cx} ${cy} L${cx + R * Math.cos(a0)} ${cy + R * Math.sin(a0)} A${R} ${R} 0 0 1 ${cx + R * Math.cos(a1)} ${cy + R * Math.sin(a1)} Z" fill="${f.g[1]}"/>`;
  }).join("");
  return `<defs><radialGradient id="dome" cx="38%" cy="30%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".45" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></radialGradient>
  <radialGradient id="halo"><stop offset=".7" stop-color="#fff6a8" stop-opacity=".9"/><stop offset="1" stop-color="#ff8ad8" stop-opacity="0"/></radialGradient><radialGradient id="cstar"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#fff8c0"/><stop offset="1" stop-color="#ffd23a"/></radialGradient></defs>
  <circle cx="96" cy="100" r="84" fill="url(#halo)"/>
  ${[0, 1, 2, 3, 4, 5].map((k) => { const a = k * Math.PI / 3 + 0.3, x = 96 + 80 * Math.cos(a), y = 100 + 80 * Math.sin(a); return `<path d="M${x} ${y - 9} L${x + 3} ${y - 3} L${x + 9} ${y} L${x + 3} ${y + 3} L${x} ${y + 9} L${x - 3} ${y + 3} L${x - 9} ${y} L${x - 3} ${y - 3}Z" fill="#fff"/>`; }).join("")}
  ${segs}<circle cx="96" cy="100" r="66" fill="url(#dome)"/>
  <circle cx="96" cy="100" r="54" fill="none" stroke="#fff" stroke-width="3" opacity=".55"/>
  <circle cx="96" cy="100" r="66" fill="none" stroke="${INK}" stroke-width="${SW}"/>
  <path d="M96 58 L106 90 L138 100 L106 110 L96 142 L86 110 L54 100 L86 90Z" fill="url(#cstar)" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
  ${shine(66, 72, 9, 16, -40, .9)}`;
}

const sprites = {};
F.forEach((_, i) => {
  sprites[`gem_${i}`] = fruitBody(i);
  sprites[`half_l_${i}`] = half(i, -1);
  sprites[`half_r_${i}`] = half(i, 1);
  sprites[`lance_${i}`] = lance(i);
  sprites[`vortex_${i}`] = bomb(i);
});
sprites.arrow = arrow();
sprites.core = core();

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const html = Object.entries(sprites).map(([k, s]) => `<svg id="${k}" width="256" height="256" viewBox="0 0 192 192" xmlns="http://www.w3.org/2000/svg">${s}</svg>`).join("");
  await p.setContent(`<html><body style="margin:0;background:transparent;display:flex;flex-wrap:wrap">${html}</body></html>`);
  for (const k of Object.keys(sprites)) await p.locator(`#${k}`).screenshot({ path: `${OUT}/${k}.png`, omitBackground: true });
  const sheet = process.argv.indexOf("--sheet");
  if (sheet > 0) {
    await p.setContent(`<html><body style="margin:0;background:#2b1a6e;display:flex;flex-wrap:wrap;width:1300px">${html}</body></html>`);
    await p.screenshot({ path: process.argv[sheet + 1], fullPage: true });
  }
  await b.close();
})();
