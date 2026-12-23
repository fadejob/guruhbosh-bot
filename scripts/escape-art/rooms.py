from archive import *
conc=lambda:pbr('conc','concrete_wall_007',2.6,(.42,.5,.46),.95)
floorc=lambda:pbr('cfl','hangar_concrete_floor',3,(.5,.52,.48),.7)
gm=lambda:pbr('gm','green_metal_rust',1.5,(.42,.6,.5),.75)
pm=lambda:pbr('pm','metal_plate',1.6,(.2,.3,.25),.62)
mp=lambda:pbr('mp','metal_plate',1.0,(.45,.5,.48),.7)
def rivets(pts,r,y,m=None):
    for x,z in pts:cyl('rv',r,r*1.1,(x,y,z),m or steel(),FRONT,r*.4,20)
def steel_door(x,y,w=1.1,h=2.25):
    m=gm();box('sd',(w,.08,h),(x,y,h/2),m,.012);
    for z in (.5,1.62):box('rb',(w*.8,.03,.62 if z<1 else .5),(x,y-.045,z*h/2.25),m,.02)
    for s in (-1,1):box('sf',(.13,.2,h+.13),(x+s*(w/2+.065),y-.02,h/2+.065),iron(),.012)
    box('sf',(w+.26,.2,.13),(x,y-.02,h+.065),iron(),.012);hoop('wh',.1,.122,.022,(x,y-.14,1.12),brass(),FRONT)
    for k in range(3):box('sp',(.2,.014,.016),(x,y-.14,1.12),brass(),.004,(0,k*pi/3,0))
    cyl('hb',.028,.12,(x,y-.1,1.12),brass(),FRONT)
    rivets([(x+s*w*.45,.12+i*(h-.24)/7) for s in (-1,1) for i in range(8)],.014,y-.045)
def lamps3(cx,cz,y,gap,r,cols=None):
    for i in range(3):
        x=cx+(i-1)*gap;hoop('lb',r,r*1.35,.03,(x,y,cz),brass(),FRONT)
        lathe('lg',[(r,0),(r*.95,r*.3),(r*.7,r*.62),(r*.36,r*.8),(0,r*.86)],(x,y,cz),flat('lens_off',(.03,.045,.035),.08,coat=1),(pi/2,0,0))
def cable_run(x0,x1,z,y,n=4,r=.018):
    for i in range(n):pipe('cb',[(x0,y,z+i*r*2.3),(x1,y,z+i*r*2.3)],r,black())
def cabinet(x,y,w=1.0,d=.55,h=2.0,openit=False,detail=True):
    m=gm()
    if not openit:box('cb',(w,d,h),(x,y,h/2+.06),m,.015)
    else:
        t=.03
        for s in (-1,1):box('cs',(t,d,h),(x+s*(w/2-t/2),y,h/2+.06),m,.004)
        box('cb',(w,t,h),(x,y+d/2-t/2,h/2+.06),m,0)
        for z in (.06+t/2,h+.06-t/2,.06+h*.36,.06+h*.68):box('sh',(w-2*t,d-.06,t),(x,y,z),m,.003)
    box('ft',(w-.06,d-.06,.07),(x,y,.035),iron(),.004);box('tp',(w+.05,d+.05,.05),(x,y,h+.085),m,.012)
    f=y-d/2
    for s in (-1,1):
        if not openit:e=None;px=x+s*w/4;o=[box('dd',(w/2-.012,.03,h-.03),(px,f-.012,h/2+.06),m,.008),box('dp',(w/2-.13,.02,h*.36),(px,f-.03,h*.3+.04),m,.014),box('dp',(w/2-.13,.02,h*.36),(px,f-.03,h*.76),m,.014)]
        else:
            e=D.objects.new('hinge',None);bpy.context.collection.objects.link(e);e.location=(x+s*w/2,f-.012,0);e.rotation_euler=(0,0,s*radians(112));q=-s*w/4
            box('dd',(w/2-.012,.03,h-.03),(q,0,h/2+.06),m,.008,parent=e)
            for z in (.3,.76):box('dp',(w/2-.13,.02,h*.36),(q,.02,h*z+.02),m,.014,parent=e)
        for z in (.3,1.0,1.75):cyl('hn',.016,.11,(x+s*(w/2+.004),f-.012,z*h/2),steel())
    if not openit:
        box('lk',(.13,.016,.2),(x,f-.034,h*.53),brass(),.006);cyl('lr',.03,.016,(x,f-.045,h*.545),brass2(),FRONT,.005)
        cyl('kh',.0085,.012,(x,f-.0505,h*.55),black(),FRONT,.001);box('kh',(.007,.012,.026),(x,f-.0505,h*.54),black(),0)
        rivets([(x+a*.05,h*.53+b*.085) for a in (-1,1) for b in (-1,1)],.006,f-.043,brass2())
        for s in (-1,1):hoop('hd',.03,.04,.012,(x+s*.13,f-.045,h*.53),steel(),FRONT)
def generator(x,y,s=1):
    g=flat('gengrn',(.05,.1,.075),.42,.3,bump=.3,wear=1.8);box('bs',(1.9*s,.8*s,.16*s),(x,y,.08*s),iron(),.02)
    def c(r,h,px,z,m,b=.01):return cyl('g',r*s,h*s,(x+px*s,y,z*s),m,(0,pi/2,0),b*s)
    c(.42,.72,-.2,.68,g,.03)
    for i in range(9):hoop('fn',.41*s,.455*s,.02*s,(x+(-.5+i*.075)*s,y,.68*s),g,(0,pi/2,0),.004)
    c(.46,.06,-.6,.68,iron());c(.46,.06,.2,.68,iron());c(.3,.24,.36,.68,copper(),.02)
    for i in range(16):t=i*pi/8;box('cl',(.2*s,.05*s,.07*s),(x+.36*s,y+sin(t)*.3*s,(.68+cos(t)*.3)*s),copper(),.01,(-t,0,0))
    c(.07,.6,.7,.68,steel());hoop('fw',.4*s,.52*s,.1*s,(x+.78*s,y,.68*s),iron(),(0,pi/2,0),.012)
    for k in range(6):box('sp',(.05*s,.05*s,.84*s),(x+.78*s,y,.68*s),iron(),.01,(k*pi/6,0,0))
    c(.11,.16,.78,.68,brass(),.02);c(.3,.1,-.7,.68,brass(),.02)
    box('tb',(.42*s,.3*s,.26*s),(x-.2*s,y-.05*s,1.2*s),g,.02)
    for i in range(4):cyl('tm',.022*s,.07*s,(x+(-.35+i*.1)*s,y-.05*s,1.36*s),brass2())
    for q in (-.75,.2):box('ft',(.14*s,.7*s,.3*s),(x+q*s+.1*s,y,.28*s),iron(),.015)
    hoop('ga',.07*s,.085*s,.03*s,(x-.2*s,y-.22*s,1.2*s),brass(),FRONT);cyl('gf',.07*s,.01*s,(x-.2*s,y-.215*s,1.2*s),flat('dial',(.75,.7,.55),.5),FRONT)
