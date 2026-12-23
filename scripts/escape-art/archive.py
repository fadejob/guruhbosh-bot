from lib import *
import sys
SY=signs()
RINGS=[('crescent','star','cross','sun','triangle','hourglass','arrow','ring'),('sun','triangle','ring','arrow','star','crescent','cross','hourglass'),('hourglass','cross','arrow','ring','crescent','sun','star','triangle')]
RR=[(.335,.45),(.21,.325),(.09,.2)]
def ring(i,parent=None,loc=(0,0,0)):
    """One turning ring, face up (+z), outer to inner. The first sign stands at the top."""
    a,b=RR[i];e=D.objects.new('ring%d'%i,None);bpy.context.collection.objects.link(e);e.location=loc;e.parent=parent
    m=[brass(),brass2(),brass()][i]
    hoop('r',a+.003,b-.003,.03,(0,0,0),m,parent=e,bev=.006);z=.0155
    hoop('g',a+.012,a+.016,.002,(0,0,z),iron(),parent=e,bev=0);hoop('g',b-.016,b-.012,.002,(0,0,z),iron(),parent=e,bev=0)
    c=(a+b)/2;w=(b-a)*.62
    for k,s in enumerate(RINGS[i]):
        t=k*pi/4;p=(sin(t)*c,cos(t)*c,z)
        cyl('d',w*.66,.003,p,flat('dark',(.02,.032,.026),.35,.6),parent=e,bev=.001)
        shape('s',SY[s],.006,flat('gold',(.95,.72,.32),.22,1),(p[0],p[1],z+.003),(0,0,-t),w*.98,parent=e,bev=.0008)
        t+=pi/8;
        for q in ((c,.0075),(c-w*.42,.004),(c+w*.42,.004)):cyl('n',q[1],.006,(sin(t)*q[0],cos(t)*q[0],z+.001),brass2(),parent=e,seg=24,bev=.002)
        for u in range(1,8):
            v=k*pi/4+u*pi/32;hoop
            box('t',(.0018,.012 if u!=4 else .02,.002),(sin(v)*(b-.024),cos(v)*(b-.024),z),iron(),0,(0,0,-v),e)
    return e
def disc_frame(e):
    """The fixed body round the rings, face up."""
    hoop('f',.455,.52,.06,(0,0,-.005),flat('dkgreen',(.02,.06,.042),.35,.5,bump=.1,wear=.5),parent=e,bev=.012);hoop('f2',.455,.468,.068,(0,0,0),brass(),parent=e);hoop('f3',.507,.525,.068,(0,0,0),brass(),parent=e)
    cyl('back',.5,.02,(0,0,-.03),iron(),parent=e)
    cyl('hub',.082,.05,(0,0,0),brass(),parent=e,bev=.012);cyl('hub2',.05,.07,(0,0,0),flat('ruby',(.22,.012,.01),.12,0,coat=1),parent=e,bev=.02)
    for k in range(12):
        t=k*pi/6+pi/12;cyl('sc',.009,.02,(sin(t)*.488,cos(t)*.488,.025),brass2(),parent=e,seg=24)
    # the pointer at the top
    shape('ptr',[[(0,-.075),(.034,.035),(-.034,.035)]],.02,flat('gold',(.95,.72,.32),.22,1),(0,.495,.034),parent=e,bev=.003)
def astrolabe(loc,scale,angles=(1,2.6,4.2),rings=True):
    e=D.objects.new('astro',None);bpy.context.collection.objects.link(e);e.location=loc;e.rotation_euler=FRONT;e.scale=(scale,)*3
    disc_frame(e)
    if rings:
        for i in range(3):ring(i,e).rotation_euler.z=-angles[i]
    return e
