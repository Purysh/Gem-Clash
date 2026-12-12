"""Build all 3D fruit sprites for the game.

  python3 scripts/fruit3d/build.py            (from frontend/; needs playwright + three in node_modules)

For each fruit N (0 apple, 1 pineapple, 2 banana, 3 watermelon, 4 plum) writes into public/fruits/:
  f3d_N.webp  24-frame turntable (6x4 grid, 256 px) - the fruit on the board, frame 0 at rest
  gem_N.png   frame 0 (used where a single picture is needed)
  half_l/r_N, half_t/b_N, q0..q3_N   cut pieces with real cross-sections (caps), cut face turned to the camera
Every piece goes through the same transform as frame 0, so it sits exactly where the whole fruit was.
"""
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image, ImageEnhance

HERE = os.path.dirname(os.path.abspath(__file__))
FE = os.path.join(HERE, "..", "..")
OUT = os.path.join(FE, "public", "fruits")
NAMES = ["apple", "pineapple", "banana", "watermelon", "plum"]
SPIN0 = {"apple": 0.3, "pineapple": 0.2, "banana": 0.0, "watermelon": 0.3, "plum": 0.9}
FRAMES = 24
# where the fruit should sit in its 256 px tile: bottom y, centre x, max width / height
BOX = dict(cx=128, bottom=236, w=212, h=222)
GROW = {"pineapple": 1.1, "banana": 1.12, "plum": 1.1}  # tall / wide-turning fruit would otherwise read small

# where the cuts go (root units, fruit bbox centred at 0): the banana bunch's mass sits low and left of its box
CUT = {}
# the banana hand lies left-right, so every cut goes across the fingers (vertical planes at different places);
# horizontal-cut pieces are the left/right of a second cut, tilted so the animation still reads as "across"
PIECES_BY = {
    "banana": {
        "half_l": dict(planes=[[-1, 0, 0, 0.0]], ry=-0.6),
        "half_r": dict(planes=[[1, 0, 0, 0.0]], ry=0.6),
        "half_t": dict(planes=[[-1, 0, 0, -0.25]], ry=-0.5, rz=0.25),
        "half_b": dict(planes=[[1, 0, 0, 0.25]], ry=0.5, rz=-0.25),
        "q0": dict(planes=[[-1, 0, 0, -0.5]], ry=-0.5),
        "q1": dict(planes=[[1, 0, 0, 0.5], [-1, 0, 0, -0.05]], ry=-0.5),
        "q2": dict(planes=[[1, 0, 0, 0.05], [-1, 0, 0, 0.4]], ry=0.5),
        "q3": dict(planes=[[1, 0, 0, -0.4]], ry=0.5),
    }
}

PIECES = {
    "half_l": dict(planes=[[-1, 0, 0, 0]], ry=-0.6),
    "half_r": dict(planes=[[1, 0, 0, 0]], ry=0.6),
    "half_t": dict(planes=[[0, 1, 0, 0]], rx=-0.8),
    "half_b": dict(planes=[[0, -1, 0, 0]], rx=0.5),
    "q0": dict(planes=[[-1, 0, 0, 0], [0, 1, 0, 0]], ry=-0.45, rx=-0.45),
    "q1": dict(planes=[[1, 0, 0, 0], [0, 1, 0, 0]], ry=0.45, rx=-0.45),
    "q2": dict(planes=[[-1, 0, 0, 0], [0, -1, 0, 0]], ry=-0.45, rx=0.4),
    "q3": dict(planes=[[1, 0, 0, 0], [0, -1, 0, 0]], ry=0.45, rx=0.4),
}


def grade(im):
    a = im.getchannel("A")
    c = ImageEnhance.Color(im.convert("RGB")).enhance(1.15)
    c = ImageEnhance.Contrast(c).enhance(1.05)
    c = c.convert("RGBA")
    c.putalpha(a)
    return c


def main(only=None):
    tmp = tempfile.mkdtemp(prefix="f3d-")
    jobs = []
    for i, n in enumerate(NAMES):
        if only is not None and i not in only:
            continue
        for k in range(FRAMES):
            jobs.append({"name": n, "out": f"{tmp}/{n}/t{k:02d}.png", "opt": {"spin": SPIN0[n] + k / FRAMES * 6.283185}})
        x0, y0 = CUT.get(n, (0, 0))
        for key, o in PIECES_BY.get(n, PIECES).items():
            planes = [[a, b, c, d - (a * x0 + b * y0)] for a, b, c, d in o["planes"]]
            jobs.append({"name": n, "out": f"{tmp}/{n}/{key}.png", "opt": {"spin": SPIN0[n], **o, "planes": planes}})
    cfg = os.path.join(tmp, "jobs.json")
    json.dump({"P": {}, "jobs": jobs}, open(cfg, "w"))
    subprocess.run(["node", os.path.join(HERE, "render.cjs"), cfg], check=True, cwd=FE)
    for i, n in enumerate(NAMES):
        if only is not None and i not in only:
            continue
        frames = [grade(Image.open(f"{tmp}/{n}/t{k:02d}.png").convert("RGBA")) for k in range(FRAMES)]
        # one transform for all frames and pieces: fit the union of all turntable frames into BOX
        al = np.zeros(frames[0].size[::-1], bool)
        for f in frames:
            al |= np.asarray(f)[..., 3] > 20
        ys, xs = np.nonzero(al)
        w, h = xs.max() - xs.min() + 1, ys.max() - ys.min() + 1
        sc = min(BOX["w"] / w, BOX["h"] / h) * GROW.get(n, 1)
        sc = min(sc, 244 / h, 250 / w)  # never cut off the crown / leaf / stalk at the tile edge
        cx = (xs.max() + xs.min()) / 2
        S = frames[0].width
        bottom = min(250, max(BOX["bottom"], 6 + h * sc))
        if n == "banana":  # a wide, flat hand reads best centred in the tile, not standing on its bottom edge
            bottom = 128 + h * sc / 2 + 10
        ox, oy = BOX["cx"] - cx * sc, bottom - ys.max() * sc

        def place(im):
            s = im.resize((round(S * sc), round(S * sc)), Image.LANCZOS)
            t = Image.new("RGBA", (256, 256))
            t.alpha_composite(s, (round(ox), round(oy)))
            return t

        sheet = Image.new("RGBA", (256 * 6, 256 * 4))
        for k, f in enumerate(frames):
            sheet.paste(place(f), ((k % 6) * 256, (k // 6) * 256))
        sheet.save(f"{OUT}/f3d_{i}.webp", quality=90, method=6)  # ~5x smaller than PNG for the 1536x1024 sheet
        place(frames[0]).save(f"{OUT}/gem_{i}.png", optimize=True)
        for key in PIECES:
            place(grade(Image.open(f"{tmp}/{n}/{key}.png").convert("RGBA"))).save(f"{OUT}/{key}_{i}.png", optimize=True)
        print("built", n, file=sys.stderr)


if __name__ == "__main__":
    main([int(a) for a in sys.argv[1:]] or None)
