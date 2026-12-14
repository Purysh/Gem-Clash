"""Joins the two painted halves of the journey map (the owner's GPT pictures, 1024 x 1536 each: map-2 is the upper half)
into public/ui/jmap2.webp + jmap1.webp with a 60 px crossfade at the seam.
python3 scripts/ui/journey-map.py <dir with journey-map-1.png and journey-map-2.png>   (from frontend/)"""
import sys
import numpy as np
from PIL import Image
D = sys.argv[1].rstrip("/") + "/"
top = np.array(Image.open(D + "journey-map-2.png").convert("RGB")).astype(np.float32)
bot = np.array(Image.open(D + "journey-map-1.png").convert("RGB")).astype(np.float32)
OV = 60
o = np.zeros((1536 * 2 - OV, 1024, 3), np.float32)
o[:1536] = top
w = np.linspace(0, 1, OV)[:, None, None]; w = w * w * (3 - 2 * w)
o[1536 - OV:1536] = top[1536 - OV:] * (1 - w) + bot[:OV] * w
o[1536:] = bot[OV:]
im = Image.fromarray(o.astype(np.uint8))
im.crop((0, 0, 1024, 1506)).save("public/ui/jmap2.webp", quality=86, method=6)
im.crop((0, 1506, 1024, 3012)).save("public/ui/jmap1.webp", quality=86, method=6)