def globe(loc,r,turn,sphere=True,hatch=False,drop=1.0,foot=True):
    e=D.objects.new('globe',None);bpy.context.collection.objects.link(e);e.location=loc
    w=pbr('walnut','dark_wood',.8,(.6,.62,.5),.5)
    if sphere:
        o=ball('sphere',r,(0,0,0),picture('earth',ART+'/globe.jpg',.38),e);o.rotation_euler=(radians(18),0,radians(turn))
    hoop('mer',r*1.05,r*1.16,r*.07,(0,0,0),brass(),FRONT,parent=e)
    for k in range(72):
        t=k*pi/36;box('t',(r*.006,r*.006,r*(.035 if k%6 else .06)),(sin(t)*r*1.12,-r*.036,cos(t)*r*1.12),iron(),0,(0,t,0),e)
    for s in (1,-1):cyl('pin',r*.05,r*.14,(0,0,s*r*1.06),brass2(),parent=e)
    # stand
    k=e;e=D.objects.new('stand',None);bpy.context.collection.objects.link(e);e.parent=k;e.location=(0,0,1.06*r*(drop-1));e.scale=(1,1,drop)
    lathe('st',[(0,-1.9*r),(r*.5,-1.9*r),(r*.52,-1.84*r),(r*.44,-1.78*r),(r*.2,-1.7*r),(r*.12,-1.6*r),(r*.2,-1.5*r),(r*.12,-1.4*r),(r*.1,-1.28*r),(r*.2,-1.2*r),(r*.14,-1.14*r),(0,-1.14*r)],(0,0,0),w,parent=e)
    if not foot:return k
    lathe('b',[(0,-2.42*r),(r*.95,-2.42*r),(r*1.0,-2.36*r),(r*.95,-2.3*r),(r*.9,-2.28*r),(r*.9,-2.02*r),(r*.95,-1.98*r),(r*.92,-1.92*r),(r*.5,-1.88*r),(0,-1.88*r)],(0,0,0),w,parent=e)
    hoop('br',r*.9,r*.915,r*.03,(0,0,-2.05*r),brass(),parent=e);hoop('br',r*.9,r*.915,r*.03,(0,0,-2.25*r),brass(),parent=e)
    return e
def books(x,y,z,w,rot=0,seed=1):
    random.seed(seed);cols=[(.12,.035,.02),(.03,.07,.045),(.16,.09,.035),(.03,.04,.075),(.2,.14,.08),(.07,.03,.025)];p=0
    while p<w-.03:
        t=random.uniform(.022,.055);h=random.uniform(.2,.29);d=random.uniform(.15,.2)
        if random.random()<.06:p+=random.uniform(.04,.12);continue
        c=random.choice(cols);m=flat('bk%d'%cols.index(c),c,.55,bump=.25,scale=60);lx=p+t/2
        M=Matrix.Translation((x,y,z))@Matrix.Rotation(rot,4,'Z')
        o=box('bk',(t,d,h),M@Vector((lx,0,h/2)),m,.005,(0,random.uniform(-.03,.03) if random.random()<.8 else .16,rot))
        for q in (.2,.8):
            if random.random()<.7:box('bd',(t*1.03,.004,.006),M@Vector((lx,-d/2,h*q)),flat('gilt',(.7,.48,.2),.35,1),0,(0,0,rot))
        p+=t+.002
def sky_window(x,z,w,h,y,depth=.3,rain=True):
    """Tall window in the back wall with the storm behind it."""
    fr=pbr('frame','dark_wood',.7,(.42,.62,.5),.6)
    g=flat('glass',(1,1,1),.03);g.node_tree.nodes['Principled BSDF'].inputs['Transmission Weight'].default_value=1;g.node_tree.nodes['Principled BSDF'].inputs['IOR'].default_value=1.05
    for s in (-1,1):box('jm',(.09,depth,h+.18),(x+s*(w/2+.045),y,z),fr,.012)
    for s in (-1,1):box('jm',(w+.36,depth+.1 if s<0 else depth,.09),(x,y-(.05 if s<0 else 0),z+s*(h/2+.045)),fr,.012)
    for i in (-1,0,1):box('mu',(.035,.05,h),(x+i*w/4,y+.05,z),fr,.008)
    for i in (-1,0,1):box('mu',(w,.05,.035),(x,y+.05,z+i*h/4),fr,.008)
    plane('gl',w,h,(x,y+.06,z),g,FRONT)
