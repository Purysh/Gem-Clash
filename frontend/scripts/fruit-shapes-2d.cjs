// Extra 2D fruit bodies for GEM CLASH (viewBox 192). Each returns SVG markup; CLIPS gives the silhouette for cut halves.
const INK = "#2b0f45", SW = 7;
const grad = (id, [a, b, c], cx = "36%", cy = "30%", r = "75%") =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}"><stop offset="0" stop-color="${a}"/><stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></radialGradient>`;
const shine = (x, y, rx, ry, rot = -30, o = 0.85) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${x} ${y})" fill="#fff" opacity="${o}"/>`;
const leaf = (x, y, rot = 0, s = 1) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M0 0 C10 -20 38 -24 50 -14 C40 4 16 10 0 0Z" fill="url(#leafG)" stroke="${INK}" stroke-width="${SW * 0.8}" stroke-linejoin="round"/><path d="M6 -2 C18 -10 30 -13 42 -13" stroke="#1d7a2e" stroke-width="3" fill="none" stroke-linecap="round"/></g>`;
const COMMON = `<linearGradient id="leafG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9cff6a"/><stop offset="1" stop-color="#22a447"/></linearGradient>`;
const outl = (p) => `<path d="${p}" fill="none" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>`;
const rim = (id) => `<radialGradient id="${id}" cx="70%" cy="80%" r="60%"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></radialGradient>`;

const O = {};
// ---------- YELLOW
O.banana = () => {
  const p = "M152 38 C176 96 150 160 82 172 C56 176 30 170 28 156 C27 146 40 142 56 138 C100 126 120 96 118 50 C117 34 146 26 152 38 Z";
  return `<defs>${COMMON}<linearGradient id="bn" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6a0"/><stop offset=".45" stop-color="#ffd83a"/><stop offset="1" stop-color="#f0a800"/></linearGradient></defs>
  <path d="${p}" fill="url(#bn)"/>
  <path d="M156 48 C168 100 144 156 84 166" stroke="#d98e00" stroke-width="8" fill="none" stroke-linecap="round" opacity=".5"/>
  <path d="M136 52 C138 102 116 136 62 154" stroke="#fffbd8" stroke-width="9" fill="none" stroke-linecap="round" opacity=".85"/>
  <path d="M134 34 L130 14 C130 9 144 7 147 12 L150 32" fill="#8a5a1c" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
  <ellipse cx="31" cy="156" rx="6" ry="6" fill="#5a3410"/>
  ${outl(p)}`;
};
O.banana3 = (only) => {
  const p = "M150 40 C168 92 146 150 84 166 C62 171 40 168 36 158 C33 150 44 146 58 144 C106 134 128 98 126 52 C125 40 144 30 150 40 Z";
  const one = (r) => `<g transform="rotate(${r} 140 34)"><path d="${p}" fill="url(#bn3)"/><path d="M152 46 C164 96 140 148 84 160" stroke="#d98e00" stroke-width="6" fill="none" stroke-linecap="round" opacity=".5"/><path d="M132 56 C134 100 112 132 66 150" stroke="#fffbd8" stroke-width="7" fill="none" stroke-linecap="round" opacity=".85"/><ellipse cx="38" cy="157" rx="6" ry="5" fill="#5a3410"/>${outl(p)}</g>`;
  return `<defs><linearGradient id="bn3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6a0"/><stop offset=".45" stop-color="#ffd83a"/><stop offset="1" stop-color="#f0a800"/></linearGradient></defs>
  <g transform="translate(14 8) scale(.86)">${[-26, -8, 10].filter((_, k) => !only || only.includes(k)).map(one).join("")}</g>
  ${!only || only.includes(2) ? `<path d="M128 44 L134 20 C135 14 150 14 150 20 L146 46 Z" fill="#8a5a1c" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>` : ""}`;
};
O.lemon2 = () => {
  const p = "M30 120 C22 112 26 102 36 100 C44 70 80 50 114 54 C144 58 160 72 164 84 C174 84 178 94 170 102 C170 136 140 158 104 158 C72 158 46 146 38 128 C34 128 32 124 30 120 Z";
  return `<defs>${COMMON}${grad("lm", ["#fffde0", "#ffe640", "#f5b800"], "38%", "32%")}<clipPath id="lmc"><path d="${p}"/></clipPath><linearGradient id="lmsh" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="#e09a00" stop-opacity="0"/><stop offset="1" stop-color="#e09a00" stop-opacity=".45"/></linearGradient></defs>
  <g transform="rotate(-18 96 104)"><path d="${p}" fill="url(#lm)"/><path d="${p}" fill="url(#lmsh)"/>
  <g clip-path="url(#lmc)" opacity=".35">${[[64, 92], [90, 76], [120, 80], [146, 96], [76, 124], [108, 116], [136, 130], [100, 142], [56, 112]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#e0a000"/>`).join("")}</g>
  ${shine(70, 88, 9, 26, -70, .9)}${shine(98, 72, 5, 4, 0, .9)}${outl(p)}</g>${leaf(112, 52, -40, .85)}`;
};
O.pineapple = () => {
  const p = "M96 66 C138 66 156 98 154 128 C152 158 128 176 96 176 C64 176 40 158 38 128 C36 98 54 66 96 66 Z";
  const cross = []; for (let k = -6; k <= 6; k++) { cross.push(`<line x1="${96 + k * 18 - 80}" y1="60" x2="${96 + k * 18 + 80}" y2="190" stroke="#b86a00" stroke-width="3.5" opacity=".55"/>`, `<line x1="${96 + k * 18 + 80}" y1="60" x2="${96 + k * 18 - 80}" y2="190" stroke="#b86a00" stroke-width="3.5" opacity=".55"/>`); }
  const dots = []; for (let r = 0; r < 7; r++) for (let c = -4; c <= 4; c++) dots.push(`<circle cx="${96 + c * 18 + (r % 2) * 9}" cy="${80 + r * 14}" r="2.4" fill="#7a3d00" opacity=".6"/>`);
  const crownLeaf = (rot, len, w) => `<path d="M96 76 C${96 - w} ${76 - len * .5} ${96 - w * .3} ${76 - len} 96 ${76 - len - 6} C${96 + w * .3} ${76 - len} ${96 + w} ${76 - len * .5} 96 76Z" transform="rotate(${rot} 96 76)" fill="url(#leafG)" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`;
  return `<defs>${COMMON}${grad("pn", ["#fff1a0", "#ffc21a", "#d97a00"])}<clipPath id="pnc"><path d="${p}"/></clipPath>${rim("pnr")}</defs>
  ${crownLeaf(-48, 40, 12)}${crownLeaf(48, 40, 12)}${crownLeaf(-24, 56, 12)}${crownLeaf(24, 56, 12)}${crownLeaf(0, 64, 13)}
  <path d="${p}" fill="url(#pn)"/><g clip-path="url(#pnc)">${cross.join("")}${dots.join("")}</g><path d="${p}" fill="url(#pnr)"/>
  ${shine(66, 108, 9, 20, -25, .75)}${outl(p)}`;
};
// ---------- PURPLE
O.grapes = () => {
  const pts = [[66, 74], [96, 70], [126, 74], [52, 102], [82, 100], [112, 100], [140, 102], [66, 128], [96, 128], [126, 128], [82, 154], [110, 154]];
  const order = pts.slice().sort((a, b) => a[1] - b[1]);
  const g = order.map(([x, y], k) => `<circle cx="${x}" cy="${y}" r="17" fill="url(#gr)" stroke="${INK}" stroke-width="5"/>${shine(x - 6, y - 6, 3.5, 6, -35, .9)}`).join("");
  return `<defs>${COMMON}${grad("gr", ["#f0b8ff", "#a63ae8", "#4c0f86"], "34%", "30%", "80%")}</defs>
  <path d="M96 56 C96 44 100 36 108 30" stroke="#6b3a12" stroke-width="7" fill="none" stroke-linecap="round"/>${leaf(104, 40, -25, .9)}
  ${g}`;
};
O.plum2 = () => {
  const p = "M100 48 C142 50 162 86 156 122 C150 154 124 170 94 168 C60 166 36 142 38 108 C40 74 64 46 100 48 Z";
  return `<defs>${COMMON}${grad("pl", ["#e7a6ff", "#8e2fd8", "#3a0a6e"], "34%", "28%")}<radialGradient id="bloom" cx="60%" cy="65%" r="60%"><stop offset="0" stop-color="#d9c4ff" stop-opacity=".0"/><stop offset=".7" stop-color="#d9c4ff" stop-opacity=".18"/><stop offset="1" stop-color="#d9c4ff" stop-opacity=".35"/></radialGradient></defs>
  <g transform="rotate(12 96 108)"><path d="${p}" fill="url(#pl)"/><path d="${p}" fill="url(#bloom)"/>
  <path d="M102 52 C120 80 122 128 104 164" stroke="#5a1696" stroke-width="5" fill="none" stroke-linecap="round" opacity=".75"/>
  ${shine(64, 96, 10, 24, -20)}${shine(74, 72, 5, 5, 0, .9)}${outl(p)}</g>
  <path d="M104 52 C103 40 106 32 112 26" stroke="#6b3a12" stroke-width="7" fill="none" stroke-linecap="round"/>${leaf(110, 36, -15, .75)}`;
};
// ---------- GREEN
O.melon2 = () => {
  const p = "M96 38 C144 38 172 72 172 106 C172 142 142 170 96 170 C50 170 20 142 20 106 C20 72 48 38 96 38 Z";
  const zig = (dx) => { let d = `M${96 + dx * .5} 40`; for (let y = 48; y <= 166; y += 12) { const w = Math.sin((y - 38) / 132 * Math.PI); d += ` L${96 + dx * w * 1.15 + ((y / 12) % 2 ? 6 : -6)} ${y}`; } return `<path d="${d}" stroke="#0e5a22" stroke-width="9" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`; };
  return `<defs>${COMMON}${grad("ml", ["#b8ff8a", "#3fc457", "#137a2e"], "36%", "30%")}<clipPath id="mlc"><path d="${p}"/></clipPath>${rim("mlr")}</defs>
  <path d="${p}" fill="url(#ml)"/><g clip-path="url(#mlc)">${[-64, -32, 0, 32, 64].map(zig).join("")}</g><path d="${p}" fill="url(#mlr)"/>
  <path d="M96 40 C95 32 98 26 104 22" stroke="#6b3a12" stroke-width="7" fill="none" stroke-linecap="round"/>
  ${shine(56, 86, 11, 24, -25, .7)}${shine(68, 64, 5, 5, 0, .85)}${outl(p)}`;
};
O.kiwi = () => {
  const seeds = []; for (let k = 0; k < 18; k++) { const a = k / 18 * Math.PI * 2; seeds.push(`<ellipse cx="${96 + 34 * Math.cos(a)}" cy="${104 + 34 * Math.sin(a)}" rx="2.6" ry="5" transform="rotate(${a * 180 / Math.PI + 90} ${96 + 34 * Math.cos(a)} ${104 + 34 * Math.sin(a)})" fill="#1a1208"/>`); }
  const rays = []; for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; rays.push(`<line x1="${96 + 18 * Math.cos(a)}" y1="${104 + 18 * Math.sin(a)}" x2="${96 + 52 * Math.cos(a)}" y2="${104 + 52 * Math.sin(a)}" stroke="#d8ff9a" stroke-width="2" opacity=".55"/>`); }
  return `<defs>${grad("kw", ["#c9ff6e", "#62d02a", "#2a8a16"], "50%", "50%", "60%")}<radialGradient id="kc"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#f2ffd0"/></radialGradient></defs>
  <ellipse cx="96" cy="104" rx="74" ry="68" fill="#8a5a2a" stroke="${INK}" stroke-width="${SW}"/>
  <ellipse cx="96" cy="104" rx="64" ry="58" fill="url(#kw)"/>${rays.join("")}${seeds.join("")}
  <ellipse cx="96" cy="104" rx="18" ry="14" fill="url(#kc)"/>${shine(58, 76, 8, 16, -40, .55)}`;
};
O.pear = () => {
  const p = "M96 42 C112 42 116 60 118 74 C120 88 150 100 152 132 C154 158 128 172 96 172 C64 172 38 158 40 132 C42 100 72 88 74 74 C76 60 80 42 96 42 Z";
  return `<defs>${COMMON}${grad("pr", ["#e6ff8a", "#7bd43a", "#2f8a1e"], "38%", "40%")}${rim("prr")}</defs>
  <path d="${p}" fill="url(#pr)"/><path d="${p}" fill="url(#prr)"/>
  ${[[70, 130], [120, 118], [104, 150], [82, 104], [132, 142]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="#2f7a12" opacity=".5"/>`).join("")}
  <path d="M96 46 C96 34 100 26 108 20" stroke="#6b3a12" stroke-width="7" fill="none" stroke-linecap="round"/>${leaf(102, 32, -25, .8)}
  ${shine(64, 126, 10, 22, -20, .75)}${shine(84, 68, 4, 8, -10, .8)}${outl(p)}`;
};
// silhouettes used to clip the flesh of a cut half
const CLIPS = {
  banana3: '<path d="M150 52 C172 92 152 158 84 176 C50 182 22 170 40 150 C80 120 96 80 112 54 C120 40 140 36 150 52 Z"/>',
  kiwi: '<ellipse cx="96" cy="104" rx="64" ry="58"/>',
  grapes: '<path d="M52 66 L140 66 L160 102 L146 132 L124 172 L68 172 L44 132 L34 102 Z"/>',
  banana: '<path d="M152 38 C176 96 150 160 82 172 C56 176 30 170 28 156 C27 146 40 142 56 138 C100 126 120 96 118 50 C117 34 146 26 152 38 Z"/>',
  lemon2: '<ellipse cx="100" cy="104" rx="70" ry="52" transform="rotate(-18 96 104)"/>',
  plum2: '<ellipse cx="97" cy="108" rx="60" ry="60"/>',
  melon2: '<ellipse cx="96" cy="104" rx="76" ry="66"/>',
  pear: '<path d="M96 42 C112 42 116 60 118 74 C120 88 150 100 152 132 C154 158 128 172 96 172 C64 172 38 158 40 132 C42 100 72 88 74 74 C76 60 80 42 96 42 Z"/>',
  pineapple: '<path d="M96 66 C138 66 156 98 154 128 C152 158 128 176 96 176 C64 176 40 158 38 128 C36 98 54 66 96 66 Z"/>',
};
module.exports = { BODIES: O, CLIPS };
