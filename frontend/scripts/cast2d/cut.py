"""Cuts a 4x3 character parts sheet (painted in ChatGPT by the owner's account) into separate transparent parts.
python3 scripts/cast2d/cut.py <sheet.png> <who> <name1,name2,...12 names row by row>
Writes /tmp/art/<who>/<name>.png (tight crops) and prints each part's size."""
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage

def group(mask, grow):
    lab, n = ndimage.label(ndimage.binary_dilation(mask, iterations=grow) if grow else mask)
    H, W = mask.shape
    cells = {}
    for i in range(1, n + 1):
        m = (lab == i) & mask
        if m.sum() < 1500: continue
        ys, xs = np.nonzero(m)
        cy, cx = ys.mean(), xs.mean()
        if xs.max() - xs.min() > W * 0.36 or ys.max() - ys.min() > H * 0.45: return None  # two parts glued together
        key = (min(2, int(cy / (H / 3))), min(3, int(cx / (W / 4))))
        cells.setdefault(key, np.zeros_like(mask)); cells[key] |= (lab == i)
    return cells

def cut(sheet, who, names, out="/tmp/art"):
    im = Image.open(sheet).convert("RGBA"); a = np.array(im)
    alpha = a[..., 3]
    mask = alpha > 40
    mask = ndimage.binary_opening(mask, iterations=1)
    H, W = mask.shape
    # neighbouring parts can sit a few pixels apart: grow as much as keeps all twelve cells separate
    for grow in (6, 4, 2, 1, 0):
        cells = group(mask, grow)
        if cells is not None and len(cells) == 12: break
    else:
        # parts touch: cut along the emptiest column / row near every grid line
        for k in (1, 2, 3):
            for r in range(3):
                band = alpha[r * H // 3:(r + 1) * H // 3]
                x0 = k * W // 4 - 50
                x = x0 + int(np.argmin(band[:, x0:x0 + 100].astype(int).sum(0)))
                mask[r * H // 3:(r + 1) * H // 3, x - 1:x + 2] = False
        for grow in (2, 1, 0):
            cells = group(mask, grow)
            if cells is not None and len(cells) == 12: break
    print("grow", grow)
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
