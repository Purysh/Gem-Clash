export function cssToInt(css: string): number {
  const h = css.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return Number.isFinite(n) ? n : 0xffffff;
}