def storm(x,y,z,w,h,power=1.5):
    plane('storm',w,h,(x,y,z),picture('storm',ART+'/storm.jpg',1,power),FRONT)
def room(w,d,h,wall,floor,ceil):
    """Open towards the camera: floor, back and side walls, ceiling. Back wall at y=0."""
    box('floor',(w+.4,d+3,.1),(0,-d/2-.8,-.05),floor,0);box('ceil',(w+.4,d+3,.1),(0,-d/2-.8,h+.05),ceil,0)
    for s in (-1,1):box('side',(.2,d+3,h),(s*(w/2+.1),-d/2-.8,h/2),wall,0)
def door_wood(x,y,z0=0,w=1.0,h=2.25):
    m=pbr('doorw','dark_wood',.9,(.3,.62,.5),.6);f=pbr('frame','dark_wood',.7,(.42,.62,.5),.6)
    box('dr',(w,.07,h),(x,y,z0+h/2),m,.006)
    for px in (-.25,.25):
        for pz,ph in ((.29,.36),(.72,.4)):
            box('pn',(w*.36,.03,h*ph),(x+px*w,y-.035,z0+h*pz),m,.02);box('pn2',(w*.29,.03,h*ph-.09),(x+px*w,y-.05,z0+h*pz),m,.014)
    for s in (-1,1):box('fr',(.12,.16,h+.12),(x+s*(w/2+.06),y-.02,z0+h/2+.06),f,.015)
    box('fr',(w+.4,.2,.14),(x,y-.03,z0+h+.09),f,.02)
    box('pl',(.06,.012,.24),(x+w*.41,y-.042,z0+1.02),brass(),.004);cyl('kn',.032,.03,(x+w*.41,y-.09,z0+1.07),brass2(),FRONT,.012);cyl('kn',.012,.06,(x+w*.41,y-.06,z0+1.07),brass(),FRONT)
def frame_pic(loc,w,h,tex,rot=FRONT,parent=None):
    e=D.objects.new('fp',None);bpy.context.collection.objects.link(e);e.location=loc;e.rotation_euler=rot;e.parent=parent
    m=pbr('frgold','dark_wood',.6,(.8,.85,.55),.45);t=.075
    for s in (-1,1):
        box('f',(w+2*t,t,.05),(0,s*(h/2+t/2),0),m,.016,parent=e);box('f',(t,h+2*t,.05),(s*(w/2+t/2),0,0),m,.016,parent=e)
        box('f',(w+.02,.014,.056),(0,s*(h/2+.004),.004),brass(),.004,parent=e);box('f',(.014,h+.02,.056),(s*(w/2+.004),0,.004),brass(),.004,parent=e)
    plane('pic',w,h,(0,0,.006),picture('pic'+tex,ART+'/'+tex,.8),parent=e);box('bk',(w+t,h+t,.02),(0,0,-.012),pbr('walnut','dark_wood',.8,(.6,.62,.5),.5),0,parent=e);return e