def panel_board(x,z,y,w,h,grid=True):
    """The distribution board: plate, 5x5 field of sockets, frame."""
    m=gm();box('pb',(w,.09,h),(x,y,z),m,.012);t=.05
    for s in (-1,1):box('pf',(w+.08,.13,t),(x,y-.01,z+s*h/2),iron(),.01);box('pf',(t,.13,h+.08),(x+s*w/2,y-.01,z),iron(),.01)
    rivets([(x+a*w/2,z+b*h/2*k) for a in (-1,1) for b in (-1,1) for k in (1,.5,.02)],.012,y-.075)
def swtch(x,z,y,s=1,up=True):
    box('sb',(.16*s,.03*s,.3*s),(x,y,z),black(),.006)
    for q in (-1,1):box('sc',(.02*s,.05*s,.05*s),(x+q*.045*s,y-.03*s,z+.09*s),copper(),.003);box('sc',(.02*s,.05*s,.05*s),(x+q*.045*s,y-.03*s,z-.09*s),copper(),.003)
    e=D.objects.new('sw',None);bpy.context.collection.objects.link(e);e.location=(x,y-.04*s,z-.09*s);e.rotation_euler=(radians(48) if not up else 0,0,0)
    for q in (-1,1):box('bl',(.012*s,.02*s,.2*s),(q*.045*s,0,.1*s),copper(),.002,parent=e)
    box('br',(.12*s,.024*s,.024*s),(0,0,.2*s),black(),.005,parent=e);cyl('hd',.018*s,.1*s,(0,-.06*s,.2*s),flat('bake',(.18,.02,.015),.3,coat=.6),FRONT,.008,parent=e)
def workshop():
    reset();W,Dp,H=7.6,4.8,3.6
    room(W,Dp,H,conc(),floorc(),conc());box('bw',(W,.2,H),(0,.1,H/2),conc(),0)
    for i in range(5):box('ib',(.16,Dp+3,.26),(-3+i*1.5,-Dp/2,H-.13),iron(),.01)
    pipe('pp',[(-3.8,-.25,3.05),(3.8,-.25,3.05)],.07,gm());pipe('pp',[(-3.8,-.22,2.82),(1.9,-.22,2.82),(1.9,-.22,0)],.04,copper());pipe('pp',[(3.55,-.2,3.4),(3.55,-.2,0)],.06,gm())
    cabinet(-2.45,-.42,1.05,.55,2.05);spot('cabinet',(-3.0,-.72,.05),(-1.9,-.72,2.15))
    panel_board(-.35,1.72,-.06,1.35,1.35);x0,z0,c=-.35-.56+.1,1.72+.42,.205
    for i in range(5):
        for j in range(5):box('sk',(c*.9,.02,c*.9),(x0+i*c+.0,-.115,z0-j*c),flat('sock',(.02,.026,.024),.5,.5,bump=.2),.01)
    swtch(.53-.06,1.72,-.13,1.2,False);spot('panel',(-1.05,-.1,1.02),(.35,-.1,2.42));lamps3(-.35,2.56,-.06,.22,.045)
    cable_run(-3.6,-1.05,2.2,-.05);pipe('cb',[(-.6,-.06,2.4),(-.6,-.06,3.0)],.022,black());pipe('cb',[(-.1,-.06,2.4),(-.1,-.06,3.0)],.022,black());pipe('cb',[(.33,-.07,1.4),(1.1,-.07,1.4),(1.1,-.07,.5),(1.5,-.4,.5)],.024,black())
    generator(1.95,-.95,.98);spot('generator',(1.0,-1.35,.0),(2.9,-1.35,1.4))
    steel_door(3.12,-.05,1.0,2.2);spot('door',(2.55,-.1,0),(3.68,-.1,2.32))
    # bench under the panel
    wd=pbr('bench','walnut_veneer',1.0,(.5,.42,.34),.8);box('bt',(1.9,.62,.07),(-.4,-.45,.86),wd,.008)
    for a in (-1.25,.45):
        for b in (-.2,-.7):box('bl',(.08,.08,.83),(a,b,.415),iron(),.006)
    box('bs',(1.75,.5,.03),(-.4,-.45,.25),wd,.004)
    load('bench_vice_01',(-1.1,-.6,.895),radians(-15),1.3);load('metal_toolbox',(.18,-.42,.895),radians(-14),1.1);load('retro_multimeter',(-.62,-.5,.895),.3,1.1);load('cross_pein_hammer',(-.2,-.62,.925),(pi/2,0,1.1),1.1);load('combination_wrench',(-.42,-.6,.905),.8,1);load('small_oil_can_01',(-.05,-.34,.895),.6,1);load('can_rusted',(.44,-.62,.895),.2,.9)
    load('metal_tool_chest',(-.6,-.45,.265),0,.9);load('can_rusted',(.05,-.5,.265),.7,1.2);tint(load('Barrel_01',(-3.35,-1.75,0),1.5,1.05),(.35,.5,.42))
    load('old_drill_press',(-1.55,-.35,0),radians(10),1.55);tint(load('metal_stool_01',(.7,-1.5,0),0,.75),(.6,.6,.55));load('wooden_ladder',(3.3,-2.2,0),radians(70),1.2)
    h=load('hanging_industrial_lamp',(-.35,-1.35,3.55),0,1.0);lamp('POINT',(-.35,-1.35,2.24),60,(1,.72,.42),.08);ball('blb',.05,(-.35,-1.35,2.27),flat('bulb',(1,.7,.4),.3,emit=(1,.6,.28),power=30))
    for x in (-3.2,1.95):load('industrial_wall_lamp',(x if x<0 else 1.45,-.02,2.5),0,1.1);lamp('POINT',(x if x<0 else 1.45,-.27,2.44),13,(1,.62,.3),.06)
    lamp('SPOT',(-2.2,-3.2,3.3),110,(.95,.85,.7),.2,(-2.45,-.5,1.1),40);lamp('SPOT',(2.4,-3.4,3.3),130,(.9,.85,.75),.2,(2.1,-.9,.8),42);lamp('AREA',(0,-4.8,3.2),70,(.45,.68,.8),3,(0,-.5,1.2));lamp('SPOT',(3.0,-2.2,3.3),60,(.6,.85,.9),.2,(3.1,0,1.2),40)
    haze((W,Dp+1.5,H),(0,-Dp/2,H/2),.012);cam((0,-5.4,1.86),(0,0,1.45),21.8);render('workshop',3840,2160,72,exposure=1.25)
def close_cabinet():
    for op in (0,1):
        reset();dark();back(conc(),.4,6);cabinet(0,0,1.05,.5,2.0,bool(op))
        if op:
            load('small_oil_can_01',(.3,0,.1),.4,1);load('can_rusted',(-.28,0,.1),.2,1);load('metal_toolbox',(-.0,.02,.1),.1,.9)
            for s in (-1,1):lamp('POINT',(s*.3,-.35,1.9),3,(1,.75,.45),.05)
        lamp('SPOT',(-1.4,-2.2,2.6),110,(1,.76,.48),.12,(0,0,1.1),50);lamp('AREA',(1.8,-1,1.6),26,(.45,.68,1),.8,(0,0,1));lamp('AREA',(0,-3,1.2),22,(1,.92,.82),1.4,(0,0,1))
        spot('lock',(-.03,-.3,1.12),(.03,-.3,1.06));spot('shelves',(-.48,-.2,1.95),(.48,-.2,.78));cam((0,-3.1,1.2),(0,0,1.18),58);render('c-cabinet'+('-open' if op else ''),1200,1500,110,exposure=.6)
