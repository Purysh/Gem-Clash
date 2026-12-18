"""Turns cut parts (/tmp/art/<who>/*.png, see cut.py) into puppet assets: public/cast2d/<who>/<part>.webp.
All faces of one character share one canvas (aligned by the head's centre of mass) so they can be swapped in place.
python3 scripts/cast2d/build.py [who ...]   (from frontend/; no names = everyone) — also writes /tmp/art/<who>_rest.png, the rest pose from rig.json."""
import json, os, sys
import numpy as np
from PIL import Image
HERE = os.path.dirname(__file__)
OUT = os.path.join(HERE, "..", "..", "public", "cast2d")
FACES = ["head", "blink", "talk", "laugh", "wow", "sad"]
RIG = json.load(open(os.path.join(HERE, "..", "..", "src", "screens", "castRig.json")))

def faces(who):
    ims = {f: Image.open(f"/tmp/art/{who}/{f}.png") for f in FACES}
    W = max(i.width for i in ims.values()) + 16; H = max(i.height for i in ims.values()) + 16
    out = {}
    for f, im in ims.items():
        a = np.array(im)[..., 3] > 128
        ys, xs = np.nonzero(a)
        cx = xs.mean(); bottom = ys.max()
        c = Image.new("RGBA", (W, H))
        c.alpha_composite(im, (int(round(W / 2 - cx)), H - 8 - bottom))
        out[f] = c
    return out

def main():
    for who, rig in RIG.items():
        if len(sys.argv) > 1 and who not in sys.argv[1:]: continue
        os.makedirs(f"{OUT}/{who}", exist_ok=True)
        parts = faces(who)
        for p in rig["parts"]:
            if p["name"] != "head": parts[p["name"]] = Image.open(f"/tmp/art/{who}/{p['name']}.png")
        for extra in rig.get("extras", []):
            parts[extra] = Image.open(f"/tmp/art/{who}/{extra}.png")
        for n, im in parts.items():
            im.save(f"{OUT}/{who}/{n}.webp", quality=92, method=6)
        rest = Image.new("RGBA", (rig["w"], rig["h"]), (60, 30, 120, 255))
        for p in rig["parts"]:
            im = parts[p["name"]]
            k = p.get("scale", 1)
            im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
            px, py = round(p["pivot"][0] * k), round(p["pivot"][1] * k)
            big = Image.new("RGBA", (rig["w"] * 2, rig["h"] * 2))
            big.alpha_composite(im, (rig["w"] - px, rig["h"] - py))
            big = big.rotate(-p.get("rot", 0), center=(rig["w"], rig["h"]), resample=Image.BICUBIC)
            ax, ay = p["at"]
            rest.alpha_composite(big, (0, 0), (rig["w"] - ax, rig["h"] - ay, rig["w"] * 2 - ax, rig["h"] * 2 - ay))
        rest.convert("RGB").save(f"/tmp/art/{who}_rest.png")
        Image.open(f"/tmp/art/{who}/ref.png").save(f"{OUT}/{who}/full.webp", quality=92, method=6)
        h = parts["head"]; side = max(h.size); face = Image.new("RGBA", (side, side)); face.alpha_composite(h, ((side - h.width) // 2, side - h.height))
        face.resize((256, 256), Image.LANCZOS).save(f"{OUT}/{who}/face.webp", quality=92, method=6)
        print(who, {n: im.size for n, im in parts.items() if n in ("head",) or n not in FACES})

if __name__ == "__main__":
    main()