WALL=lambda:pbr('wall','worn_plaster_wall',2.2,(.2,.36,.29),.9)
def scene():
    reset();W,Dp,H=7.4,4.8,3.7
    fl=pbr('parq','herringbone_parquet',1.6,(.62,.5,.42),.62);ce=pbr('ceil','dark_wooden_planks',2,(.34,.42,.38),.9);wd=pbr('wains','dark_wood',1.1,(.42,.5,.42),.6)
    room(W,Dp,H,WALL(),fl,ce)
    wx,wz,ww,wh=2.72,1.98,1.24,2.3 # window
    dx=-2.95
    # back wall in pieces round the window
    box('bw',(wx-ww/2+W/2-.0,.2,H),((wx-ww/2-W/2)/2,.1,H/2),WALL(),0);box('bw',(W/2-wx-ww/2,.2,H),((W/2+wx+ww/2)/2,.1,H/2),WALL(),0)
    box('bw',(ww,.2,wz-wh/2),(wx,.1,(wz-wh/2)/2),WALL(),0);box('bw',(ww,.2,H-wz-wh/2),(wx,.1,(H+wz+wh/2)/2),WALL(),0)
    sky_window(wx,wz,ww,wh,.05);storm(wx+1.2,4,2.6,11,7,1.6)
    # wainscot, rails, cornice, beams
    a,b=dx+.65,W/2
    box('wa',(b-a,.05,1.0),((a+b)/2,-.02,.5),wd,.004);box('rl',(b-a,.1,.06),((a+b)/2,-.045,1.02),wd,.014);box('sk',(b-a,.08,.17),((a+b)/2,-.04,.085),wd,.014)
    n=9
    for i in range(n):x=a+(i+.5)*(b-a)/n;box('pp',((b-a)/n-.12,.03,.6),(x,-.05,.58),wd,.016)
    box('co',(W,.16,.2),(0,-.08,H-.1),wd,.05)
    for i in range(6):box('bm',(.2,Dp+3,.24),(-3.1+i*1.24,-Dp/2,H-.12),wd,.02)
    door_wood(dx,-.03);spot('door',(dx-.5,-.1,0),(dx+.5,-.1,2.25))
    globe((-1.62,-1.02,1.2),.36,-160,drop=1.45);spot('globe',(-2.0,-1.3,.33),(-1.22,-1.3,1.63))
    # desk
    load('ClassicConsole_01',(.12,-1.0,0),0,(1.32,1.45,.93));dz=.886
    spot('desk',(-.86,-1.4,.55),(1.1,-1.4,1.02))
    l=load('industrial_pipe_lamp',(-.62,-.86,dz),radians(-52),1.45);spot('lamp',(-.72,-1,1.25),(-.45,-1,1.42))
    lb=parts(l);em=flat('bulb',(1,.7,.4),.3,emit=(1,.55,.22),power=30)
    for k,o in lb.items():
        if 'bulb' in k:o.data.materials.clear();o.data.materials.append(em)
    lamp('POINT',(-.52,-.98,dz+.40),20,(1,.58,.26),.03)
    f=load('binder_notebook',(-.13,-1.18,dz),radians(8),1.55,only=['closed']);
    for o in parts(f).values():
        if o.type=='MESH':o.location.x-=.345
    g=load('magnifying_glass_01',(.5,-1.36,dz+.02),(radians(-90),0,radians(-52)),1.7)
    book=[load('book_encyclopedia_set_01',(.42,-.8,dz),0,1,only=['book%02d'%k for k in range(1,14)])]
    load('mantel_clock_01',(.88,-.86,dz),radians(-14),1.2);load('seadogs_compass',(.86,-1.24,dz),radians(20),1.5)
    for i,(x,y,r) in enumerate(((.12,-1.02,.3),(.2,-1.28,-.2))):plane('pp%d'%i,.42,.3,(x+.1,y,dz+.002+i*.001),picture('ppr%d'%i,ART+('/map-blank.png' if i else '/blueprint-dim.png')),(0,0,r))
    # wall chart
    frame_pic((.12,-.06,2.12),1.02,1.326,'chart.png');spot('wallmap',(-.47,-.1,1.38),(.71,-.1,2.86))
    # commode with the ring mechanism
    tint(load('GothicCommode_01',(1.62,-.42,0),0,(.92,1,.78)),(.6,.66,.58));cz=.944
    box('case',(.86,.42,.2),(1.62,-.42,cz+.1),flat('dkgreen',(.02,.06,.042),.35,.5,bump=.1,wear=.5),.012)
    box('dw',(.6,.02,.12),(1.62,-.64,cz+.1),brass(),.008);cyl('k',.02,.04,(1.62,-.67,cz+.1),brass2(),FRONT)
    astrolabe((1.62,-.5,cz+.2+.5*.84),.84);spot('orrery',(1.17,-.6,cz),(2.07,-.6,cz+1.05))
    for s in (-1,1):box('br',(.05,.05,.5),(1.62+s*.2,-.38,cz+.42),brass(),.01)
    # shelves
    for i,y in enumerate((-1.35,-2.75)):
        for s in (-1,1):
            if s<0 and i==0:pass
            tint(load('wooden_bookshelf_worn',(s*3.38,y-.3 if s<0 else y,0),s*pi/2*-1,(1,1,1.35)),(.3,.24,.18))
            for k in range(6):
                books(s*3.42-(0),(y-.3 if s<0 else y)+s*.6*(1),.14*1.35+k*.327*1.35,1.2,-s*pi/2,seed=i*10+k+(50 if s>0 else 0))
    tint(load('ArmChair_01',(-2.35,-2.35,0),radians(48),1.0),(.16,.34,.25));load('vintage_suitcase',(2.55,-.95,0),radians(-12),.85,only=['01_bottom','01_top','01_handle','01_clasp'])
    tint(load('vintage_grandfather_clock_01',(-.98,-.24,0),0,1.12),(.6,.62,.52))
    load('brass_candleholders',(-2.0,-.22,0),0,1.7,only=['03'])
    for i,(x,y,r) in enumerate(((-.9,-2.4,.5),(.6,-2.2,-.7),(1.2,-2.7,.2))):plane('fl%d'%i,.4,.29,(x,y,.004),picture('flr%d'%i,ART+'/map-blank.png'),(0,0,r))
    # light: storm through the window, desk lamp, warm wall lamp, faint fill
    lamp('AREA',(wx,.35,2.3),260,(.42,.62,1),(1.2,2.2),(.6,-3,0));lamp('AREA',(0,-4.6,3.4),70,(.5,.68,.85),3,(0,-1,1.2))
    for x in (-2.12,1.02):
        load('industrial_wall_lamp',(x if x>0 else -1.98,-.03,2.42),0,1.0);lamp('POINT',((x if x>0 else -1.98),-.24,2.36),15,(1,.6,.28),.06)
    lamp('SPOT',(1.6,-2.2,3.3),130,(1,.74,.45),.15,(1.62,-.5,1.5),34);lamp('SPOT',(-1.4,-2.8,3.4),120,(1,.76,.5),.15,(-1.62,-1,1.0),30);lamp('SPOT',(.1,-2.6,3.4),100,(1,.8,.55),.2,(.12,0,2.1),34)
    lamp('SPOT',(-2.7,-2.4,3.3),70,(.8,.9,.8),.2,(-2.95,0,1.1),40)
    haze((W,Dp+1.5,H),(0,-Dp/2,H/2),.011)
    cam((0,-5.3,2.02),(0,0,1.5),21.8)