def cable(kind,parent=None):
    """A tile of heavy cable with copper clamps, 0.2 wide, seen from -y. S runs left-right; T also goes up."""
    e=D.objects.new('cab',None);bpy.context.collection.objects.link(e);rub=flat('rub',(.016,.018,.017),.42,bump=.35,scale=90);red=flat('red',(.3,.02,.015),.4,bump=.2)
    r=.024;cyl('c',r,.196,(0,0,0),rub,(0,pi/2,0),.002,48,e);arms=[(-1,0),(1,0)]
    if kind=='T':cyl('c',r,.098,(0,0,.049),rub,(0,0,0),.002,48,e);arms.append((0,1));box('j',(.082,.066,.082),(0,-.004,.004),iron(),.012,parent=e);cyl('jb',.016,.02,(0,-.042,.004),brass2(),FRONT,.004,parent=e);rivets_p([(a*.03,b*.03+.004) for a in (-1,1) for b in (-1,1)],.005,-.04,e)
    else:
        for i in range(-2,3):hoop('rb',r-.002,r+.004,.006,(i*.02,0,0),red,(0,pi/2,0),.002,48,e)
    for a,b in arms:
        rot=(0,pi/2,0) if a else (0,0,0)
        hoop('cl',r-.001,r+.009,.022,(a*.072,0,b*.072),copper(),rot,.003,48,e);cyl('ct',.019,.02,(a*.092,0,b*.092),copper(),rot,.003,48,e)
        cyl('sc',.006,.012,(a*.072,-r-.011,b*.072),brass2(),FRONT,.002,24,e)
    return e
def rivets_p(pts,r,y,p):
    for x,z in pts:cyl('rv',r,r*1.4,(x,y,z),steel(),FRONT,r*.3,16,p)
def sprites2():
    for k in 'ST':
        reset();dark();cable(k);lamp('AREA',(-.6,-1.1,.9),12,(1,.82,.6),.4,(0,0,0));lamp('AREA',(.9,-.7,-.2),5,(.55,.72,1),.5,(0,0,0));lamp('AREA',(0,-1.5,.2),4,(1,.95,.9),.6,(0,0,0));cam((0,-2,0),(0,0,0),ortho=.2);render('s-cable-'+k.lower(),600,600,100,True,.5)
def close_panel():
    reset();dark();m=gm();box('pl',(2.4,.1,3),(0,.05,0),m,0);c=.2
    box('fld',(1.08,.05,1.08),(0,-.01,.12),flat('fld',(.018,.024,.022),.55,.4,bump=.25),.01)
    for i in range(5):
        for j in range(5):
            x,z=(i-2)*c,.12-(j-2)*c;box('sk',(c*.94,.02,c*.94),(x,-.03,z),flat('sock',(.05,.062,.056),.5,.5,bump=.3,wear=1.5),.014)
            for a,b in ((-1,-1),(1,-1),(-1,1),(1,1)):cyl('ps',.0055,.008,(x+a*c*.38,-.042,z+b*c*.38),steel(),FRONT,.002,16)
    for s in (-1,1):box('f',(1.2,.09,.05),(0,-.03,.12+s*.575),iron(),.012);box('f',(.05,.09,1.2),(s*.575,-.03,.12),iron(),.012)
    # generator on the left, consumers where the cables must arrive
    def dev(x,z,mat):box('dv',(c*.86,.05,c*.86),(x,-.05,z),mat,.014);hoop('dr',.05,.062,.02,(x,-.08,z),brass(),FRONT);cyl('df',.052,.012,(x,-.076,z),flat('lens_mat',(.02,.03,.024),.55),FRONT,.004)
    P=lambda i,j:((i-2)*c,.12-(j-2)*c)
    gx,gz=P(0,2);box('gn',(c*.92,.07,c*.92),(gx,-.055,gz),flat('gen',(.22,.15,.03),.4,.3,bump=.2,wear=.5),.016);hoop('gh',.05,.066,.03,(gx,-.095,gz),copper(),FRONT);cyl('gi',.05,.02,(gx,-.09,gz),black(),FRONT);cyl('go',.02,.03,(gx+.085,-.06,gz),copper(),(0,pi/2,0))
    for i,j,a,b in ((2,0,0,-1),(4,2,-1,0),(3,4,0,1)):
        x,z=P(i,j);dev(x,z,flat('dv',(.05,.1,.078),.4,.3,bump=.2,wear=1.6));cyl('di',.02,.03,(x+a*.085,-.055,z+b*.085),copper(),(0,pi/2,0) if a else (0,0,0))
        spot('dev%d%d'%(i,j),(x,-.08,z),(x,-.08,z))
    rivets([(s*.68,-.72+i*.28) for s in (-1,1) for i in range(7)],.014,-.008);pipe('cd',[(-.72,-.03,.8),(-.72,-.03,.12),(-.5,-.03,.12)],.024,black())
    lamp('SPOT',(-1.2,-1.8,1.6),90,(1,.76,.48),.1,(0,0,.1),50);lamp('AREA',(1.6,-1.0,.4),18,(.45,.68,1),.8,(0,0,0));lamp('AREA',(0,-2.6,-.4),16,(1,.92,.82),1.4,(0,0,0))
    spot('grid',(-.5,-.04,.62),(.5,-.04,-.38));cam((0,-4,-.0),(0,0,-.0),ortho=1.62);render('c-panel',1200,1500,120,exposure=.5)
def star_sky(strength=1.4,turn=0,tilt=0):
    t=bpy.context.scene.world.node_tree;b=t.nodes['Background'];e=t.nodes.new('ShaderNodeTexEnvironment');e.image=D.images.load(PH+'/hdr/qwantani_night_puresky.hdr');m=t.nodes.new('ShaderNodeMapping');c=t.nodes.new('ShaderNodeTexCoord');m.inputs['Rotation'].default_value=(tilt,0,turn);t.links.new(c.outputs['Generated'],m.inputs[0]);t.links.new(m.outputs[0],e.inputs[0]);t.links.new(e.outputs[0],b.inputs[0]);b.inputs[1].default_value=strength
