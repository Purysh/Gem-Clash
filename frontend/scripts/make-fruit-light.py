"""Live light for the 2.5D fruit (2026-12-12).

For every fruit sprite this builds:
  * matte_N.png  - the fruit with most of its painted-on gloss removed (the game draws a moving one instead);
  * lit_N.png    - 24 highlight frames (6x4 grid of 256 px), one per light direction, drawn with ADD blend;
  * shd_N.png    - 24 matching shadow frames (black + alpha), only where a direction darkens more than the painted shading.

The shape comes from the alpha mask (a dome over the distance to the edge) mixed with the painted shading,
so the pineapple scales and banana fingers keep their bumps. Frame k = light azimuth k*15 degrees,
measured in image space (x right, y down); frame 15 (225 deg) is the default top-left light of the art.

Run: python3 frontend/scripts/make-fruit-light.py   (needs numpy, pillow, opencv-python-headless)
"""
import os
import sys

import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
FR = os.path.join(HERE, "..", "public", "fruits")
N_FRAMES, COLS, SZ = 24, 6, 256
ELEV = np.radians(42)
DEFAULT = 15  # 225 deg: up-left, where the painted gloss sits


def load(i):
    name = f"body_{i}.png" if os.path.exists(os.path.join(FR, f"body_{i}.png")) else f"gem_{i}.png"
    # keep the originals: matte/lit are built from them every run
    src = os.path.join(HERE, "fruit-src", name)
    if not os.path.exists(src):
        os.makedirs(os.path.dirname(src), exist_ok=True)
        Image.open(os.path.join(FR, name)).save(src)
    rgba = np.asarray(Image.open(src).convert("RGBA")).astype(np.float32) / 255
    # drop crumbs left where the leaf / crown was cut away: keep only the main body (and anything touching it)
    n, lab, stats, _ = cv2.connectedComponentsWithStats((rgba[..., 3] > 0.05).astype(np.uint8), 8)
    if n > 2:
        keep = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        rgba = rgba.copy()
        rgba[lab != keep] = 0
    # fill pin-holes inside the body (left by the same cut)
    solid = (rgba[..., 3] > 0.5).astype(np.uint8)
    ff = solid.copy()
    cv2.floodFill(ff, np.zeros((ff.shape[0] + 2, ff.shape[1] + 2), np.uint8), (0, 0), 1)
    holes = ((ff == 0) | ((rgba[..., 3] < 0.95) & (cv2.erode(solid, np.ones((7, 7), np.uint8)) > 0))).astype(np.uint8)
    if holes.any():
        rgb8 = (rgba[..., :3] * 255).astype(np.uint8)
        fill = cv2.inpaint(rgb8, cv2.dilate(holes, np.ones((3, 3), np.uint8)), 5, cv2.INPAINT_TELEA)
        hm = cv2.dilate(holes, np.ones((3, 3), np.uint8)) > 0
        rgba = rgba.copy()
        rgba[hm, :3] = fill[hm].astype(np.float32) / 255
        rgba[holes > 0, 3] = 1
    return name, rgba


def normals(rgba):
    a = rgba[..., 3]
    mask = (a > 0.5).astype(np.uint8)
    d = cv2.distanceTransform(mask, cv2.DIST_L2, 5)
    dn = d / max(d.max(), 1)
    dome = np.sqrt(np.clip(1 - (1 - dn) ** 2, 0, 1))
    lum = cv2.GaussianBlur(rgba[..., :3].mean(axis=2), (0, 0), 7)
    inside = mask > 0
    lo, hi = np.percentile(lum[inside], 3), np.percentile(lum[inside], 97)
    lum = np.clip((lum - lo) / max(hi - lo, 1e-3), 0, 1)
    h = (0.8 * dome + 0.2 * lum * dome) * inside
    h = cv2.GaussianBlur(h, (0, 0), 4)
    k = 70.0
    gx = cv2.Sobel(h, cv2.CV_32F, 1, 0, ksize=3) / 8 * k
    gy = cv2.Sobel(h, cv2.CV_32F, 0, 1, ksize=3) / 8 * k
    n = np.dstack([-gx, -gy, np.ones_like(h)])
    return n / np.linalg.norm(n, axis=2, keepdims=True), a


