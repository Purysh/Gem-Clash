import numpy as np, cv2
from PIL import Image
HUE={0:356,1:26,2:52,3:118,4:285}
def hsv_of(im):
    a=np.asarray(im).astype(np.float32); rgb=a[...,:3]/255
    return cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV),a[...,3]/255
def to_img(H,S,V,A):
    rgb=cv2.cvtColor(np.dstack([H,S,V]).astype(np.float32),cv2.COLOR_HSV2RGB)
    return Image.fromarray(np.dstack([rgb*255,A*255]).clip(0,255).astype(np.uint8),'RGBA')
POLY={'knife':[(488,0),(494,12),(470,75),(430,140),(372,200),(305,252),(275,258),(250,248),(165,328),(150,345),(110,352),(85,335),(82,305),(105,288),(185,205),(195,185),(215,180),(238,172),(300,128),(380,68),(440,28)],
 'dagger':[(158,8),(212,8),(218,105),(266,116),(270,150),(242,166),(190,412),(180,412),(126,166),(100,150),(104,116),(152,105)]}
def strip(im,name):
    a=np.asarray(im).copy(); m=np.zeros(a.shape[:2],np.uint8)
    cv2.fillPoly(m,[np.array(POLY[name],np.int32)],1)
    m=cv2.GaussianBlur(m.astype(np.float32),(7,7),0)
    a[...,3]=(a[...,3]*m).astype(np.uint8); out=Image.fromarray(a,'RGBA'); return out.crop(out.getbbox())
def blade(im,slot):
    (H,S,V),A=(lambda h,a:((h[...,0],h[...,1],h[...,2]),a))(*hsv_of(im))
    th=HUE[slot]
    mb=np.clip((0.32-S)/0.12,0,1)*np.clip((V-0.45)/0.15,0,1)*(A>0.5)    # steel
    mg=np.zeros_like(A)               # glow rings (semi-transparent)
    Hn=np.where(mb>0,th,H); Sn=S*(1-mb)+mb*(0.62+0.25*(1-V)); Vn=V*(1-mb*0.08)
    gshift=(th-38)
    Hn=np.where(mg>0,(H+gshift*mg)%360,Hn)
    return to_img(Hn,Sn,Vn,A)
def shift(im,slot,base,lo,hi):
    (h,A)=hsv_of(im); H,S,V=h[...,0],h[...,1],h[...,2]
    d=np.minimum(np.abs(H-base),360-np.abs(H-base)); m=np.clip((40-d)/15,0,1)*np.clip((S-0.15)/0.15,0,1)
    nh=(H+HUE[slot]-base)%360
    Hn=np.degrees(np.angle(np.exp(1j*np.radians(H))*(1-m)+np.exp(1j*np.radians(nh))*m))%360
    gain={2:1.25,1:1.3,3:1.0}.get(slot,1.0)
    return to_img(Hn,np.clip(S*(1+0.15*m*(slot==1)),0,1),np.clip(V*(1+(gain-1)*m),0,1),A)
def square(im,size=256,pad=0.04,rot=0):
    if rot: im=im.rotate(rot,Image.BICUBIC,expand=True); im=im.crop(im.getbbox())
    W,H=im.size; s=size*(1-2*pad)/max(W,H); im=im.resize((max(1,round(W*s)),max(1,round(H*s))),Image.LANCZOS)
    sq=Image.new('RGBA',(size,size)); sq.alpha_composite(im,((size-im.width)//2,(size-im.height)//2)); return sq
kn=strip(Image.open('knife_c.png'),'knife')
def pommel(dg_full, kn_full):
    # the sheet cut the dagger's handle off at the card edge: finish it with the knife's own golden pommel
    import numpy as np
    S=4; w=74; h=62
    yy,xx=np.mgrid[0:h*S,0:w*S].astype(np.float32); u=(xx/(w*S)-0.5)*2; v=(yy/(h*S)-0.5)*2
    d=np.hypot(u,v)
    lit=np.clip(1-np.hypot(u+0.35,v+0.4)/1.25,0,1)            # light from the upper left
    stops=np.array([[122,58,6],[214,130,10],[255,196,40],[255,232,120]],np.float32)
    t=np.clip(lit*3.7,0,2.999); i=t.astype(int); f=(t-i)[...,None]
    rgb=stops[i]*(1-f)+stops[i+1]*f
    rgb=np.where((d>0.86)[...,None],np.array([96,44,8],np.float32),rgb)   # dark rim like the art
    al=np.clip((1-d)/0.03,0,1)*255
    ball=Image.fromarray(np.dstack([rgb,al]).astype(np.uint8),'RGBA').resize((w,h),Image.LANCZOS)
    up=46; out=Image.new('RGBA',(dg_full.width,dg_full.height+up)); out.alpha_composite(dg_full,(0,up))
    out.alpha_composite(ball,(185-w//2, up+26-ball.height))
    return out
_k=Image.open('knife_c.png'); _d=Image.open('dagger_c.png')
import numpy as _np
_m=_np.zeros((_d.height,_d.width),_np.uint8); cv2.fillPoly(_m,[_np.array(POLY['dagger'],_np.int32)],1)
_a=_np.asarray(_d).copy(); _a[...,3]=(_a[...,3]*cv2.GaussianBlur(_m.astype(_np.float32),(7,7),0)).astype(_np.uint8)
_km=_np.zeros((_k.height,_k.width),_np.uint8); cv2.fillPoly(_km,[_np.array(POLY['knife'],_np.int32)],1)
_ka=_np.asarray(_k).copy(); _ka[...,3]=(_ka[...,3]*cv2.GaussianBlur(_km.astype(_np.float32),(7,7),0)).astype(_np.uint8)
dg=pommel(Image.fromarray(_a,'RGBA'),Image.fromarray(_ka,'RGBA')); dg=dg.crop(dg.getbbox()); bm=Image.open('bomb_c.png'); lt=Image.open('light_c.png')
import os; os.makedirs('out',exist_ok=True)
for s in range(5):
    square(blade(kn,s),rot=7).save(f'out/knife_{s}.png')
    square(blade(dg,s)).save(f'out/dagger_{s}.png')
    square(shift(bm,s,283,0,0)).save(f'out/bomb3_{s}.png')
square(lt,pad=0.05).save('out/core3.png')
c=Image.new('RGBA',(5*260,3*260+260),(40,25,70,255))
for i,n in enumerate(['knife','dagger','bomb3']):
    for s in range(5): c.alpha_composite(Image.open(f'out/{n}_{s}.png'),(s*260,i*260))
c.alpha_composite(Image.open('out/core3.png'),(0,780)); c.save('sheet.png')