def telescope(loc,az=0,el=40,s=1.):
    """Great refractor: iron pier, fork, long green tube with brass bands."""
    g=flat('telg',(.018,.055,.04),.3,.35,bump=.06,coat=.35,wear=.6);P=D.objects.new('tel',None);bpy.context.collection.objects.link(P);P.location=loc;P.scale=(s,)*3
    lathe('pier',[(0,0),(.62,0),(.62,.1),(.5,.16),(.42,.3),(.3,.5),(.26,1.2),(.32,1.32),(.36,1.36),(.36,1.46),(0,1.46)],(0,0,0),g,parent=P)
    for z,r in ((.12,.6),(.52,.31),(1.24,.285),(1.41,.375)):hoop('pb',r-.03,r+.012,.03,(0,0,z),brass(),parent=P)
    for k in range(12):t=k*pi/6;cyl('bo',.022,.05,(sin(t)*.55,cos(t)*.55,.13),brass2(),seg=24,parent=P)
    H=D.objects.new('head',None);bpy.context.collection.objects.link(H);H.parent=P;H.location=(0,0,1.5);H.rotation_euler=(0,0,radians(az))
    cyl('tt',.34,.12,(0,0,.02),iron(),parent=H,bev=.02)
    for q in (-1,1):box('fk',(.1,.34,.95),(q*.36,0,.5),g,.03,parent=H);cyl('fb',.16,.06,(q*.43,0,.88),brass(),(0,pi/2,0),.015,parent=H);cyl('fb',.06,.1,(q*.45,0,.88),brass2(),(0,pi/2,0),.015,parent=H)
    hoop('gw',.42,.5,.05,(.52,0,.88),brass(),(0,pi/2,0),parent=H)
    for k in range(48):t=k*pi/24;box('gt',(.05,.03,.03),(.52,sin(t)*.51,.88+cos(t)*.51),brass(),.003,(-t,0,0),H)
    for k in range(3):box('gs',(.03,.9,.05),(.52,0,.88),brass(),.006,(k*pi/3,0,0),H)
    T=D.objects.new('tube',None);bpy.context.collection.objects.link(T);T.parent=H;T.location=(0,0,.88);T.rotation_euler=(radians(-(90-el)),0,0)
    lathe('tb',[(0,-1.25),(.17,-1.25),(.2,-1.2),(.21,-.3),(.29,-.1),(.29,.5),(.27,.6),(.27,2.5),(.33,2.62),(.33,3.05),(.3,3.05),(.3,2.95),(0,2.95)],(0,0,0),g,parent=T)
    for z,r in ((-1.2,.205),(-.7,.21),(-.28,.215),(-.06,.295),(.46,.295),(.62,.28),(1.2,.275),(1.9,.275),(2.46,.275),(2.64,.335),(3.02,.335)):hoop('bd',r-.02,r+.016,.045,(0,0,z),brass(),parent=T)
    lathe('gl',[(.295,3.0),(.2,3.03),(0,3.045)],(0,0,0),flat('objg',(.02,.03,.05),.03,.3,coat=1),parent=T)
    lathe('ey',[(0,-1.75),(.05,-1.75),(.075,-1.72),(.075,-1.62),(.05,-1.58),(.05,-1.5),(.1,-1.47),(.1,-1.3),(.15,-1.25)],(0,0,0),brass2(),parent=T)
    hoop('fo',.1,.17,.04,(0,0,-1.38),brass(),parent=T)
    for k in range(4):t=k*pi/2+.4;cyl('fh',.014,.08,(sin(t)*.19,cos(t)*.19,-1.38),brass2(),(pi/2,0,-t),.006,parent=T,seg=24)
    for q in (1,):cyl('fi',.045,1.3,(-.05,-.33,.2),g,parent=T);[hoop('fr',.04,.055,.03,(-.05,-.33,z),brass(),parent=T) for z in (-.44,.2,.84)];[box('fs',(.03,.1,.03),(-.05,-.29,z),brass(),.004,parent=T) for z in (-.2,.6)]
    lathe('cw',[(0,-.2),(.14,-.2),(.16,-.16),(.16,.16),(.14,.2),(0,.2)],(0,.42,-.75),iron(),parent=T);box('ca',(.05,.4,.05),(0,.25,-.75),iron(),.006,parent=T)
    return P
def dome_shell(R=5.4,base=2.2,slit=.95):
    """Ribbed half sphere with an open slit towards the back."""
    me=D.meshes.new('dome');bm=bmesh.new();n,m=96,34;V=[]
    for j in range(m+1):
        a=j/m*pi/2;V.append([bm.verts.new((R*cos(a)*sin(2*pi*i/n),R*cos(a)*cos(2*pi*i/n),base+R*sin(a))) for i in range(n)])
    for j in range(m):
        for i in range(n):
            q=[V[j][i],V[j][(i+1)%n],V[j+1][(i+1)%n],V[j+1][i]];c=sum((v.co for v in q),Vector())/4
            if abs(c.x)<slit and c.y>.7 and c.z>base+.55:continue
            try:bm.faces.new(q)
            except ValueError:pass
    bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-4);bm.to_mesh(me);bm.free();o=smooth(obj(me,'dome',pbr('domem','painted_metal_shutter' if 0 else 'metal_plate',2.4,(.2,.36,.29),.75)));s=o.modifiers.new('s','SOLIDIFY');s.thickness=.06
    r=R-.05
    for k in range(24):
        t=(k+.5)*pi/12
        if abs(sin(t)*r)<slit+.1 and cos(t)>0:continue
        tube('rib',[(sin(t)*r*cos(a),cos(t)*r*cos(a),base+r*sin(a)) for a in [i*radians(84)/7 for i in range(8)]],.035,iron(),res=3)
    for a in (.02,.3,.62,.95):
        hoop('rg',(r-.05)*cos(a),(r+.0)*cos(a),.07,(0,0,base+r*sin(a)),iron(),seg=128) if a<.25 else None
    for q in (-1,1):tube('sl',[(q*slit,sqrt0(r*r-slit*slit)*cos(a),base+sqrt0(r*r-slit*slit)*sin(a)) for a in [radians(6)+i*radians(76)/9 for i in range(10)]],.07,brass(),res=5)
    return o
