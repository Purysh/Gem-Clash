import numpy as np, cv2, sys
from PIL import Image, ImageFilter
src = np.asarray(Image.open('/mnt/user-data/uploads/11edb13a-image.png').convert('RGB')).astype(np.float32)
boxes={'knife':(34,262,199,361),'dagger':(336,254,436,363),'bomb':(36,549,150,646),'light':(470,553,572,648)}
def cut(k,thr=26):
    x0,y0,x1,y1=boxes[k]; c=src[y0:y1,x0:x1]
    up=cv2.resize(c,None,fx=4,fy=4,interpolation=cv2.INTER_LANCZOS4); h,w=up.shape[:2]
    yy,xx=np.mgrid[0:h,0:w]; b=np.zeros((h,w),bool); m=8; b[:m]=b[-m:]=True; b[:,:m]=b[:,-m:]=True
    A=np.stack([xx[b],yy[b],np.ones(b.sum())],1); bg=np.zeros_like(up)
    for ch in range(3):
        co,*_=np.linalg.lstsq(A,up[...,ch][b],rcond=None); bg[...,ch]=co[0]*xx+co[1]*yy+co[2]
    d=np.linalg.norm(up-bg,axis=2); a=np.clip((d-thr)/45,0,1)
    hsv=cv2.cvtColor((up/255).astype(np.float32),cv2.COLOR_RGB2HSV)
    if k!='bomb': a=a*np.where((hsv[...,0]>235)&(hsv[...,0]<300)&(hsv[...,1]>0.3)&(hsv[...,2]<0.8),0,1)
    a=a*np.clip((hsv[...,2]-0.2)/0.12,0,1)
    ed=np.minimum.reduce([xx,yy,w-1-xx,h-1-yy]).astype(np.float32); a=a*np.clip((ed-6)/30,0,1)
    core=(a>0.35).astype(np.uint8); n,lab,st,_=cv2.connectedComponentsWithStats(core,8)
    big=1+np.argmax(st[1:,4]); keep=np.zeros_like(core)
    for i in range(1,n):
        if st[i,4]>0.01*st[big,4] and st[i,2]<0.95*w and st[i,3]<0.95*h or i==big: keep[lab==i]=1
    a=a*cv2.dilate(keep,np.ones((15,15),np.uint8))
    ff=(a>0.5).astype(np.uint8); fl=ff.copy(); cv2.floodFill(fl,np.zeros((h+2,w+2),np.uint8),(0,0),1); a[fl==0]=1
    al=a[...,None]; rgb=np.clip(np.where(al>0.02,(up-bg*(1-al))/np.maximum(al,0.02),0),0,255)
    im=Image.fromarray(np.dstack([rgb,a*255]).astype(np.uint8),'RGBA').filter(ImageFilter.UnsharpMask(2,60,2))
    return im.crop(im.getbbox())
for k in boxes: im=cut(k); im.save(k+'_c.png'); print(k,im.size)
c=Image.new('RGBA',(1800,450),(40,25,70,255)); x=10
for k in boxes:
    im=Image.open(k+'_c.png'); c.alpha_composite(im,(x,10)); x+=im.width+20
c.save('cut.png')