def back(mat,y=.3,w=6):plane('back',w,w,(0,y,0),mat,FRONT)

def dark():
    bpy.context.scene.world.node_tree.nodes['Background'].inputs[1].default_value=.6
def desk_top():
    reset();dark()
    box('top',(3.4,3.6,.05),(0,.2,-.025),pbr('deskw','walnut_veneer',.9,(.5,.36,.27),.7),.01);box('lth',(1.25,1.12,.004),(0,-.02,.001),pbr('lth','brown_leather',.5,(.18,.36,.25),.8),.002)
    for s in (-1,1):
        box('g',(1.25,.006,.003),(0,-.02+s*.55,.0035),flat('gilt',(.7,.48,.2),.35,1),0);box('g',(.006,1.12,.003),(s*.615,-.02,.0035),flat('gilt',(.7,.48,.2),.35,1),0)
def close_desk():
    desk_top()
    for i,(x,y,r,t,w,h) in enumerate(((-.3,.36,.35,'map-blank.png',.42,.3),(.36,.3,-.25,'map-blank.png',.44,.32),(-.36,-.42,-.3,'map-blank.png',.36,.26))):plane('p%d'%i,w,h,(x,y,.006+i*.0015),picture('q%d'%i,ART+'/'+t),(0,0,r))
    load('seadogs_compass',(.4,-.44,.006),.5,2.0);load('mantel_clock_01',(-.02,.6,0),.1,1.35);l=load('industrial_pipe_lamp',(-.52,.5,0),radians(150),1.3)
    b=[0]
    load('brass_candleholders',(.62,.22,0),0,.9,only=['01']) if 0 else None
    tube('pen',[(.12,-.5,.012),(.3,-.42,.02)],.006,black())
    lamp('SPOT',(-.75,.75,1.0),62,(1,.66,.35),.05,(.05,-.1,0),75,.9);lamp('AREA',(1.4,1.2,1.4),14,(.45,.65,1),1,(0,0,0));lamp('AREA',(0,-1,2),10,(1,.85,.7),1.4,(0,0,0))
    cam((0,-.62,1.95),(0,-.01,0),40);render('c-desk',1200,1500,120,exposure=.5)