sqrt0=lambda v:math.sqrt(max(0,v))
def dome(cover=False):
    reset();bpy.context.scene.world.node_tree.nodes['Background'].inputs[1].default_value=.5;R=5.4;plane('sky',40 if cover else 26,40 if cover else 26,(0,17 if cover else 13,22 if cover else 13),picture('milky',ART+'/milky.jpg',1,3.2 if cover else 1.5),(radians(58),0,0))
    cyl('fl',R+.4,.1,(0,0,-.05),floorc(),bev=0);hoop('fr',2.0,2.1,.012,(0,0,.004),brass());hoop('fr',4.2,4.26,.012,(0,0,.004),brass())
    lathe('wall',[(R,0),(R,2.2)],(0,0,0),conc(),seg=128);hoop('rl',R-.2,R+.05,.16,(0,0,2.2),iron());hoop('rl',R-.26,R-.18,.05,(0,0,2.1),brass())
    for k in range(20):t=(k+.5)*pi/10;box('pl',(.24,.16,2.2),(sin(t)*(R-.06),cos(t)*(R-.06),1.1),pbr('pil','dark_wood',1,(.3,.46,.38),.6),.015,(0,0,-t))
    dome_shell(R);telescope((.1,.5,0),az=-18,el=46,s=1.0);spot('telescope',(-.75,.3,0),(1.35,-.4,3.6))
    # chart table left
    t=load('round_wooden_table_01',(-2.35,-.9,0),0,(.92,.92,.84));tint(t,(.55,.5,.4));tz=.845
    w=.5
    for s in (-1,1):box('atl',(w,.72,.035),(-2.4+s*w/2,-1.0,tz+.02),flat('pap',(.62,.52,.36),.8),.01,(0,-s*.05,.12));plane('atp',w*.95,.66,(-2.4+s*w/2+.0,-1.0,tz+.052),picture('atl%d'%s,ART+('/map-blank.png' if s<0 else '/chart-sq.png')),(0,-s*.05,.12))
    load('vintage_oil_lamp',(-2.72,-.5,tz),0,.8);lamp('POINT',(-2.72,-.5,tz+.46),20,(1,.6,.27),.04);spot('atlas',(-2.95,-1.2,.5),(-1.8,-1.2,1.35));load('Lantern_01',(-1.86,-.72,tz),.4,1.1)
    # dome wheel right
    box('wb',(.5,.5,.9),(2.75,-.1,.45),gm(),.02);box('wt',(.6,.6,.08),(2.75,-.1,.93),iron(),.012);W=(2.75,-.42,1.45);hoop('wl',.46,.54,.05,W,brass(),FRONT)
    for k in range(4):box('ws',(1.0,.035,.045),W,brass(),.006,(0,k*pi/4,0))
    cyl('wh',.1,.14,W,brass2(),FRONT,.02);box('wc',(.2,.3,.62),(2.75,-.18,1.25),iron(),.02);hoop('w2',.3,.42,.06,(2.98,-.12,1.75),iron(),FRONT);[box('gt',(.05,.06,.05),(2.98+sin(k*pi/12)*.43,-.12,1.75+cos(k*pi/12)*.43),iron(),.006,(0,k*pi/12,0)) for k in range(24)]
    for k in range(8):
        a=k*pi/4;cyl('wk',.018,.12,(W[0]+sin(a)*.5,W[1]-.07,W[2]+cos(a)*.5),flat('bake',(.05,.02,.012),.3,coat=.6),FRONT,.006,seg=24)
    spot('wheel',(2.2,-.5,.4),(3.45,-.5,2.15))
    # way on
    e=D.objects.new('dw',None);bpy.context.collection.objects.link(e);n=len(D.objects);a=radians(52);old=set(D.objects);steel_door(0,0,1.05,2.1)
    for o in set(D.objects)-old:o.parent=e
    e.location=(sin(a)*(R-.2),cos(a)*(R-.2),0);e.rotation_euler=(0,0,-a);spot('door',(3.55,3.4,0),(4.55,2.7,2.25))
    e=D.objects.new('dw',None);bpy.context.collection.objects.link(e);old=set(D.objects);load('steel_frame_shelves_03',(0,-.3,0),0,.95)
    for k in range(3):books(-.9,-.3,.93+k*.44 if k else .0,.5,seed=90+k) if 0 else None
    for o in set(D.objects)-old:
        if o.parent is None:o.parent=e
    a=radians(-48);e.location=(sin(a)*(R-.35),cos(a)*(R-.35),0);e.rotation_euler=(0,0,-a)
    tint(load('metal_stool_01',(-.75,-1.15,0),0,.85),(.7,.6,.5));load('wooden_ladder',(-1.75,2.3,0),radians(60),1.6);lamp('SPOT',(1.6,-1.5,4.0),170,(1,.8,.55),.2,(4.1,3.2,1.1),32)
    for t in (-64,-22,30,70):
        t=radians(t);p=(sin(t)*(R-.3),cos(t)*(R-.3),1.78);lamp('POINT',p,16,(1,.58,.27),.06);ball('wl',.05,p,flat('bulb',(1,.7,.4),.3,emit=(1,.6,.28),power=16));hoop('wr',.055,.075,.12,p,brass())
    lamp('AREA',(.2,3.6,7.0),380,(.45,.62,1),1.6,(0,0,.6));lamp('SPOT',(-1.8,-4.4,4.4),240,(1,.74,.46),.25,(.1,.3,1.9),40);lamp('SPOT',(3.6,-3.6,4.0),110,(1,.76,.5),.2,(2.8,-.2,1.2),34);lamp('AREA',(0,-6,3.5),70,(.5,.72,.85),3,(0,0,1.5))
    haze((11,11,7.6),(0,0,3.8),.009)
    if cover:cam((-1.0,-4.7,.8),(.12,.5,2.45),26);return render('cover',1500,1900,96,exposure=1.75)
    cam((0,-5.2,1.55),(0,0,2.32),18.5);render('dome',3840,2160,72,exposure=1.75)
def cover():dome(True)
def close_atlas():
    reset();dark();box('t',(3,3,.05),(0,0,-.03),pbr('deskw','walnut_veneer',.9,(.5,.36,.27),.7),0);w=.62
    for s in (-1,1):
        box('pg',(w,.95,.04),(s*w/2,0,.02),flat('pap',(.62,.52,.36),.8),.008);plane('pp',w*.97,.92,(s*w/2,0,.043),picture('pg%d'%s,ART+('/map-blank.png' if s<0 else '/chart-sq.png')))
        box('cv',(w+.03,1.0,.012),(s*w/2,0,.002),flat('cvr',(.1,.03,.02),.5,bump=.3),.003)
    cyl('sp',.006,.92,(0,0,.044),flat('sh',(.1,.07,.04),.9),FRONT)
    load('vintage_oil_lamp',(-.42,.72,0),0,.8);load('seadogs_compass',(.46,.68,0),.4,2);load('magnifying_glass_01',(0,0,-9),0,1)
    lamp('POINT',(-.42,.62,.5),16,(1,.62,.3),.05);lamp('AREA',(1.2,1,1.4),12,(.45,.65,1),1,(0,0,0));lamp('AREA',(0,-1,2),10,(1,.88,.74),1.4,(0,0,0));spot('page',(-w,.46,.04),(0,-.46,.04))
    cam((0,-.5,2.05),(0,.02,0),38);render('c-atlas',1200,1500,110,exposure=.5)
def crt(loc,s=1,rot=0):
    e=D.objects.new('crt',None);bpy.context.collection.objects.link(e);e.location=loc;e.rotation_euler=(0,0,rot);e.scale=(s,)*3;g=pm()
    box('bd',(.98,.6,.84),(0,.1,.42),g,.05,parent=e);box('bz',(.84,.05,.66),(0,-.2,.47),iron(),.045,parent=e);box('bz2',(.76,.04,.58),(0,-.215,.47),black(),.05,parent=e)
    o=box('scr',(.68,.05,.5),(0,-.225,.47),flat('crt',(.004,.016,.011),.06,coat=1),.06,parent=e)
    for i in range(6):cyl('kb',.022,.03,(-.3+i*.085,-.215,.085),black() if i%2 else brass2(),FRONT,.006,parent=e,seg=32)
    for i in range(3):cyl('lm',.012,.02,(.26+i*.045,-.21,.085),flat('lens_off',(.03,.045,.035),.08,coat=1),FRONT,.005,parent=e,seg=24)
    return e
