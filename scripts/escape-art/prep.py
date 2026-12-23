import sys,numpy as np
from PIL import Image,ImageFilter,ImageDraw
from scipy.ndimage import gaussian_filter
A=sys.argv[1]; rng=np.random.default_rng(5)
def n(h,w,s):
    x=gaussian_filter(rng.standard_normal((h,w)),s);return x/x.std()
h,w=1100,1700
c=n(h,w,(40,110))*.5+n(h,w,(16,44))*.3+n(h,w,(6,14))*.16+n(h,w,2)*.05
y=np.linspace(0,1,h)[:,None]; g=np.clip(.35+c*.2+.25*np.exp(-((y-.55)/.25)**2),0,1)
im=np.array([10,18,34])*(1-g[...,None])+np.array([96,124,168])*g[...,None]
b=Image.new('L',(w,h),0);d=ImageDraw.Draw(b)
def bolt(x,y,ang,l,wd):
    for _ in range(int(l)):
        nx,ny=x+rng.normal(ang,1)*9,y+rng.uniform(6,16);d.line([(x,y),(nx,ny)],fill=255,width=max(1,int(wd)))
        x,y=nx,ny
        if rng.random()<.06 and wd>1.5:bolt(x,y,rng.normal(0,1.3),l*.35,wd*.5)
bolt(700,90,.05,62,5)
b=np.asarray(b)/255.;im+=(b+gaussian_filter(b,5)*1.6+gaussian_filter(b,60)*3.6)[...,None]*np.array([190,210,255])
mt=(.80+.06*np.sin(np.arange(w)/170)+.035*np.sin(np.arange(w)/61+1)+.012*np.sin(np.arange(w)/17))*h
im[np.mgrid[0:h,0:w][0]>mt]=[7,11,19]
Image.fromarray(np.clip(im,0,255).astype('uint8')).save(A+'/storm.jpg',quality=94)
Image.open(A+'/paper.png').resize((900,600)).save(A+'/map-blank.png')
Image.eval(Image.open(A+'/blueprint.png').convert('RGB').resize((750,550)),lambda v:int(v*.7)).save(A+'/blueprint-dim.png')