def sprite_light(k=1.):
    lamp('AREA',(-.8,.9,1.3),16*k,(1,.82,.6),.5,(0,0,0));lamp('AREA',(1.1,-.2,1.0),7*k,(.55,.72,1),.6,(0,0,0));lamp('AREA',(0,-1.2,.7),5*k,(1,.95,.9),.8,(0,0,0));dark()
FRONT_UP=(-pi/2,0,0)
def sprites():
    reset();sprite_light();f=load('binder_notebook',(0,0,0),0,1,only=['closed']);
    for o in parts(f).values():
        if o.type=='MESH':o.location.x-=.345
    cam((0,0,2),(0,.0001,0),ortho=.24);render('s-folder',1000,1000,90,True,.4)
    reset();sprite_light(2.2);hoop('lr',.0585,.068,.012,(0,.062,0),brass2(),bev=.003);hoop('lr',.056,.0615,.006,(0,.062,.004),brass(),bev=.002);lathe('hd',[(0,-.135),(.008,-.135),(.0115,-.128),(.0122,-.1),(.0105,-.06),(.0085,-.035),(.0095,-.03),(0,-.03)],(0,0,0),pbr('lwood','dark_wood',.1,(.8,.5,.35),.35),FRONT_UP);lathe('fr',[(0,-.031),(.0098,-.031),(.0104,-.025),(.007,-.02),(.0062,-.004),(0,-.004)],(0,0,0),brass2(),FRONT_UP);cam((0,0,2),(0,.0001,0),ortho=.29);render('s-lens',900,900,120,True,.5)
    reset();sprite_light(1.1)
    # brass key: ring bow, stem, collar, bit
    e=D.objects.new('key',None);bpy.context.collection.objects.link(e)
    for x in (-.03,.03):hoop('b',.017,.031,.012,(x*.9,.115,0),brass2(),parent=e,bev=.004)
    hoop('b',.017,.031,.012,(0,.15,0),brass2(),parent=e,bev=.004);cyl('c',.02,.014,(0,.122,0),brass(),parent=e)
    cyl('st',.0095,.2,(0,-.01,0),brass2(),FRONT,parent=e)
    for y,r in ((.082,.017),(.066,.013),(-.1,.0125)):cyl('co',r,.01,(0,y,0),brass(),FRONT,parent=e)
    for y,h,w in ((-.045,.016,.05),(-.066,.012,.036),(-.085,.016,.056)):box('bit',(w,h,.01),(w/2,y,0),brass2(),.002,parent=e)
    e.rotation_euler=(0,0,radians(-0));cam((0,0,2),(0,.0001,0),ortho=.4);render('s-key',900,900,120,True,.5)
