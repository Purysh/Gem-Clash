// E2E: the whole first-launch show: splash -> host and rival -> path -> 3 lessons on the real board -> first boss.
// Usage: node e2e/onboarding.cjs http://localhost:5173 /tmp/ob  (dev build: lessons expose window.__obLesson)
const { chromium } = require("playwright");
const fs = require("fs");
const [, , base = "http://localhost:5173", out = "/tmp/ob"] = process.argv;
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !/telegram\.org|ERR_|net::/.test(m.text()) && errors.push(m.text()));
  await page.route(/telegram\.org/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  await page.goto(`${base}/?dev_user=${800000 + Math.floor(Math.random() * 99999)}`);
  await page.locator(".ob-splash").waitFor();
  await page.waitForTimeout(900);
  await shot("01_splash");
  await page.locator(".ob-stage").waitFor({ timeout: 5000 });
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(800);
    await shot(`02_stage_${i}`);
    await page.locator(".ob-bubble").click();
  }

  async function playLesson(n) {
    await page.locator(".ob-lesson").waitFor();
    await page.waitForTimeout(700);
    await shot(`1${n}_lesson_intro`);
    await page.waitForTimeout(2200);
    await page.waitForTimeout(500);
    await shot(`1${n}_lesson_hint`);
    let moves = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      if (await page.locator(".ob-done").count()) break;
      const act = page.locator(".ob-activate:not([disabled])");
      if (await act.count()) {
        await shot(`1${n}_skill_ready`);
        await act.click({ force: true });
        await page.waitForTimeout(500);
        await shot(`1${n}_skill_cast`);
        await page.waitForTimeout(2500);
        continue;
      }
      const st = await page.evaluate(() => ({ inter: window.__maScene?.interactive, busy: window.__maScene?.isBusy, mv: window.__obLesson?.bestMove() }));
      if (!st.inter || st.busy || !st.mv) { await page.waitForTimeout(150); continue; }
      const [[r1, c1], [r2, c2]] = st.mv;
      const box = await page.locator(".ob-board canvas").boundingBox();
      const cell = box.width / 7;
      const p = (r, c) => [box.x + (c + 0.5) * cell, box.y + (r + 0.5) * cell];
      const [x1, y1] = p(r1, c1), [x2, y2] = p(r2, c2);
      await page.mouse.move(x1, y1);
      await page.mouse.down();
      await page.mouse.move(x2, y2, { steps: 5 });
      await page.mouse.up();
      moves++;
      if (moves === 1) { await page.waitForTimeout(450); await shot(`1${n}_lesson_play`); }
      await page.waitForTimeout(250);
    }
    await page.locator(".ob-done").waitFor({ timeout: 10000 });
    await page.waitForTimeout(900);
    await shot(`1${n}_done`);
    if (await page.locator(".ob-done.lose").count()) throw new Error(`lesson ${n} lost`);
    await page.locator(".ob-done").click();
  }

  await page.locator(".ob-path").waitFor();
  await page.waitForTimeout(700);
  await shot("03_path_0");
  await page.getByRole("button", { name: "ГРАТИ" }).click();
  await playLesson(0);
  await page.locator(".ob-path").waitFor();
  await page.waitForTimeout(700);
  await shot("04_path_1");
  await page.getByRole("button", { name: "ГРАТИ" }).click();
  await page.locator(".ob-pick").waitFor();
  await page.getByRole("radio").nth(1).click();
  await page.waitForTimeout(400);
  await shot("05_pick");
  await page.getByRole("button", { name: "Далі" }).click();
  await playLesson(1);
  await page.locator(".ob-path").waitFor();
  await page.getByRole("button", { name: "ГРАТИ" }).click();
  await playLesson(2);
  await page.locator(".ob-path").waitFor();
  await page.waitForTimeout(700);
  await shot("06_path_boss");
  await page.getByRole("button", { name: "У БІЙ!" }).click();
  await page.locator(".vs-intro").waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  await shot("07_boss_vs");
  if (!(await page.getByText("Панда Жарко").count())) errors.push("boss name not shown");
  await page.locator(".board canvas").waitFor();
  await page.waitForTimeout(700);
  await shot("08_boss_host");
  await page.waitForTimeout(1500);
  await shot("08_boss_round");
  await page.waitForTimeout(1800);
  await shot("08_boss_match");
  // one round of play: our moves, then the boss moves on a dimmed board
  const { validMoves } = require("./moves.cjs");
  for (let i = 0, t0 = Date.now(); Date.now() - t0 < 40000 && i < 4; ) {
    const st = await page.evaluate(() => { const v = window.__maView, s = window.__maScene; return v && { board: v.state.board, me: v.you, turn: v.state.turn_player, busy: s.isBusy, inter: s.interactive }; });
    if (!st || st.turn !== st.me) { if (i >= 2) { await page.waitForTimeout(500); await shot("09_boss_turn"); break; } await page.waitForTimeout(200); continue; }
    if (st.busy || !st.inter) { await page.waitForTimeout(150); continue; }
    const [[r1, c1], [r2, c2]] = validMoves(st.board)[0];
    const box = await page.locator(".board canvas").boundingBox();
    const cell = box.width / 7, p = (r, c) => [box.x + (c + 0.5) * cell, box.y + (r + 0.5) * cell];
    const [x1, y1] = p(r1, c1), [x2, y2] = p(r2, c2);
    await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 5 }); await page.mouse.up();
    i++;
    await page.waitForTimeout(600);
  }
  console.log(JSON.stringify({ errors }));
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch(async (e) => { console.error(e); process.exit(2); });
