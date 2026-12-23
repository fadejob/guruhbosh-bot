import sys,numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
A=sys.argv[1];rng=np.random.default_rng(21)
def fbm(h,w,s0,k=6,ax=1):
    o=0;a=1
    for i in range(k):
        s=s0/2**i
        if s<.7:break
        n=G(rng.standard_normal((h,w)),(s,s*ax));o=o+a*n/n.std();a*=.55
    return o/np.std(o)
def stars(h,w,n,mn,mx,pw=3.2):
    im=np.zeros((h,w,3));y=rng.uniform(4,h-5,n);x=rng.uniform(4,w-5,n);b=mn+(mx-mn)*rng.random(n)**pw
    c=np.array([[1,.86,.72],[1,.97,.92],[.8,.88,1],[.72,.82,1]])[rng.integers(0,4,n)]
    for i in range(n):
        r=.55+b[i]**.4*.5;R=int(3+r*3);X,Y=int(x[i]),int(y[i]);yy,xx=np.mgrid[-R:R+1,-R:R+1];
        if Y-R<0 or X-R<0 or Y+R>=h or X+R>=w:continue
        g=np.exp(-((xx-(x[i]-X))**2+(yy-(y[i]-Y))**2)/(2*r*r));im[Y-R:Y+R+1,X-R:X+R+1]+=(g*b[i])[...,None]*c[i]
    return im
def milky(h,w,ang,n,out,wd=.13,k=1.):
    y,x=np.mgrid[0:h,0:w]/h;x=x-w/h/2;y=y-.5;c,s=np.cos(ang),np.sin(ang);u=x*c+y*s;v=-x*s+y*c
    f=fbm(h,w,h/9);g=fbm(h,w,h/22);v=v+f*.018
    band=np.exp(-(v/wd)**2);core=np.exp(-(v/(wd*.45))**2)*np.exp(-((u-.05)/.45)**2)
    dust=np.clip(.5+.55*fbm(h,w,h/16)+.35*g,0,1.6)*np.exp(-((v+.012)/(wd*.42))**2)
    L=band*(.42+.16*g)+core*(.75+.2*f);L=np.clip(L,0,None)*np.exp(-dust*1.5)
    im=np.array([7,12,26])[None,None]+np.clip(v*-14+10,0,24)[...,None]*np.array([.2,.42,.6])
    im=im+L[...,None]*np.array([150,138,142])*k+(core*np.exp(-dust))[...,None]*np.array([70,34,18])*k
    neb=np.clip(fbm(h,w,h/30)-1.6,0,1)*band;im+=G(neb,3)[...,None]*np.array([120,24,60])*k
    im+=stars(h,w,n,14,70,2)+stars(h,w,n//9,60,330,5)
    dens=rng.random((h,w))<(.02*band+.01*core);im+=G(dens.astype(float),.7)[...,None]*130*k
    Image.fromarray(np.clip(im,0,255).astype('uint8')).save(A+'/'+out,quality=93);return im
milky(2400,2400,radians:=np.deg2rad(-68),5200,'milky.jpg')
milky(1600,2400,np.deg2rad(-24),0,'sky-far.jpg',.17,.62)
# dawn over the snow
h,w=1500,3000;y=np.linspace(0,1,h)[:,None];x=np.linspace(0,1,w)[None]
sk=np.array([58,86,140])*(1-y[...,None])**1.6+np.array([255,176,96])*(np.exp(-((y-.66)/.24)**2))[...,None]*.95+np.array([130,90,120])*np.exp(-((y-.35)/.2)**2)[...,None]*.5
sk=np.broadcast_to(sk,(h,w,3)).copy();sx,sy=.545,.60;d=np.hypot((x-sx)*2,(y-sy))
cl=np.clip(fbm(h,w,60,6,3.2)*.5+.25-.9*np.abs(y-.38),0,1);sk=sk*(1-cl[...,None]*.6)+cl[...,None]*(np.array([92,82,110])*.6+np.array([255,150,86])*np.exp(-d/.3)[...,None]*1.1)
sk+=np.exp(-(d/.035)**2)[...,None]*400+np.exp(-d/.13)[...,None]*np.array([200,140,80])

def ridged(h,w,s0,k=7,seed=1,ax=1):
    r=np.random.default_rng(seed);o=0;a=1;p=1
    for i in range(k):
        q=s0/2**i
        if q<.8:break
        n=G(r.standard_normal((h,w)),(q,q*ax));n=1-np.abs(n/n.std())/2.2;o=o+a*n*p;p=np.clip(n,0,1);a*=.52
    return (o-o.min())/(o.max()-o.min())
def ridge(base,amp,seed,s0,lit,sh,haze):
    # a heightfield seen from the front: far rows first
    H=ridged(700,w,s0,7,seed);n=700;col=np.zeros((h,w,3))+np.nan;H=H*np.clip(np.linspace(1.1,.55,n),0,1)[:,None]*np.clip(np.arange(n)/170,0,1)[:,None]**.8;e=np.random.default_rng(seed+5).standard_normal(w);e=G(e,w/26);e=e/e.std();e2=G(np.random.default_rng(seed+6).standard_normal(w),w/80);H=H*np.clip(.62+.3*e+.16*e2/e2.std(),.2,1.25);top=np.full(w,base+.162)
    gx=np.gradient(H,axis=1)*w;gy=np.gradient(H,axis=0)*n
    for j in range(n-1,-1,-1):
        d=j/n;yy=(base+(.30*(1-0)-.30)*0+.0+.16*d-amp*H[n-1-j]);hh=n-1-j
        sun=np.tanh((sx-x[0])*14);L=np.clip(.42-gx[hh]*.16*sun-gy[hh]*.05,0,1)
        c=np.array(sh)*(1-L[:,None])+np.array(lit)*L[:,None];hz=haze*(1-d*.6)
        c=c*(1-hz)+np.array([238,168,122])*hz
        t=np.clip(yy*h,0,h-1).astype(int);b=np.minimum((top*h).astype(int),h)
        for X in np.nonzero(t<b)[0]:col[t[X]:b[X],X]=c[X]
        top=np.minimum(top,yy)
    q=np.isnan(col[...,0])&(np.arange(h)[:,None]>h*(base+.05));col[q]=np.array([196,176,186])
    m=~np.isnan(col[...,0]);
    f=np.where(m[...,None],col,sk);f=G(f,(.7,.7,0));sk[:]=np.where(m[...,None],f,sk)
ridge(.68,.24,4,150,(255,196,150),(86,96,142),.38);ridge(.735,.13,9,120,(255,208,166),(56,72,120),.12)
Image.fromarray(np.clip(sk,0,255).astype('uint8')).save(A+'/dawn.jpg',quality=93)
a=Image.open(A+'/milky.jpg').resize((620,620));b=Image.open(A+'/sky-far.jpg').resize((620,413));c=Image.open(A+'/dawn.jpg').resize((900,450));s=Image.new('RGB',(1540,1080));s.paste(a,(0,0));s.paste(b,(0,630));s.paste(c,(630,0));s.save(A+'/skies.jpg')