def radio_front(x,z,y,s=1,dial=True):
    """Receiver face 1.5 x 1.05: scale window, meter, speaker, knob."""
    e=D.objects.new('rad',None);bpy.context.collection.objects.link(e);e.location=(x,y,z);e.scale=(s,)*3;g=pbr('rg','green_metal_rust',1.8,(.55,.78,.64),.7)
    box('bd',(1.56,.5,1.12),(0,.25,0),g,.04,parent=e);box('fp',(1.46,.03,1.02),(0,-.01,0),flat('rpanel',(.03,.045,.038),.38,.55,bump=.12,wear=1.2,coat=.15),.012,parent=e)
    cr=flat('ivory',(.62,.5,.3),.5,bump=.05)
    box('wf',(1.24,.05,.3),(0,-.03,.29),brass(),.014,parent=e);box('wi',(1.18,.052,.24),(0,-.034,.29),cr,.006,parent=e)
    box('mf',(.42,.05,.3),(-.44,-.03,-.09),brass(),.014,parent=e);box('mi',(.37,.052,.25),(-.44,-.034,-.09),cr,.006,parent=e)
    if dial:
        k=D.objects.new('kn',None);bpy.context.collection.objects.link(k);k.parent=e;k.location=(.16,-.05,-.22);k.rotation_euler=FRONT;knob(k)
    for i in range(9):box('gr',(.4,.02,.014),(.545 if 0 else -.44,-.03,-.29-i*.022),black(),.003,parent=e)
    for i in range(2):cyl('sk',.035,.05,(.58,-.05,-.02-i*.17),black(),FRONT,.008,parent=e,seg=40);cyl('st',.03,.02,(.58,-.075,-.02-i*.17),brass2(),FRONT,.004,parent=e,seg=40)
    for a in (-1,1):
        for b in (-1,1):cyl('sc',.018,.02,(a*.69,-.03,b*.47),brass2(),FRONT,.004,parent=e,seg=24)
        hoop('hd',.0,.02,.5,(a*.8,-.08,0),brass(),parent=e) if 0 else None
    return e
def knob(p):
    hoop('sk',.2,.235,.012,(0,0,-.012),brass(),parent=p);lathe('kb',[(0,0),(.2,0),(.2,.02),(.165,.035),(.16,.1),(.15,.112),(.05,.112),(.045,.105),(0,.105)],(0,0,0),flat('bakel',(.02,.012,.009),.26,coat=.8,bump=.03),parent=p)
    for i in range(48):t=i*pi/24;cyl('rd',.0062,.075,(sin(t)*.162,cos(t)*.162,.068),flat('bakel',(.02,.012,.009),.26),parent=p,seg=12,bev=.002)
    cyl('cp',.05,.03,(0,0,.11),brass2(),parent=p,bev=.01);box('mk',(.012,.06,.006),(0,.11,.114),flat('ivoryw',(.9,.82,.62),.4),.002,parent=p);cyl('fg',.028,.02,(.0,-.1,.108),flat('bakel2',(.05,.03,.02),.2,coat=1),parent=p,bev=.009)
def morse(loc,s=1,down=False,rot=0):
    e=D.objects.new('mk',None);bpy.context.collection.objects.link(e);e.location=loc;e.scale=(s,)*3;e.rotation_euler=(0,0,rot)
    box('b',(.62,.34,.035),(0,0,.018),pbr('walnut','dark_wood',.5,(.6,.62,.5),.45),.012,parent=e);box('bp',(.54,.26,.012),(0,0,.041),brass(),.004,parent=e)
    for q in (-1,1):box('ps',(.04,.03,.12),(.02,q*.07,.1),brass2(),.006,parent=e);cyl('ps',.012,.05,(.02,q*.09,.13),steel(),FRONT,.003,parent=e,seg=24)
    cyl('an',.026,.03,(-.17,0,.062),brass(),parent=e);cyl('an',.012,.03,(-.17,0,.09),copper(),parent=e);cyl('as',.03,.04,(.2,0,.065),brass(),parent=e)
    a=D.objects.new('arm',None);bpy.context.collection.objects.link(a);a.parent=e;a.location=(.02,0,.13);a.rotation_euler=(0,radians(-6.5 if down else 2.5),0)
    box('ar',(.52,.034,.022),(-.02,0,0),brass2(),.007,parent=a);cyl('ax',.014,.15,(0,0,0),steel(),FRONT,.003,parent=a,seg=24);cyl('sc',.01,.09,(.2,0,-.01),steel(),parent=a,seg=24);cyl('sn',.022,.014,(.2,0,.03),brass2(),parent=a,seg=32);cyl('ct',.01,.05,(-.17,0,-.02),steel(),parent=a,seg=24)
    lathe('kn',[(0,0),(.05,0),(.072,.012),(.076,.026),(.066,.036),(.04,.038),(0,.032)],(-.265,0,.018),flat('bakel',(.02,.012,.009),.2,coat=1),parent=a);cyl('kr',.03,.02,(-.265,0,.012),brass2(),parent=a,seg=40)
    for px,py in ((.24,-.1),(.24,.1)):cyl('tm',.022,.045,(px,py,.066),brass2(),parent=e,bev=.008,seg=32);tube('wr',[(px,py,.06),(px+.12,py*1.3,.03),(px+.3,py*2.2,.012),(px+.55,py*2.6,.012)],.007,flat('redw',(.3,.02,.015),.45) if py>0 else black(),parent=e)
    return e
def exit_door(x,z0,y,w=1.9,h=2.5,fit=True,scale=1):
    m=gm();box('d',(w,.2,h),(x,y+.1,z0+h/2),m,.05);box('d2',(w-.24,.05,h-.24),(x,y-.02,z0+h/2),m,.03)
    for q in (-1,1):box('rb',(w-.3,.05,.1),(x,y-.06,z0+h/2+q*h*.33),iron(),.014);box('rv',(.1,.05,h-.3),(x+q*(w/2-.2),y-.055,z0+h/2),iron(),.014)
    for q in (-1,1):
        rivets([(x+q*(w/2-.06),z0+.12+i*(h-.24)/11) for i in range(12)],.02,y-.008);rivets([(x+q*(w/2-.2),z0+.3+i*(h-.6)/9) for i in range(10)],.016,y-.085)
        rivets([(x-w/2+.3+i*(w-.6)/8,z0+h/2+q*h*.33) for i in range(9)],.016,y-.09)
        box('hn',(.16,.16,.34),(x-w/2-.02,y-.02,z0+h/2+q*h*.3),iron(),.02);cyl('hp',.05,.4,(x-w/2-.06,y-.07,z0+h/2+q*h*.3),steel())
    cz=z0+h*.5;hoop('bs',.0,.24,.06,(x,y-.06,cz),iron(),FRONT);hoop('br',.23,.26,.075,(x,y-.06,cz),brass(),FRONT);cyl('bc',.07,.1,(x,y-.09,cz),steel(),FRONT,.012)
    kx=x-w*.3;box('kp',(.17,.02,.26),(kx,y-.05,cz),brass(),.008);cyl('kr',.045,.022,(kx,y-.064,cz+.02),brass2(),FRONT,.006);cyl('k1',.012,.012,(kx,y-.073,cz+.028),black(),FRONT,.001);box('k2',(.01,.012,.04),(kx,y-.073,cz+.01),black(),0);rivets([(kx+a*.065,cz+b*.11) for a in (-1,1) for b in (-1,1)],.008,y-.06,brass2())
    lx=x+w*.3;box('lp',(.17,.03,.66),(lx,y-.05,cz),iron(),.012);box('ls',(.05,.032,.54),(lx,y-.053,cz),black(),.004);[box('lb',(.012,.036,.56),(lx+q*.035,y-.056,cz),brass(),.003) for q in (-1,1)]
    if fit:wheel((x,y-.17,cz));lever((lx,y-.09,cz+.2))
    return dict(cx=x,cz=cz,kx=kx,lx=lx)
