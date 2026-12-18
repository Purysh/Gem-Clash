import os
from PIL import Image
from rembg import remove, new_session
S = new_session("isnet-general-use")
O = "/mnt/project-files/gem-clash/polish/gpt-menu/orig/"; OUT="/tmp/cut/out/"
J = {"match": {"logo": (300,5,650,160), "p_boy": (30,115,285,375)},
     "arena": {"dumbbell": (65,1045,210,1140), "ask": (755,1045,850,1140)},
     "road": {"r_frame": (45,495,205,655)}}
for src, items in J.items():
    im = Image.open(O+src+".png").convert("RGB")
    for name, box in items.items():
        c = im.crop(box); big = c.resize((c.width*3, c.height*3), Image.LANCZOS)
        remove(big, session=S).resize((c.width*2, c.height*2), Image.LANCZOS).save(OUT+name+".png")
# rectangular skill arts (no matte)
sk = Image.open(O+"skills.png").convert("RGB")
cols=[(84,342),(388,642),(690,946)]; rows=[(384,566),(786,968)]
names=[["bolt","flame","ice"],["leaf","hole","gold"]]
for r,(y0,y1) in enumerate(rows):
    for c,(x0,x1) in enumerate(cols):
        sk.crop((x0,y0,x1,y1)).save(OUT+"art_"+names[r][c]+".png")