def close_globe():
    for op in (0,1):
        reset();dark();back(WALL(),1.2,5);box('fl',(5,3,.1),(0,0,-.92),pbr('parq','herringbone_parquet',1.6,(.5,.46,.4),.7),0)
        w=pbr('walnut','dark_wood',.8,(.6,.62,.5),.5);globe((0,0,.1),.36,0,sphere=False,drop=1.0,foot=False)
        # plinth with a hidden drawer
        box('pl',(.78,.62,.3),(0,0,-.79+.03),w,.02);box('pt',(.86,.7,.04),(0,0,-.6+.02),w,.015);
        for s in (-1,1):box('st',(.05,.02,.24),(s*.33,-.315,-.76),brass(),.006)
        z=-.76
        if op:
            box('hole',(.44,.02,.17),(0,-.312,z),black(),.002)
            for s in (-1,1):box('sd',(.014,.3,.14),(s*.2,-.44,z),w,.002)
            box('bt',(.4,.3,.012),(0,-.44,z-.07),w,.002);box('fr',(.46,.03,.19),(0,-.6,z-.0),w,.008);cyl('k',.02,.03,(0,-.63,z),brass2(),FRONT);plane('vel',.38,.28,(0,-.44,z-.06),flat('velvet',(.12,.01,.015),.95))
        else:box('fr',(.46,.03,.19),(0,-.318,z),w,.008);cyl('k',.02,.03,(0,-.345,z),brass2(),FRONT)
        lamp('SPOT',(-1.2,-1.6,1.4),70,(1,.72,.42),.12,(0,0,-.1),50);lamp('AREA',(1.6,-.6,1.2),24,(.42,.62,1),.8,(0,0,-.1));lamp('AREA',(0,-2.4,.6),14,(1,.9,.8),1.2,(0,0,-.3))
        spot('sphere',(-.36,0,.46),(.36,0,-.26));spot('drawer',(-.2,-.58,z+.08),(.2,-.3,z-.06));cam((0,-3.4,.42),(0,0,-.23),74);render('c-globe'+('-open' if op else ''),1200,1500,110,exposure=.6)
def close_wall():
    reset();dark();w=WALL();nw,nh,nz=.62,.46,-.02
    for x,sx in ((-(nw/2+1),2),(nw/2+1,2)):box('w',(sx,.2,4),(x,.1,0),w,.004)
    for z,sz in ((nz+nh/2+1,2),(nz-nh/2-1,2)):box('w',(nw,.2,sz),(0,.1,z),w,.004)
    box('nb',(nw+.1,.02,nh+.1),(0,.2,nz),pbr('nich','rusty_painted_metal',.6,(.4,.45,.4)),0)
    for s in (-1,1):box('ns',(.012,.2,nh),(s*nw/2,.1,nz),pbr('fr','dark_wood',.7,(.42,.62,.5),.6),.002);box('nt',(nw,.2,.012),(0,.1,nz+s*nh/2),pbr('fr','dark_wood',.7,(.42,.62,.5),.6),.002)
    cyl('nail',.014,.06,(0,-.03,.86),iron(),FRONT);spot('niche',(-nw/2,0,nz+nh/2),(nw/2,0,nz-nh/2));spot('nail',(0,-.05,.86),(0,-.05,.86));spot('frame',(-.585,-.06,.738),(.585,-.06,-.738))
    lamp('SPOT',(-1.3,-1.6,1.6),80,(1,.74,.45),.12,(0,0,0),55);lamp('AREA',(1.8,-.8,.6),22,(.42,.62,1),.8,(0,0,0));lamp('AREA',(0,-2.6,-.4),14,(1,.9,.8),1.2,(0,0,0))
    cam((0,-3.2,0),(0,0,0),60);render('c-wall',1200,1500,110,exposure=.5)
    reset();dark();frame_pic((0,-.04,0),1.02,1.326,'chart.png');lamp('SPOT',(-1.3,-1.6,1.6),80,(1,.74,.45),.12,(0,0,0),75);lamp('AREA',(1.8,-.8,.6),22,(.42,.62,1),.8,(0,0,0));lamp('AREA',(0,-2.6,-.4),18,(1,.9,.8),1.2,(0,0,0))
    cam((0,-3,0),(0,0,0),ortho=1.50);render('s-frame',1200,1500,110,True,.5)