def wheel(loc,s=1):
    e=D.objects.new('wh',None);bpy.context.collection.objects.link(e);e.location=loc;e.rotation_euler=FRONT;e.scale=(s,)*3
    r=.34;tube('rm',[(r*sin(k*pi/8),r*cos(k*pi/8),0) for k in range(16)],.026,flat('redwh',(.22,.02,.014),.35,.2,bump=.15,coat=.3,wear=.5),e,True,8)
    for k in range(5):t=k*2*pi/5;box('sp',(.03,r,.024),(sin(t)*r/2,cos(t)*r/2,0),flat('redwh',(.22,.02,.014),.35),.006,(0,0,-t),e);
    cyl('hb',.075,.05,(0,0,0),iron(),parent=e,bev=.012);cyl('nt',.036,.08,(0,0,.01),brass2(),parent=e,bev=.008,seg=6);cyl('mk',.016,.012,(0,r,.026),flat('ivoryw',(.9,.82,.62),.4),parent=e,seg=24);return e
def lever(loc,s=1):
    e=D.objects.new('lv',None);bpy.context.collection.objects.link(e);e.location=loc;e.scale=(s,)*3
    box('st',(.03,.1,.05),(0,-.02,0),steel(),.006,parent=e);cyl('gr',.03,.3,(0,-.09,0),flat('redwh',(.22,.02,.014),.35,.2),(0,pi/2,0),.012,parent=e)
    for q in (-1,1):hoop('gb',.02,.036,.02,(q*.12,-.09,0),brass2(),(0,pi/2,0),parent=e);
    return e
def control():
    reset();W,Dp,H=7.6,4.6,3.5;room(W,Dp,H,conc(),floorc(),conc())
    wx,wz,ww,wh=-.95+.02,2.55,.0,.0
    box('bw',(W,.2,H),(0,.1,H/2),conc(),0)
    for i in range(5):box('ib',(.16,Dp+3,.24),(-3+i*1.5,-Dp/2,H-.12),iron(),.01)
    pipe('pp',[(-3.8,-.2,3.05),(1.75,-.2,3.05),(1.75,-.2,3.5)],.06,gm());cable_run(-3.8,1.6,2.8,-.06,5,.02)
    # long console
    wd=gm();box('ds',(4.7,.95,.07),(-1.1,-.55,.82),pbr('bench','walnut_veneer',1.0,(.42,.38,.32),.6),.012);box('df',(4.6,.05,.75),(-1.1,-.95,.4),wd,.01)
    for i in range(6):box('dp',(.62,.03,.56),(-3.02+i*.77,-.985,.4),wd,.02);hoop('dh',.03,.04,.012,(-3.02+i*.77,-1.01,.58),brass(),FRONT)
    radio_front(-2.45,1.37,-.72,.92);spot('radio',(-3.18,-.75,.87),(-1.72,-.75,1.9))
    crt((-.2,-.52,.855),1.12);spot('orion',(-.76,-.76,.88),(.36,-.76,1.82))
    morse((-1.22,-.76,.856),.62,rot=radians(-62));spot('telegraph',(-1.48,-.9,.85),(-.93,-.9,1.03))
    s=load('vintage_spacecraft_instrument',(.86,-.55,.995),radians(-12),1.05);load('retro_multimeter',(1.02,-.6,1.14),radians(-20),.7);load('vintage_radio_transceiver',(0,-9,0),0,1) if 0 else None
    load('television_02',(-3.02,-.5,1.9) if 0 else (.86,-9,0),0,1)
    # rack of instruments above
    for i in range(3):
        x=-.95+i*.92;box('rk',(.86,.3,.62),(x,-.17,2.32),pm(),.016)
        for a in range(3):hoop('gz',.075,.092,.03,(x-.26+a*.26,-.335,2.44),brass(),FRONT);cyl('gf',.076,.012,(x-.26+a*.26,-.33,2.44),flat('dial',(.75,.7,.55),.5),FRONT);box('nd',(.006,.006,.07),(x-.26+a*.26+.012,-.342,2.46),black(),0,(0,.6-a*.5+i*.3,0))
        for a in range(8):cyl('sw',.014,.03,(x-.3+a*.086,-.335,2.18),brass2() if (a+i)%3 else flat('amber',(1,.5,.1),.3,emit=(1,.42,.08),power=3),FRONT,.005,seg=24)
    load('vintage_telephone_wall_clock',(-3.1,-.05,2.15),0,1.0);load('industrial_wall_lamp',(-1.95,-.02,2.45),0,1.1);lamp('POINT',(-1.95,-.27,2.4),16,(1,.62,.3),.06)
    exit_door(2.62,.06,-.1,1.5,2.3);spot('exit',(1.85,-.2,.05),(3.4,-.2,2.75))
    for q in (-1,1):box('ef',(.22,.36,2.55),(2.62+q*.88,-.06,1.27),iron(),.02)
    box('ef',(1.98,.36,.3),(2.62,-.06,2.56),iron(),.02);lamps3(2.62,2.57,-.25,.3,.055)
    tint(load('ArmChair_01',(.55,-2.6,0),radians(150),.95),(.1,.09,.08)) if 0 else None
    tint(load('metal_stool_01',(-.35,-1.55,0),0,.8),(.7,.62,.52));load('industrial_storage_cart',(-3.3,-2.6,0),radians(80),.8);tint(load('worn_metal_rack',(3.45,-1.9,0),-pi/2,1.05),(.6,.7,.65));load('metal_toolbox',(3.4,-1.75,.98) if 0 else (3.35,-1.9,.12),-1.4,1)
    for i,(x,y,r) in enumerate(((-.62,-.86,.2),(-1.62,-.8,-.4))):plane('nt%d'%i,.2,.28,(x,y,.858),picture('nt%d'%i,ART+'/map-blank.png'),(0,0,r))
    load('industrial_pipe_lamp',(.42,-.42,.856),radians(200),1.15);lamp('POINT',(.42,-.6,1.2),7,(1,.62,.3),.03)
    lamp('SPOT',(-2.4,-3.4,3.2),120,(1,.78,.5),.2,(-2.4,-.6,1.3),36);lamp('SPOT',(-.2,-3.6,3.2),90,(.75,.95,.85),.2,(-.2,-.6,1.3),34);lamp('SPOT',(2.6,-3.4,3.2),150,(1,.78,.52),.2,(2.62,0,1.3),42);lamp('AREA',(0,-4.6,3.1),65,(.45,.66,.85),3,(0,-.5,1.2));lamp('AREA',(-3.6,-2.2,2.6),40,(.42,.62,1),.9,(-1,-1,.8))
    haze((W,Dp+1.5,H),(0,-Dp/2,H/2),.012);cam((0,-5.3,1.86),(0,0,1.45),21.8);render('control',3840,2160,72,exposure=1.45)
