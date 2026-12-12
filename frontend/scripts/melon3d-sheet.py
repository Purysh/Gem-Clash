"""Pack the 24 turntable renders of the 3D watermelon (render-melon.cjs) into public/fruits/melon3d.png (6x4 x 256 px),
scaled and placed to sit exactly where the painted gem_3 sits, with the same colour grade as the render preview."""
import sys
import numpy as np
from PIL import Image, ImageEnhance

# render params used for the committed sheet (pass as P='...' to render-melon.cjs)
MELON_PARAMS = '{"noenv":1,"tm":0,"n":11,"df":0.44,"cc":1,"cr":0.38,"r":0.7,"wa":0.1,"wf":5,"w2":0.006,"key":4.6,"kp":[-4.5,5,3],"rim":1.4,"hemi":1.4,"cy":0.85,"ly":0.1,"lc":[165,232,45],"le":[46,138,8],"lx":1.3,"bs":0.25,"stem":11036696}'

src_dir, ref_png, out = sys.argv[1], sys.argv[2], sys.argv[3]
ref = np.asarray(Image.open(ref_png).convert("RGBA"))[..., 3] > 128
ys, xs = np.nonzero(ref)
rw, rcx, rb = xs.max() - xs.min(), (xs.max() + xs.min()) / 2, ys.max()
fr = []
for k in range(24):
    b = Image.open(f"{src_dir}/{k:02d}.png").convert("RGBA")
    al = b.getchannel("A")
    c = ImageEnhance.Color(b.convert("RGB")).enhance(1.45)
    c = ImageEnhance.Contrast(ImageEnhance.Brightness(c).enhance(1.12)).enhance(1.1)
    b = c.convert("RGBA")
    b.putalpha(al)
    fr.append(b)
a = np.asarray(fr[0])[..., 3] > 128
ys, xs = np.nonzero(a)
w = max(np.ptp(r.nonzero()[0]) if r.any() else 0 for r in a[ys.min() + 40:])
row = a[ys.min() + 40:]
widest = max(range(len(row)), key=lambda i: np.ptp(row[i].nonzero()[0]) if row[i].any() else 0)
cx = (lambda n: (n.max() + n.min()) / 2)(row[widest].nonzero()[0])
sc, bottom = rw / w, ys.max()
S = fr[0].width
sheet = Image.new("RGBA", (256 * 6, 256 * 4))
for k, b in enumerate(fr):
    s = b.resize((round(S * sc), round(S * sc)), Image.LANCZOS)
    t = Image.new("RGBA", (256, 256))
    t.alpha_composite(s, (round(rcx - cx * sc), round(rb - bottom * sc)))
    sheet.paste(t, ((k % 6) * 256, (k // 6) * 256))
sheet.save(out, optimize=True)
