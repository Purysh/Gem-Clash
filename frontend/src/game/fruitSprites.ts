/*
 * Live light: matte_N, lit_N, shd_N (24-frame sheets) from scripts/make-fruit-light.py, loaded in BoardScene.preload.
 * Fruit sprites (public/fruits/*.png): gem_N and cut halves = owner-supplied 2.5D fruit art (2026-12-12); lance/vortex/arrow/core from scripts/make-fruits-2d.cjs
 * Owner-painted specials (2026-12-13): knife_N (row), dagger_N (column), bomb3_N (bomb), core3 = golden lightning (5 in a row).
 * (fruit, cut halves, lance = fruit + double arrow, vortex = fruit-coloured bomb, arrow overlay, rainbow core).
 * Missing or broken files fall back to the procedural Canvas fruit from fruitArt.ts.
 */
export const FRUIT_SPRITE_SIZE = 256;
export const FRUIT_SPRITES: string[] = ["gem_0","lance_0","vortex_0","half_l_0","half_r_0","gem_1","lance_1","vortex_1","half_l_1","half_r_1","gem_2","lance_2","vortex_2","half_l_2","half_r_2","gem_3","lance_3","vortex_3","half_l_3","half_r_3","gem_4","lance_4","vortex_4","half_l_4","half_r_4","arrow","core","knife_0","knife_1","knife_2","knife_3","knife_4","dagger_0","dagger_1","dagger_2","dagger_3","dagger_4","bomb3_0","bomb3_1","bomb3_2","bomb3_3","bomb3_4","core3","body_0","leaf_0","body_1","leaf_1","body_4","leaf_4","half_t_0","half_b_0","q0_0","q1_0","q2_0","q3_0","half_t_1","half_b_1","q0_1","q1_1","q2_1","q3_1","half_t_2","half_b_2","q0_2","q1_2","q2_2","q3_2","half_t_3","half_b_3","q0_3","q1_3","q2_3","q3_3","half_t_4","half_b_4","q0_4","q1_4","q2_4","q3_4"];

const FRUIT_BASE = `${import.meta.env.BASE_URL}fruits/`;
/** URL of a board picture. WebP copies of public/fruits/*.png (scripts/fruits-webp.py); `v` lets the server cache them for long. */
export const fruitUrl = (name: string) => `${FRUIT_BASE}${name}.webp?v=${__BUILD__}`;
/** Live-light sheets, one per fruit colour. */
export const LIGHT_SHEETS: string[] = [0, 1, 2, 3, 4].flatMap((i) => [`lit_${i}`, `shd_${i}`]);

/** Decoded board pictures, shared by every board the player opens: downloaded and decoded once, not once per match. */
export const boardArt = new Map<string, HTMLImageElement>();

function fetchArt(names: string[], onOne?: () => void): Promise<void> {
  return Promise.all(names.map((n) => new Promise<void>((res) => {
    if (boardArt.has(n)) return res();
    const im = new Image();
    im.onload = () => { boardArt.set(n, im); onOne?.(); res(); };
    im.onerror = () => { onOne?.(); res(); }; // the board draws that piece itself (Canvas fallback)
    im.src = fruitUrl(n);
  }))).then(() => undefined);
}

let warming: Promise<void> | null = null;
/**
 * Download the board pictures ahead of the first match (during the loading screen), so a board never opens empty.
 * Resolves when the fruit and specials are in; the live-light sheets follow in the background.
 */
export function warmBoardArt(onProgress?: (done: number, total: number) => void): Promise<void> {
  if (!warming) {
    let done = 0;
    warming = fetchArt(FRUIT_SPRITES, () => onProgress?.(++done, FRUIT_SPRITES.length));
    void warming.then(() => fetchArt(LIGHT_SHEETS));
  }
  return warming;
}
