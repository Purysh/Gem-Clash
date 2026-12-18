import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFilter
O="/mnt/project-files/gem-clash/polish/gpt-menu/orig/"; OUT="/tmp/cut/out/"
# alpha boost for weak mattes
for n in ["t_quests","t_skills","ask","r_frame","logo"]:
    im=np.array(Image.open(OUT+n+".png")).astype(float); a=im[...,3]/255
    a=np.clip((a-0.12)*5,0,1); im[...,3]=a*255
    # restore colour from raw (rembg keeps RGB) 
    Image.fromarray(im.astype('uint8')).save(OUT+n+".png")
# portrait: ring circle + hair above
ar=Image.open(O+"arena.png").convert("RGB")
box=(225,495,700,975); c=ar.crop(box)
rb=Image.open(OUT+"portrait.png").resize((475,435)).split()[3]
m=Image.new("L",c.size,0); d=ImageDraw.Draw(m)
cx,cy,r=460-225,748-495,226
d.ellipse((cx-r,cy-r,cx+r,cy+r),fill=255)
top=Image.new("L",c.size,0); top.paste(rb.crop((0,0,475,cy-40)),(0,0))
m=Image.fromarray(np.maximum(np.array(m),np.array(top))).filter(ImageFilter.GaussianBlur(1))
c.putalpha(m); c.save(OUT+"portrait.png")
# skill art fixes
a=cv2.imread(OUT+"art_bolt.png"); mk=np.zeros(a.shape[:2],np.uint8); cv2.fillPoly(mk,[np.array([[20,0],[230,0],[230,10],[40,48],[20,40]])],255); mk=cv2.dilate(mk,np.ones((7,7)))
cv2.imwrite(OUT+"art_bolt.png",cv2.inpaint(a,mk,9,cv2.INPAINT_TELEA))
a=cv2.imread(OUT+"art_gold.png"); mk=np.zeros(a.shape[:2],np.uint8); cv2.rectangle(mk,(96,72),(160,140),255,-1); cv2.rectangle(mk,(38,130),(222,178),255,-1)
cv2.imwrite(OUT+"art_gold_try.png",cv2.inpaint(a,mk,9,cv2.INPAINT_TELEA))
rd=Image.open(O+"road.png").convert("RGB").crop((676,396,812,496)).resize((258,182),Image.LANCZOS); rd.save(OUT+"art_hole.png")