def light(az):
    return np.array([np.cos(az) * np.cos(ELEV), np.sin(az) * np.cos(ELEV), np.sin(ELEV)])


def matte(rgba):
    """Take most of the painted gloss out: pale, bright spots against their surroundings."""
    rgb8 = (rgba[..., :3] * 255).astype(np.uint8)
    hsv = cv2.cvtColor(rgb8, cv2.COLOR_RGB2HSV).astype(np.float32) / 255
    s, v = hsv[..., 1], hsv[..., 2]
    s_med = cv2.medianBlur((s * 255).astype(np.uint8), 71).astype(np.float32) / 255
    v_med = cv2.medianBlur((v * 255).astype(np.uint8), 71).astype(np.float32) / 255
    g = np.clip((s_med - s) / 0.18, 0, 1) * np.clip((v - v_med) / 0.1 + 0.5, 0, 1) * (rgba[..., 3] > 0.9)
    g = cv2.GaussianBlur(g, (0, 0), 1.5)
    hard = (g > 0.25).astype(np.uint8)
    fill = cv2.inpaint(rgb8, cv2.dilate(hard, np.ones((3, 3), np.uint8)), 7, cv2.INPAINT_TELEA).astype(np.float32) / 255
    w = np.clip(g * 1.4, 0, 0.85)[..., None]
    out = rgba.copy()
    out[..., :3] = rgba[..., :3] * (1 - w) + fill * w
    return out, g


def main():
    for i in range(5):
        name, rgba = load(i)
        # the cleaned sprite (crumbs and pin-holes from the leaf cut removed) is the one the game shows
        Image.fromarray((rgba * 255).round().astype(np.uint8)).save(os.path.join(FR, name), optimize=True)
        n, a = normals(rgba)
        m, _ = matte(rgba)
        if os.environ.get("MATTE"):  # optional: the fruit with its painted gloss taken out (not used in the game now)
            Image.fromarray((m * 255).round().astype(np.uint8)).save(os.path.join(FR, f"matte_{i}.png"), optimize=True)
        rows = N_FRAMES // COLS
        lit = np.zeros((rows * SZ, COLS * SZ, 4), np.float32)
        shd = np.zeros_like(lit)
        base_dark = np.clip(0.2 - (n @ light(np.radians(DEFAULT * 15))), 0, 1)
        for f in range(N_FRAMES):
            L = light(np.radians(f * 15))
            hv = L + np.array([0, 0, 1.0])
            hv /= np.linalg.norm(hv)
            nh = np.clip(n @ hv, 0, 1)
            spec = 0.85 * nh ** 28 + 0.22 * nh ** 6
            nl = n @ L
            rim = 0.25 * (1 - n[..., 2]) ** 2 * np.clip(nl, 0, 1)
            up = 0.4 + 0.6 * max(0.0, -np.sin(np.radians(f * 15)))  # light from below is weaker
            al = np.clip((spec + rim) * up, 0, 1) * a
            dark = np.clip(0.2 - nl, 0, 1)
            sh = np.clip(dark - base_dark, 0, 1) ** 1.1 * 0.55 * a
            y, x = divmod(f, COLS)
            sl = (slice(y * SZ, (y + 1) * SZ), slice(x * SZ, (x + 1) * SZ))
            lit[sl] = np.dstack([np.full_like(al, 1.0), np.full_like(al, 0.97), np.full_like(al, 0.9), al])
            shd[sl] = np.dstack([np.zeros_like(sh) + 0.08, np.zeros_like(sh) + 0.02, np.zeros_like(sh) + 0.12, sh])
        Image.fromarray((lit * 255).round().astype(np.uint8)).save(os.path.join(FR, f"lit_{i}.png"), optimize=True)
        Image.fromarray((shd * 255).round().astype(np.uint8)).save(os.path.join(FR, f"shd_{i}.png"), optimize=True)
        print(i, name, file=sys.stderr)


if __name__ == "__main__":
    main()
