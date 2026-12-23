"""PNG renders -> webp for the app; full renders win over drafts. Also cuts the map and packs the rectangles."""
import sys,os,json,glob,numpy as np
from PIL import Image
S,DST=sys.argv[1],sys.argv[2];os.makedirs(DST,exist_ok=True);A=S+'/art/'
def src(n):
    f=S+'/final/'+n+'.png';return f if os.path.exists(f) else S+'/out/'+n+'.png'
def put(im,n,q=84):im.save(DST+'/'+n+'.webp',quality=q,method=5,alpha_quality=90)
def trim(im,m=6):
    b=im.getchannel('A').point(lambda v:255 if v>8 else 0).getbbox();return im.crop((max(0,b[0]-m),max(0,b[1]-m),min(im.width,b[2]+m),min(im.height,b[3]+m)))
for n in ('archive','workshop','dome','control'):
    im=Image.open(src(n)).convert('RGB');put(im,n,82);put(im.resize((960,540),3),n+'-s',70)
for n in ('c-desk','c-globe','c-globe-open','c-wall','c-orrery','c-orrery-open','c-cabinet','c-cabinet-open','c-panel','c-atlas','c-radio','c-morse','c-morse-down','c-exit','dawn','cover'):put(Image.open(src(n)).convert('RGB'),n)
c=Image.open(src('cover')).convert('RGB');put(c.resize((800,round(800*c.height/c.width)),3),'cover-s',80)
for n in ('s-lens','s-key','s-folder','s-lever'):put(trim(Image.open(src(n))),n,88)
for n in ('s-frame','s-ring0','s-ring1','s-ring2','s-cable-s','s-cable-t','s-knob','s-wheel','s-switch-up','s-switch-down'):put(Image.open(src(n)),n,88)
put(Image.open(A+'map.png').convert('RGB'),'map',86);put(Image.open(A+'blueprint.png').convert('RGB'),'blueprint',86);put(Image.open(A+'sky-far.jpg').convert('RGB'),'sky',84)
Image.open(A+'globe.jpg').convert('RGB').save(DST+'/globe.jpg',quality=88)
# torn pieces
m=np.asarray(Image.open(A+'map.png').convert('RGB')).astype(float);h,w=m.shape[:2];rng=np.random.default_rng(4)
def tear(x):
    y=np.arange(h);t=np.zeros(h)
    for f,a in ((3,16),(9,9),(31,4),(90,2),(260,1.1)):p=rng.uniform(-1,1,f+2);t+=np.interp(y/h*f,np.arange(f+2),p)*a
    return x+t
T1,T2=tear(600),tear(1165);X=np.arange(w)[None]
for n,l,r,x0,x1 in (('map_a',None,T1,0,640),('map_b',T1,T2,560,1210),('map_c',T2,None,1125,1825)):
    a=np.ones((h,w));rgb=m.copy()
    for e,s in ((l,1),(r,-1)):
        if e is None:continue
        d=(X-e[:,None])*s;a*=np.clip(d+.5,0,1);k=np.clip(1-d/9,0,1)[...,None]*.85;rgb=rgb*(1-k)+np.array([236,218,178])*k # bare fibre along the tear
    o=np.zeros((h,x1-x0,4),'uint8');c=min(x1,w)-x0;o[:,:c,:3]=np.clip(rgb[:,x0:x0+c],0,255);o[:,:c,3]=a[:,x0:x0+c]*255;put(Image.fromarray(o),n,88)
rect={os.path.basename(f)[:-5]:json.load(open(f)) for d in ('out','final') for f in sorted(glob.glob(S+'/'+d+'/*.json'))}
json.dump(rect,open(S+'/rects.json','w'));print(sum(os.path.getsize(f) for f in glob.glob(DST+'/*'))//1024,'KB')
