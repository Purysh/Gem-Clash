"""Cut GPT's sheet of battle banners (polish/gpt-menu/orig/battle-banners.png, 2x3 grid, transparent) into public/ui:
only gold_tile and medal (the golden x3 fruit) are used: the owner rejected the ribbons for the battle captions (2026-12-14).
python3 scripts/ui/banners.py [sheet.png]"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

src = sys.argv[1] if len(sys.argv) > 1 else "/mnt/project-files/gem-clash/polish/gpt-menu/orig/battle-banners.png"
im = Image.open(src).convert("RGBA")
a = np.array(im)[..., 3] > 40
lab, n = ndimage.label(ndimage.binary_dilation(a, iterations=6))
boxes = sorted((s for s in ndimage.find_objects(lab) if (s[0].stop - s[0].start) * (s[1].stop - s[1].start) > 40000),
               key=lambda s: (round(s[0].start / 380), s[1].start))
names = ["bn_blue", "bn_pink", "bn_gold", "bn_burst", "gold_tile", "medal"]
assert len(boxes) == 6, len(boxes)
for name, s in zip(names, boxes):
    if name.startswith("bn_"):
        continue
    part = im.crop((s[1].start, s[0].start, s[1].stop, s[0].stop))
    part = part.crop(part.getbbox())
    w = 420 if name.startswith("bn_") else 200
    part = part.resize((w, round(part.height * w / part.width)), Image.LANCZOS)
    part.save(f"public/ui/{name}.webp", quality=92, method=6)
    print(name, part.size)
