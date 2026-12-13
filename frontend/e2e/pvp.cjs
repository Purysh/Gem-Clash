// E2E: two real players. Ranked queue -> full match with swipes -> result -> rematch (friendly)
// -> forfeit -> friendly duel by invite code -> opponent goes offline.
// Usage: NODE_PATH=$(npm root -g) node e2e/pvp.cjs http://localhost:5173 /tmp/pvp
const { chromium } = require("playwright");
const fs = require("fs");
const { validMoves } = require("./moves.cjs");
const [, , base = "http://localhost:5173", out = "/tmp/pvp"] = process.argv;
fs.mkdirSync(out, { recursive: true });

async function player(browser, uid, errors) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${uid}: ${e}`));
  page.on("console", (m) => m.type() === "error" && !/telegram\.org|ERR_|net::/.test(m.text()) && errors.push(`${uid}: ${m.text()}`));
  await page.route(/telegram\.org/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
  await page.goto(`${base}/?dev_user=${uid}`);
  await page.locator(".ob-stage").waitFor({ timeout: 8000 });
  await page.getByRole("button", { name: "Пропустити" }).click();
  await page.getByRole("button", { name: /БІЙ!/ }).waitFor();
  return page;
}

async function moveIfMyTurn(page) {
  const st = await page.evaluate(() => {
    const v = window.__maView, s = window.__maScene;
    return v && { board: v.state.board, me: v.you, turn: v.state.turn_player, fin: v.state.finished,
      busy: s ? s.isBusy : true, inter: s ? s.interactive : false };
  });
  if (!st || st.fin || st.turn !== st.me || st.busy || !st.inter) return false;
  const moves = validMoves(st.board);
  const [[r1, c1], [r2, c2]] = moves[Math.floor(Math.random() * moves.length)];
  const box = await page.locator(".board canvas").boundingBox();
  const cell = box.width / 7;
  const p = (r, c) => [box.x + (c + 0.5) * cell, box.y + (r + 0.5) * cell];
  const [x1, y1] = p(r1, c1), [x2, y2] = p(r2, c2);
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 4 });
  await page.mouse.up();
  return true;
}

async function playToEnd(a, b, limitMs = 300000) {
  const t0 = Date.now();
  let moves = 0;
  while (Date.now() - t0 < limitMs) {
    if ((await a.locator(".result-overlay").count()) && (await b.locator(".result-overlay").count())) return moves;
    for (const pg of [a, b]) if (await moveIfMyTurn(pg)) moves++;
    await a.waitForTimeout(200);
  }
  throw new Error("match did not end");
}

(async () => {
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const errors = [];
  const n = Math.floor(Math.random() * 90000);
  const A = await player(browser, 700000 + n, errors);
  const B = await player(browser, 800000 + n, errors);
  const res = {};

  // ranked queue
  await A.getByRole("button", { name: /БІЙ!/ }).click({ force: true });
  await A.getByText("Шукаємо суперника").waitFor();
  await A.screenshot({ path: `${out}/01_searching.png` });
  await B.getByRole("button", { name: /БІЙ!/ }).click({ force: true });
  await A.locator(".board canvas").waitFor({ timeout: 15000 });
  await B.locator(".board canvas").waitFor({ timeout: 15000 });
  await A.waitForTimeout(800);
  res.rankedTag = await A.locator(".rt8").getAttribute("aria-label");
  res.opponentIsBot = await A.locator(".m6-f em", { hasText: "бот" }).count();
  await A.screenshot({ path: `${out}/02_ranked_A.png` });
  await B.screenshot({ path: `${out}/03_ranked_B.png` });
  res.rankedMoves = await playToEnd(A, B);
  await A.waitForTimeout(600);
  await A.screenshot({ path: `${out}/04_result_A.png` });
  await B.screenshot({ path: `${out}/05_result_B.png` });
  res.resultA = await A.locator(".result-title").innerText();
  res.resultB = await B.locator(".result-title").innerText();
  res.rewardsA = await A.locator(".rewards").innerText();
  res.rewardsB = await B.locator(".rewards").innerText();

  // rematch: both must agree, becomes a friendly game
  await A.getByRole("button", { name: "Реванш" }).click();
  await B.getByRole("button", { name: "Прийняти реванш" }).waitFor({ timeout: 10000 });
  await B.screenshot({ path: `${out}/06_rematch_offer_B.png` });
  await B.getByRole("button", { name: "Прийняти реванш" }).click();
  await A.waitForFunction(() => !document.querySelector(".result-overlay"), null, { timeout: 10000 });
  await A.waitForTimeout(500);
  res.rematchTag = await A.locator(".rt8").getAttribute("aria-label");
  await A.getByRole("button", { name: "Здатися" }).first().click();
  await A.locator(".modal .btn.danger").click();
  await B.locator(".result-overlay").waitFor({ timeout: 10000 });
  res.forfeitResultB = await B.locator(".result-title").innerText();
  await A.getByRole("button", { name: "Продовжити" }).click();
  await B.getByRole("button", { name: "Продовжити" }).click();

  // friendly duel by invite code
  await A.getByRole("button", { name: "Профіль" }).click();
  await A.getByRole("button", { name: /Запросити друга/ }).first().click();
  await A.getByRole("button", { name: "Створити запрошення" }).click();
  const code = (await A.locator(".invite-code").innerText()).trim();
  await A.screenshot({ path: `${out}/07_invite_A.png` });
  await B.getByRole("button", { name: "Профіль" }).click();
  await B.getByRole("button", { name: /Запросити друга/ }).first().click();
  await B.getByPlaceholder("Код друга").fill(code);
  await B.getByRole("button", { name: "Приєднатися" }).click();
  await A.locator(".board canvas").waitFor({ timeout: 10000 });
  await B.locator(".board canvas").waitFor({ timeout: 10000 });
  res.duelTag = await B.locator(".rt8").getAttribute("aria-label");
  // B loses connection: A sees it
  await B.context().close();
  await A.getByText("офлайн").waitFor({ timeout: 10000 });
  await A.screenshot({ path: `${out}/08_opponent_offline.png` });
  res.offlineShown = true;
  res.errors = errors;
  console.log(JSON.stringify(res, null, 1));
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
