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

/** "+30" pops where the fruit burst, then flies to the scorer's pill, which bumps on arrival. */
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
      { transform: "translate(-50%, -70%) scale(1.15)", opacity: 1, offset: 0.22 },
      { transform: "translate(-50%, -80%) scale(1)", opacity: 1, offset: 0.46 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.45)`, opacity: 0.85, offset: 1 },
    ],
    { duration: 650, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" },
  );
  a.onfinish = () => {
    n.remove();
    if (target) pulse(target, "fly-hit", 260);
  };
}

/** A few small icons arc from the burst into the strike card (300 ms each, 50 ms apart). */
export function flyCharge(src: string | null, x: number, y: number, target: Element | null, count: number) {
  if (!target || still()) return;
  const to = centre(target);
  for (let i = 0; i < Math.min(4, Math.max(1, count)); i++) {
    const n: HTMLElement = src ? Object.assign(document.createElement("img"), { src, draggable: false }) : document.createElement("i");
    if (!src) n.textContent = "★";
    n.className = "fly-charge";
    const ox = x + (i - 1.5) * 14, oy = y + ((i * 37) % 22) - 11;
    n.style.left = `${ox}px`;
    n.style.top = `${oy}px`;
    document.body.appendChild(n);
    const dx = to.x - ox, dy = to.y - oy;
    const bend = (i % 2 ? 1 : -1) * 34;
    const a = n.animate(
      [
        { transform: "translate(-50%, -50%) scale(.2)", opacity: 0 },
        { transform: `translate(calc(-50% + ${dx * 0.45 + bend}px), calc(-50% + ${dy * 0.45 - 26}px)) scale(1)`, opacity: 1, offset: 0.45 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.5)`, opacity: 0.9 },
      ],
      { duration: 300, delay: 180 + i * 50, easing: "cubic-bezier(.3,0,.5,1)", fill: "both" },
    );
    a.onfinish = () => {
      n.remove();
      if (i === 0) pulse(target, "fly-hit", 260);
    };
  }
}
