// E2E: first launch -> onboarding (skipped) -> home -> training -> training match vs bot (real pointer input) -> result -> rematch -> forfeit.
// Usage: NODE_PATH=$(npm root -g) node e2e/play.cjs http://localhost:5173 /tmp/shots
const { chromium } = require("playwright");
const fs = require("fs");
const { validMoves } = require("./moves.cjs");
const [, , base = "http://localhost:5173", out = "/tmp/shots"] = process.argv;
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: false });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !/telegram\.org|ERR_|net::/.test(m.text()) && errors.push(m.text()));
  await page.route(/telegram\.org/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
  const uid = 900000 + Math.floor(Math.random() * 99999);
  await page.goto(`${base}/?dev_user=${uid}`);
  // first launch: the festival show starts; skipping it goes straight to the first boss
  await page.locator(".ob-stage").waitFor({ timeout: 8000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/01_onboarding_stage.png` });
  await page.getByRole("button", { name: "Пропустити" }).click();
  await page.getByRole("button", { name: "Тренування" }).click();
  await page.getByRole("radio", { name: "Легкий" }).click().catch(() => undefined);
  await page.getByRole("button", { name: "Почати тренування" }).click();
  await page.locator(".vs-intro").waitFor();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/04_vs.png` });
  await page.locator(".board canvas").waitFor();
  await page.waitForTimeout(2000);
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
    const abilityBtn = page.locator(".sk6.mine.ready:not([disabled])");
    if (await abilityBtn.count()) {
      await abilityBtn.click({ force: true }); abilities++;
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
  await page.getByRole("button", { name: "Здатися" }).first().click();
  await page.screenshot({ path: `${out}/09_forfeit_confirm.png` });
  await page.locator(".modal .btn.danger").click();
  await page.locator(".result-overlay").waitFor({ timeout: 10000 });
  const forfeitText = await page.locator(".result-overlay").innerText();
  await page.getByRole("button", { name: "Продовжити" }).click();
  await page.getByRole("button", { name: /БІЙ!/ }).waitFor();
  await page.waitForTimeout(500);
  const lvl = await page.locator(".pbar8").innerText();
  await page.screenshot({ path: `${out}/10_home_after.png` });
  await page.getByRole("button", { name: "Удари" }).click();
  await page.locator(".card8").first().waitFor();
  await page.screenshot({ path: `${out}/11_skills.png` });
  await page.getByRole("button", { name: "Профіль" }).click();
  await page.getByRole("button", { name: "Налаштування" }).click();
  await page.getByText("Вібрація").waitFor();
  await page.screenshot({ path: `${out}/12_settings.png` });
  await page.getByRole("button", { name: "Закрити" }).click();
  await page.getByRole("button", { name: "Арена" }).click();
  await page.getByRole("button", { name: /Тренування/ }).first().click();
  await page.getByRole("radio", { name: "Легкий" }).click();
  await page.screenshot({ path: `${out}/13_training_modal.png` });
  await page.getByRole("button", { name: "Закрити" }).click();
  console.log(JSON.stringify({ myMoves, abilities, resultText, rewards, forfeit: forfeitText.includes("здачею"), wallet: lvl, errors }, null, 1));
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
