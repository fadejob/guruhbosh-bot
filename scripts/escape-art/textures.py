"""Paper and globe textures. numpy + pillow; lines come from SVG (see lines.mjs)."""
import json,sys,math
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
from scipy.ndimage import gaussian_filter,map_coordinates
A,PH=sys.argv[1],sys.argv[2]
rng=np.random.default_rng(11)
def noise(h,w,s):
    n=gaussian_filter(rng.standard_normal((h,w)),s,mode='wrap'); return n/n.std()
def paper(w,h,base=(222,198,150),dark=(120,82,42)):
    n=noise(h,w,90)*.5+noise(h,w,22)*.28+noise(h,w,5)*.16+noise(h,w,1)*.12
    y,x=np.mgrid[0:h,0:w]; e=np.minimum(np.minimum(x,w-x),np.minimum(y,h-y))/min(w,h)
    t=np.clip(.2+n*.11+.5*np.exp(-e/.045),0,1)
    im=np.array(base)*(1-t[...,None])+np.array(dark)*t[...,None]
    f=noise(h,w,(1,9))*2.2+noise(h,w,(9,1))*1.6
    im+=f[...,None]
    for _ in range(70):
        cx,cy,r=rng.uniform(0,w),rng.uniform(0,h),rng.uniform(1.5,7)
        y0,y1,x0,x1=int(max(0,cy-r*3)),int(min(h,cy+r*3)),int(max(0,cx-r*3)),int(min(w,cx+r*3))
        d=np.hypot(x[y0:y1,x0:x1]-cx,y[y0:y1,x0:x1]-cy); im[y0:y1,x0:x1]*=(1-.35*np.exp(-(d/r)**2))[...,None]
    # creases
    for c in (w*.34,w*.67):
        im*=(1-.16*np.exp(-((x-c)/3)**2))[...,None]; im+= (22*np.exp(-((x-c-6)/4)**2))[...,None]
    im*=(1-.13*np.exp(-((y-h*.5)/3)**2))[...,None]
    return Image.fromarray(np.clip(im,0,255).astype('uint8'))
paper(1800,1200).save(A+'/paper.png')
paper(2000,2600,(205,182,138),(92,62,32)).save(A+'/paper-tall.png')
# globe
W,H=4096,2048
n=noise(H//2,W//2,40)*.5+noise(H//2,W//2,9)*.3+noise(H//2,W//2,2)*.2
n=np.asarray(Image.fromarray(n.astype('float32')).resize((W,H)))
sea=np.array([70,92,78])+n[...,None]*8; land=np.array([206,172,112])+n[...,None]*15
m=Image.new('L',(W,H),0); d=ImageDraw.Draw(m)
for f in json.load(open(PH+'/land.json'))['features']:
    g=f['geometry']; ps=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
    for p in ps:
        d.polygon([((a+180)/360*W,(90-b)/180*H) for a,b in p[0]],fill=255)
        for r in p[1:]: d.polygon([((a+180)/360*W,(90-b)/180*H) for a,b in r],fill=0)
M=np.asarray(m)/255.; S=gaussian_filter(M,1.2)
im=sea*(1-S[...,None])+land*S[...,None]
halo=np.clip(gaussian_filter(M,14)*2,0,1)*(1-S); im+=halo[...,None]*np.array([38,30,10])
hatch=(np.mgrid[0:H,0:W][0]%7<2); hx=np.clip(gaussian_filter(M,9)*3,0,1)*(1-S)*hatch; im-=hx[...,None]*26
edge=np.hypot(*np.gradient(S)); im*=(1-np.clip(edge*2.2,0,.8))[...,None]
im=Image.fromarray(np.clip(im,0,255).astype('uint8')); d=ImageDraw.Draw(im,'RGBA')
for lon in range(0,360,15): d.line([(lon/360*W,0),(lon/360*W,H)],fill=(60,34,14,110 if lon%45 else 190),width=2)
for lat in range(15,180,15): d.line([(0,lat/180*H),(W,lat/180*H)],fill=(60,34,14,110 if lat!=90 else 210),width=2 if lat!=90 else 5)
# the station: a brass star with a red heart in the Pamirs
lon,lat=72.5,38.5; cx,cy=(lon+180)/360*W,(90-lat)/180*H
def star(r1,r2,c):
    d.polygon([(cx+(r1 if i%2==0 else r2)*math.sin(i*math.pi/8)/math.cos(math.radians(lat)),cy-(r1 if i%2==0 else r2)*math.cos(i*math.pi/8)) for i in range(16)],fill=c)
star(66,24,(40,20,6,255)); star(58,20,(240,192,86,255)); d.ellipse([cx-20,cy-16,cx+20,cy+16],fill=(190,24,30,255))
im.save(A+'/globe.jpg',quality=93)
print('ok')