def close_radio():
    reset();dark();back(conc(),1.2,6);box('t',(4,1.6,.08),(0,0,-.85),pbr('bench','walnut_veneer',1.0,(.42,.38,.32),.6),.012);radio_front(0,-.25,-.25,1,False)
    box('spk',(1.2,.4,.62),(0,.1,.72),pbr('walnut','dark_wood',.8,(.6,.62,.5),.5),.04);box('spi',(1.02,.03,.44),(0,-.1,.72),black(),.02)
    for i in range(17):box('sl',(.018,.03,.44),(-.48+i*.06,-.115,.72),brass(),.005)
    lamp('SPOT',(-1.4,-2.4,1.8),110,(1,.76,.48),.12,(0,-.2,-.1),55);lamp('AREA',(1.8,-1.4,.6),24,(.45,.68,1),.8,(0,0,0));lamp('AREA',(0,-3,-.9),20,(1,.92,.82),2.4,(0,0,-.2))
    spot('scale',(-.59,-.31,.16),(.59,-.31,-.08));spot('meter',(-.625,-.31,-.215),(-.255,-.31,-.465));spot('knob',(-.075,-.3,-.235),(.395,-.3,-.705));spot('speaker',(-.51,-.12,.94),(.51,-.12,.5));cam((0,-4.6,.12),(0,-.2,.02),76);render('c-radio',1200,1500,120,exposure=.5)
    reset();dark();e=D.objects.new('k',None);bpy.context.collection.objects.link(e);knob(e);lamp('AREA',(-1.0,1.4,1.5),22,(1,.82,.6),.6,(0,0,0));lamp('AREA',(1.4,-.4,1.2),12,(.5,.7,1),.8,(0,0,0));lamp('AREA',(0,0,2.5),2.5,(1,.95,.9),1.6,(0,0,0));cam((0,0,3),(0,.0001,0),ortho=.48);render('s-knob',900,900,110,True,.5)
def close_morse():
    for dn in (0,1):
        reset();dark();box('t',(4,4,.08),(0,0,-.04),pbr('bench','walnut_veneer',1.0,(.42,.38,.32),.6),0);morse((.04,0,0),1,bool(dn),radians(62));plane('pg',.5,.7,(-.62,.45,.003),picture('nt',ART+'/map-blank.png'),(0,0,.3));load('brass_candleholders',(.62,.62,0),0,.8,only=['01'])
        lamp('SPOT',(-1.0,1.0,1.5),46,(1,.74,.45),.06,(0,0,0),60);lamp('AREA',(1.4,.2,1.0),14,(.45,.68,1),.7,(0,0,0));lamp('AREA',(-.2,-1.6,1.4),9,(1,.9,.8),1.2,(0,0,0));spot('knob',(-.2,-.32,.2),(.02,-.15,.12))
        cam((-.12,-1.35,1.12),(0,.0,.04),50);render('c-morse'+('-down' if dn else ''),1200,1500,110,exposure=.5)
def exit_wall():
    for q in (-1,1):box('ef',(1.4,.7,4),(q*(.95+.72),0,1),iron() if 0 else conc(),.03);box('eg',(.16,.76,2.9),(q*1.04,-.03,1.3),iron(),.02)
    box('ef',(4,.7,1.6),(0,0,3.42),conc(),.03);box('eg',(2.24,.76,.36),(0,-.03,2.74),iron(),.02);box('fl',(5,5,.1),(0,-2,-.05),floorc(),0);lamps3(0,2.74,-.42,.42,.085)
    rivets([(-1.0+i*.25,2.88) for i in range(9)],.018,-.41);rivets([(-1.0+i*.25,2.6) for i in range(9)],.018,-.41)
def exit_light():
    lamp('SPOT',(-1.8,-3.2,3.4),260,(1,.76,.48),.15,(0,0,1.3),50);lamp('AREA',(2.4,-2,2.0),50,(.45,.68,1),1,(0,0,1.2));lamp('AREA',(0,-4.4,1.0),44,(1,.92,.82),2,(0,0,1.2))
def close_exit():
    reset();dark();exit_wall();d=exit_door(0,.03,.02,1.92,2.52,False);exit_light()
    spot('lamps',(-.42,-.45,2.74),(.42,-.45,2.74));spot('lampr',(-.085,-.45,2.825),(.085,-.45,2.655));spot('wheel',(-.36,-.15,d['cz']+.36),(.36,-.15,d['cz']-.36));spot('key',(d['kx'],-.06,d['cz']+.02),(d['kx'],-.06,d['cz']+.02));spot('slot',(d['lx'],-.05,d['cz']+.24),(d['lx'],-.05,d['cz']-.24));spot('leaf',(-.96,0,2.55),(.96,0,.03))
    cam((0,-6.4,1.35),(0,0,1.42),68);render('c-exit',1200,1500,130,exposure=.5)
    reset();dark();wheel((0,0,0)).rotation_euler=(0,0,0);lamp('AREA',(-1.4,1.8,2),50,(1,.82,.6),.8,(0,0,0));lamp('AREA',(1.8,-.4,1.4),26,(.5,.7,1),.9,(0,0,0));lamp('AREA',(0,0,3),5,(1,.95,.9),1.6,(0,0,0));cam((0,0,3),(0,.0001,0),ortho=.76);render('s-wheel',900,900,100,True,.5)
    reset();dark();lever((0,0,0));lamp('AREA',(-.8,-1.6,1.2),20,(1,.82,.6),.6,(0,0,0));lamp('AREA',(1,-1,-.2),8,(.5,.7,1),.6,(0,0,0));cam((0,-2,0),(0,0,0),ortho=.36);render('s-lever',700,350,100,True,.5)
def dawn():
    reset();t=bpy.context.scene.world.node_tree;b=t.nodes['Background'];b.inputs[0].default_value=(.75,.5,.34,1);b.inputs[1].default_value=.16
    exit_wall();e=D.objects.new('hg',None);bpy.context.collection.objects.link(e);old=set(D.objects);exit_door(.96,.03,.0,1.92,2.52,True)
    for o in set(D.objects)-old:
        if o.parent is None:o.parent=e
    e.location=(-.98,.36,0);e.rotation_euler=(0,0,radians(104))
    plane('dw',26,13,(-.6,16,4.95),picture('dawn',ART+'/dawn.jpg',1,1.0),FRONT);plane('sn',14,14,(0,7.6,-.02),flat('snow',(.5,.54,.66),.6,bump=.6,scale=10),(0,0,0))
    lamp('AREA',(1.8,9,4.0),520,(1,.62,.3),1.2,(0,-1,.4));lamp('AREA',(0,-4.2,3),16,(.4,.6,.9),2,(0,0,1));haze((4.2,5,3.4),(0,-2.2,1.6),.011,(1,.85,.7))
    cam((0,-5.2,1.35),(0,0,1.42),56);render('dawn',1200,1500,170,exposure=.35)
def switch():
    for up in (0,1):
        reset();dark();swtch(0,0,0,1,bool(up));lamp('AREA',(-.5,-.9,.7),8,(1,.82,.6),.3,(0,0,0));lamp('AREA',(.7,-.6,-.1),4,(.55,.72,1),.4,(0,0,0));lamp('AREA',(0,-1.2,.1),3,(1,.95,.9),.5,(0,0,0));cam((0,-2,.35),(0,0,.0),ortho=.34);render('s-switch-'+('up' if up else 'down'),600,800,100,True,.5)
if __name__=='__main__':
    for job in sys.argv[1:]:globals()[job]()
