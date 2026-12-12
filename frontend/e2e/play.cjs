// E2E: first launch -> tutorial -> home -> training match vs bot (real pointer input) -> result -> rematch -> forfeit.
// Usage: NODE_PATH=$(npm root -g) node e2e/play.cjs http://localhost:5173 /tmp/shots
const { chromium } = require("playwright");
const fs = require("fs");
const [, , base = "http://localhost:5173", out = "/tmp/shots"] = process.argv;
fs.mkdirSync(out, { recursive: true });

function validMoves(board) {
  const n = board.length, res = [];
  const col = (g, r, c) => (r >= 0 && r < n && c >= 0 && c < n && g[r][c] && g[r][c][0] >= 0 ? g[r][c][0] : -2);
  const matchAt = (g, r, c) => {
    const k = col(g, r, c); if (k < 0) return false;
    let h = 1, v = 1;
    for (let i = c - 1; col(g, r, i) === k; i--) h++;
    for (let i = c + 1; col(g, r, i) === k; i++) h++;
    for (let i = r - 1; col(g, i, c) === k; i--) v++;
    for (let i = r + 1; col(g, i, c) === k; i++) v++;
    return h >= 3 || v >= 3;
  };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) for (const [r2, c2] of [[r, c + 1], [r + 1, c]]) {
    if (r2 >= n || c2 >= n) continue;
    const pa = board[r][c], pb = board[r2][c2];
    let ok = (pa[1] && pb[1]) || pa[1] === "prism" || pb[1] === "prism";
    if (!ok) {
      const g = board.map((x) => x.slice()); g[r][c] = pb; g[r2][c2] = pa;
      ok = matchAt(g, r, c) || matchAt(g, r2, c2);
    }
    if (ok) res.push([[r, c], [r2, c2]]);
  }
  return res;
}

(async () => {
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: false });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !/telegram\.org|ERR_|net::/.test(m.text()) && errors.push(m.text()));
  await page.route(/telegram\.org/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
  const uid = 900000 + Math.floor(Math.random() * 99999);
  await page.goto(`${base}/?dev_user=${uid}`);
  await page.getByText("Одна арена на двох").waitFor();
  await page.screenshot({ path: `${out}/01_tutorial.png` });
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Далі" }).click();
  await page.screenshot({ path: `${out}/02_tutorial_heroes.png` });
  await page.getByRole("button", { name: "До арени!" }).click();
  await page.getByRole("button", { name: "Тренування з ботом" }).waitFor();
  await page.getByRole("button", { name: /Volt/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/03_home.png` });
  await page.getByRole("button", { name: "Налаштування" }).click();
  await page.getByText("Вібрація").waitFor();
  await page.screenshot({ path: `${out}/04_settings.png` });
  await page.getByRole("button", { name: "Закрити" }).click();
  await page.getByRole("radio", { name: "Легкий" }).click();
  await page.getByRole("button", { name: "Тренування з ботом" }).click();
  await page.locator(".board canvas").waitFor();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/05_match_start.png` });

  let myMoves = 0, abilities = 0, shot = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    if (await page.locator(".result-overlay").count()) break;
    const st = await page.evaluate(() => {
      const v = window.__maView, s = window.__maScene;
      return v && { board: v.state.board, me: v.you, turn: v.state.turn_player, fin: v.state.finished,
        busy: s ? s.isBusy : true, inter: s ? s.interactive : false, energy: v.players[v.you].energy, cost: v.state.ability_cost, used: v.state.ability_used };
    });
    if (!st || st.fin || st.turn !== st.me || st.busy || !st.inter) { await page.waitForTimeout(150); continue; }
    const abilityBtn = page.locator(".btn.ability.ready:not([disabled])");
    if (await abilityBtn.count()) {
      await abilityBtn.click(); abilities++;
      await page.waitForTimeout(1200);
      continue;
    }
    const moves = validMoves(st.board);
    const [[r1, c1], [r2, c2]] = moves[Math.floor(Math.random() * moves.length)];
    const box = await page.locator(".board canvas").boundingBox();
    const cell = box.width / 7;
    const p = (r, c) => [box.x + (c + 0.5) * cell, box.y + (r + 0.5) * cell];
    const [x1, y1] = p(r1, c1), [x2, y2] = p(r2, c2);
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 3 });
    await page.mouse.move(x2, y2, { steps: 3 });
    await page.mouse.up();
    myMoves++;
    if (!shot && myMoves === 2) { await page.waitForTimeout(250); await page.screenshot({ path: `${out}/06_match_cascade.png` }); shot = true; }
    await page.waitForTimeout(300);
  }
  await page.locator(".result-overlay").waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/07_result.png` });
  const resultText = await page.locator(".result-title").innerText();
  const rewards = await page.locator(".rewards").innerText();
  // rematch, then test reconnect (reload) and forfeit
  await page.getByRole("button", { name: "Реванш" }).click();
  await page.waitForFunction(() => !document.querySelector(".result-overlay") && document.querySelector(".board canvas"));
  await page.waitForTimeout(1000);
  await page.reload();
  await page.locator(".board canvas").waitFor({ timeout: 15000 }); // back in the same match after reload
  await page.screenshot({ path: `${out}/08_reconnected.png` });
  await page.getByRole("button", { name: "Здатися" }).click();
  await page.screenshot({ path: `${out}/09_forfeit_confirm.png` });
  await page.locator(".modal .btn.danger").click();
  await page.locator(".result-overlay").waitFor({ timeout: 10000 });
  const forfeitText = await page.locator(".result-overlay").innerText();
  await page.getByRole("button", { name: "На головну" }).click();
  await page.getByRole("button", { name: "Тренування з ботом" }).waitFor();
  const lvl = await page.locator(".wallet").innerText();
  await page.screenshot({ path: `${out}/10_home_after.png` });
  console.log(JSON.stringify({ myMoves, abilities, resultText, rewards, forfeit: forfeitText.includes("здачею"), wallet: lvl, errors }, null, 1));
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
