// node scripts/fruit3d/render.cjs jobs.json   (run from frontend/)
// jobs.json: { "P": {...render params}, "jobs": [ { "name": "apple", "out": "/abs/file.png", "opt": { "spin": 0, "planes": [[-1,0,0,0]], "ry": -0.6 } } ] }
const fs = require("fs"), path = require("path"), http = require("http");
const { chromium } = require("playwright");
const root = path.join(__dirname, "..", ".."), threeRoot = path.join(root, "node_modules", "three");
const cfg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const PAGE = `<!doctype html><html><body style="margin:0;background:transparent">
<script>window.P=${JSON.stringify(cfg.P || {})}</script>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module" src="/page.js"></script></body></html>`;
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split("?")[0]);
  if (u === "/") return res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  const file = u === "/page.js" ? path.join(__dirname, "page.js") : u.startsWith("/three/") ? path.join(threeRoot, u.slice(7)) : null;
  if (!file || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": "text/javascript" }); fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const S = (cfg.P && cfg.P.size) || 512;
  const p = await b.newPage({ viewport: { width: S, height: S } });
  p.on("pageerror", (e) => console.error("page:", e.message));
  p.on("console", (m) => m.type() === "error" && console.error("console:", m.text()));
  await p.goto(`http://127.0.0.1:${server.address().port}/`);
  await p.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
  for (const j of cfg.jobs) {
    const d = await p.evaluate(([n, o]) => window.render(n, o), [j.name, j.opt || {}]);
    fs.mkdirSync(path.dirname(j.out), { recursive: true });
    fs.writeFileSync(j.out, Buffer.from(d.split(",")[1], "base64"));
  }
  await b.close(); server.close();
})();
