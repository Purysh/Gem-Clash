"""Board art for the web: public/fruits/*.png (generator output, kept as the source) -> *.webp next to it.
The game loads only the WebP copies (about 3.5x lighter). Run after any script that rewrites the PNGs:
    python3 scripts/fruits-webp.py
"""
import glob, os
from PIL import Image

here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "fruits")
src = dst = 0
for f in sorted(glob.glob(os.path.join(here, "*.png"))):
    out = f[:-4] + ".webp"
    light = os.path.basename(f).startswith(("lit_", "shd_"))  # faint overlays: a lighter copy is enough
    Image.open(f).convert("RGBA").save(out, "WEBP", quality=60 if light else 90, method=6, alpha_quality=70 if light else 95)
    src += os.path.getsize(f)
    dst += os.path.getsize(out)
print(f"{src/1e6:.1f} MB png -> {dst/1e6:.1f} MB webp")
