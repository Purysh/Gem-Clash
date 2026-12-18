/** Small DOM flights over the match screen: a score number to the score pill, charge to the strike card.
 *  Timings follow the battle animation table agreed with GPT (number 350 ms, charge 300 ms, parallel). */

const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function centre(el: Element) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function pulse(el: Element, cls: string, ms: number) {
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  window.setTimeout(() => el.classList.remove(cls), ms);
}

/** Small bright sparks spraying out of a point (arrival of a flight). */
function sparks(x: number, y: number, color: string, n: number) {
  for (let i = 0; i < n; i++) {
    const d = document.createElement("i");
    d.className = "fly-spark";
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    d.style.setProperty("--c", color);
    document.body.appendChild(d);
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.6, r = 18 + Math.random() * 16;
    d.animate(
      [
        { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * r}px), calc(-50% + ${Math.sin(a) * r}px)) scale(.2)`, opacity: 0 },
      ],
      { duration: 380 + Math.random() * 120, easing: "cubic-bezier(.2,.7,.4,1)", fill: "forwards" },
    ).onfinish = () => d.remove();
  }
}

/** Point on a quadratic curve from a over c to b. */
const bez = (a: number, c: number, b: number, t: number) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * b;

/**
 * One glowing orb that flies along a curve and leaves a fading trail of dots behind it.
 * Driven frame by frame so the trail follows the real path.
 */
function orb(from: { x: number; y: number }, to: { x: number; y: number }, bend: number, color: string, dur: number, delay: number, size: number, onArrive: () => void) {
  const n = document.createElement("i");
  n.className = "fly-orb";
  n.style.setProperty("--c", color);
  n.style.width = n.style.height = `${size}px`;
  n.style.opacity = "0";
  document.body.appendChild(n);
  const cx = (from.x + to.x) / 2 + bend, cy = Math.min(from.y, to.y) - 40 - Math.abs(bend) * 0.4;
  let t0 = 0, last = 0;
  const step = (now: number) => {
    if (!t0) t0 = now;
    const t = Math.min(1, (now - t0) / dur);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const x = bez(from.x, cx, to.x, e), y = bez(from.y, cy, to.y, e);
    const sc = t < 0.15 ? 0.4 + t * 4 : 1 - 0.4 * t;
    n.style.opacity = "1";
    n.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px) scale(${sc})`;
    if (now - last > 22) {
      last = now;
      const tr = document.createElement("i");
      tr.className = "fly-trail";
      tr.style.setProperty("--c", color);
      tr.style.left = `${x - 4}px`;
      tr.style.top = `${y - 4}px`;
      document.body.appendChild(tr);
      tr.animate([{ transform: "scale(1)", opacity: 0.7 }, { transform: "scale(.1)", opacity: 0 }], { duration: 260, fill: "forwards" }).onfinish = () => tr.remove();
    }
    if (t < 1) requestAnimationFrame(step);
    else {
      n.remove();
      onArrive();
    }
  };
  n.style.left = "0";
  n.style.top = "0";
  window.setTimeout(() => requestAnimationFrame(step), delay);
}

/**
 * "+30" pops where the fruit burst, golden motes spray out of it and stream to the scorer's pill;
 * the number follows them, and the pill bumps and sparkles as they land.
 */
export function flyScore(text: string, x: number, y: number, target: Element | null, gold: boolean) {
  const n = document.createElement("b");
  n.className = `fly-score ${gold ? "gold" : ""}`;
  n.textContent = text;
  n.style.left = `${x}px`;
  n.style.top = `${y}px`;
  document.body.appendChild(n);
  const to = target && !still() ? centre(target) : { x, y: y - 40 };
  const dx = to.x - x, dy = to.y - y;
  const a = n.animate(
    [
      { transform: "translate(-50%, -50%) scale(.3)", opacity: 0, offset: 0 },
      { transform: "translate(-50%, -75%) scale(1.25)", opacity: 1, offset: 0.2 },
      { transform: "translate(-50%, -82%) scale(1)", opacity: 1, offset: 0.45 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.4)`, opacity: 0.8, offset: 1 },
    ],
    { duration: 720, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" },
  );
  a.onfinish = () => n.remove();
  if (!target || still()) return;
  const color = gold ? "#ffd83a" : "#fff3a6";
  const k = gold ? 6 : 4;
  for (let i = 0; i < k; i++) {
    const from = { x: x + (Math.random() - 0.5) * 30, y: y + (Math.random() - 0.5) * 24 };
    orb(from, to, (i % 2 ? 1 : -1) * (20 + i * 10), color, 420 + i * 30, 120 + i * 45, gold ? 12 : 10, () => {
      if (i === 0) pulse(target, "fly-hit", 260);
      if (i === k - 1) sparks(to.x, to.y, color, gold ? 10 : 6);
    });
  }
}

/** Glowing orbs in the strike's fruit colour arc from the burst into the strike card; each one lights the card as it lands. */
export function flyCharge(src: string | null, x: number, y: number, target: Element | null, count: number, color = "#7ff0ff") {
  if (!target || still()) return;
  const bar = target.querySelector(".sk6-bar");
  const to = centre(bar ?? target);
  const k = Math.min(5, Math.max(1, count));
  for (let i = 0; i < k; i++) {
    const from = { x: x + (i - (k - 1) / 2) * 12, y: y + ((i * 37) % 22) - 11 };
    // the fruit itself rides along the first orb, so it is clear what charged the strike
    if (i === 0 && src) {
      const im = Object.assign(document.createElement("img"), { src, draggable: false });
      im.className = "fly-charge";
      im.style.left = `${from.x}px`;
      im.style.top = `${from.y}px`;
      document.body.appendChild(im);
      im.animate(
        [
          { transform: "translate(-50%, -50%) scale(.3)", opacity: 0 },
          { transform: `translate(calc(-50% + ${(to.x - from.x) * 0.4}px), calc(-50% + ${(to.y - from.y) * 0.4 - 36}px)) scale(1.1)`, opacity: 1, offset: 0.4 },
          { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px)) scale(.4)`, opacity: 0.9 },
        ],
        { duration: 440, delay: 150, easing: "cubic-bezier(.3,0,.5,1)", fill: "both" },
      ).onfinish = () => im.remove();
    }
    orb(from, to, (i % 2 ? 1 : -1) * (26 + i * 8), color, 400 + i * 25, 150 + i * 70, 13, () => {
      pulse(target, "charge9", 450);
      if (i === 0) pulse(target, "fly-hit", 260);
      sparks(to.x, to.y, color, 5);
    });
  }
}
