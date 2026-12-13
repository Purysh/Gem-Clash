"""Cuts a 4x3 character parts sheet (painted in ChatGPT by the owner's account) into separate transparent parts.
python3 scripts/cast2d/cut.py <sheet.png> <who> <name1,name2,...12 names row by row>
Writes /tmp/art/<who>/<name>.png (tight crops) and prints each part's size."""
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage

def cut(sheet, who, names, out="/tmp/art"):
    im = Image.open(sheet).convert("RGBA"); a = np.array(im)
    alpha = a[..., 3]
    mask = alpha > 40
    mask = ndimage.binary_opening(mask, iterations=1)
    lab, n = ndimage.label(ndimage.binary_dilation(mask, iterations=6))
    H, W = mask.shape
    cells = {}
    for i in range(1, n + 1):
        m = (lab == i) & mask
        if m.sum() < 1500: continue
        ys, xs = np.nonzero(m)
        cy, cx = ys.mean(), xs.mean()
        key = (min(2, int(cy / (H / 3))), min(3, int(cx / (W / 4))))
        cells.setdefault(key, np.zeros_like(mask)); cells[key] |= (lab == i)
    os.makedirs(f"{out}/{who}", exist_ok=True)
    for k, (r, c) in enumerate((r, c) for r in range(3) for c in range(4)):
        if (r, c) not in cells: print("missing", names[k]); continue
        m = cells[(r, c)]
        ys, xs = np.nonzero(m & mask)
        y0, y1, x0, x1 = max(0, ys.min() - 3), ys.max() + 4, max(0, xs.min() - 3), xs.max() + 4
        part = a[y0:y1, x0:x1].copy()
        part[..., 3] = np.where(m[y0:y1, x0:x1], part[..., 3], 0)
        part[..., 3] = np.where(part[..., 3] < 24, 0, part[..., 3])
        Image.fromarray(part).save(f"{out}/{who}/{names[k]}.png")
        print(names[k], part.shape[1], "x", part.shape[0], "at", x0, y0)

if __name__ == "__main__":
    cut(sys.argv[1], sys.argv[2], sys.argv[3].split(","))