def close_orrery():
    for op in (0,1):
        reset();dark();back(WALL(),.5,5);w=pbr('walnut','dark_wood',.8,(.6,.62,.5),.5);dg=flat('dkgreen',(.02,.06,.042),.35,.5,bump=.1,wear=.5)
        box('tb',(3,1.2,.05),(0,-.1,-.985),w,.012);astrolabe((0,-.06,.08),1,rings=False);z=-.72
        for s in (-1,1):box('br',(.07,.07,.6),(s*.3,.06,-.42),brass(),.012)
        box('ct',(1.22,.62,.05),(0,-.05,-.515),dg,.012);box('cb',(1.22,.62,.05),(0,-.05,-.94),dg,.012)
        for s in (-1,1):box('cs',(.16,.6,.4),(s*.53,-.05,z),dg,.012);[cyl('sc',.012,.02,(s*.55,-.36,z+q*.14),brass2(),FRONT) for q in (-1,1)]
        box('hole',(.92,.02,.4),(0,.1,z),black(),0)
        y=-.36 if not op else -.72
        box('df',(.88,.03,.34),(0,y,z),dg,.01);box('dp',(.76,.012,.23),(0,y-.02,z),brass(),.008);box('dq',(.7,.012,.17),(0,y-.024,z),dg,.004)
        hoop('hd',.03,.042,.014,(0,y-.045,z-.02),brass2(),FRONT);cyl('hb',.022,.03,(0,y-.036,z+.016),brass(),FRONT)
        if op:
            for s in (-1,1):box('sd',(.016,.62,.26),(s*.4,y+.32,z-.0),w,.003)
            box('bt',(.8,.62,.014),(0,y+.32,z-.13),w,.003);plane('vel',.78,.6,(0,y+.32,z-.12),flat('velvet',(.14,.012,.018),.95))
        lamp('SPOT',(-1.4,-2.0,1.8),130,(1,.74,.45),.15,(0,0,-.1),60);lamp('AREA',(2.0,-1.0,1.0),36,(.42,.62,1),.9,(0,0,0));lamp('AREA',(0,-3,.2),26,(1,.9,.8),1.6,(0,0,-.3))
        spot('disc',(-.525,-.06,.605),(.525,-.06,-.445));spot('drawer',(-.38,-.68,-.62),(.38,-.68,-.8));spot('front',(-.44,-.375,-.55),(.44,-.375,-.89))
        cam((0,-4.6,.5 if op else .12),(0,0,-.19),80);render('c-orrery'+('-open' if op else ''),1200,1500,110,exposure=.5)
    for i in range(3):
        reset();ring(i);dark();lamp('AREA',(-1.2,1.6,2),24,(1,.8,.55),1.1,(0,0,0));lamp('AREA',(1.8,-.6,1.6),14,(.5,.7,1),1,(0,0,0));lamp('AREA',(0,-.3,3),9,(1,.95,.9),2,(0,0,0));cam((0,0,3),(0,.0001,0),ortho=2*RR[i][1]+.01);render('s-ring%d'%i,[1000,740,480][i],[1000,740,480][i],110,True,.3)
if __name__=='__main__':
    for job in sys.argv[1:]:
        if job=='room':scene();render('archive',3840,2160,72,exposure=1.0)
        else:globals()[job]()
