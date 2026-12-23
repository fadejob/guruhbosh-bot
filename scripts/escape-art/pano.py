"""The rooms all around: six square views (a cube) from exactly where the wide picture was taken, with the side behind the camera furnished.
The wide 4K picture lies on the front of this cube in the game, so the puzzles keep their places. Usage: pano.py archive|workshop|dome|control [draft]"""
import sys,archive,rooms
from rooms import *
from archive import *
ROOM=sys.argv[1];FAST='draft' in sys.argv
def turned(fn,loc,ang):
    """Whatever fn builds against the back wall, set up at `loc` and turned."""
    e=D.objects.new('turn',None);bpy.context.collection.objects.link(e);old=set(D.objects);fn()
    for o in set(D.objects)-old:
        if o.parent is None:o.parent=e
    e.location=loc;e.rotation_euler=(0,0,ang)
def wallamp(x,z=2.45,power=16):
    load('industrial_wall_lamp',(x,-.02,z),0,1.1);lamp('POINT',(x,-.27,z-.05),power,(1,.62,.3),.06)
DESK=(.34,.4,.36)
def desk(x,y,a):tint(load('metal_office_desk',(x,y,0),a,1),DESK)
def goods(x,y,zs,a,w=.55,seed=1):
    """Tools and tins on the boards of a rack; a = the way the rack looks."""
    R_=random.Random(seed);n=['metal_toolbox','can_rusted','small_oil_can_01','can_rusted','retro_multimeter','power_box_01','vintage_oil_lamp','binder_notebook']
    for z in zs:
        t=-w
        while t<w:
            m=R_.choice(n[:5]);q=(x+t*cos(a),y+t*sin(a),z)
            bpy.context.view_layer.update();hit=bpy.context.scene.ray_cast(bpy.context.evaluated_depsgraph_get(),Vector(q)+Vector((0,0,.3)),Vector((0,0,-1)))
            if not hit[0] or hit[1].z<.08 or hit[1].z<z-.3:t+=.3;continue
            q=hit[1];load(m,q,a+R_.uniform(-.4,.4),R_.uniform(.95,1.25));t+=.42 if m=='metal_toolbox' else R_.uniform(.18,.3)
def board(x,y,z,w,h,tex,s):frame_pic((s*x,y,z),w,h,tex,(pi/2,0,-s*pi/2))
def rear_archive():
    wd=pbr('wains','dark_wood',1.1,(.42,.5,.42),.6)
    def f():
        box('rw',(7.6,.2,3.7),(0,.1,1.85),WALL(),0);box('wa',(7.4,.05,1.0),(0,-.02,.5),wd,.004);box('rl',(7.4,.1,.06),(0,-.045,1.02),wd,.014);box('sk',(7.4,.08,.17),(0,-.04,.085),wd,.014);box('co',(7.4,.16,.2),(0,-.08,3.6),wd,.05)
        door_wood(0,-.03);frame_pic((1.75,-.06,1.95),.8,1.04,'map-s.png');wallamp(-.95,2.3,18);wallamp(.95,2.3,18)
        tint(load('GothicCabinet_01',(-2.3,-.34,0),0,1.05),(.6,.62,.55));tint(load('GothicCommode_01',(2.0,-.4,0),0,.9),(.5,.55,.48));load('vintage_oil_lamp',(1.75,-.4,.85),0,.9);lamp('POINT',(1.75,-.4,1.3),8,(1,.6,.27),.04);load('vintage_microscope',(2.3,-.42,.85),.4,1)
    turned(f,(0,-7.0,0),pi)
    for i,y in enumerate((-4.35,-5.75)):
        for s in (-1,1):
            tint(load('wooden_bookshelf_worn',(s*3.38,y,0),-s*pi/2,(1,1,1.35)),(.3,.24,.18))
            for k in range(6):books(s*3.42,y+s*.6,.19+k*.441,1.2,-s*pi/2,seed=200+i*10+k+(50 if s>0 else 0))
    lamp('AREA',(0,-5.6,3.45),42,(1,.78,.55),1.4,(0,-6,0));lamp('POINT',(-2.6,-5.0,2.9),16,(1,.66,.36),.1);lamp('POINT',(2.6,-5.0,2.9),16,(1,.66,.36),.1)
def factory_side(y0,y1):
    for s in (-1,1):
        pipe('pp',[(s*3.62,y0,3.05),(s*3.62,y1,3.05)],.07,gm());pipe('pp',[(s*3.66,y0,2.82),(s*3.66,y1,2.82)],.04,copper())
        for i in range(3):pipe('cb',[(s*3.77,y0,2.45+i*.05),(s*3.77,y1,2.45+i*.05)],.018,black())
def rear_workshop():
    def f():
        box('rw',(7.8,.2,3.6),(0,.1,1.8),conc(),0);steel_door(0,-.05,1.1,2.2);wallamp(0,2.75,20)
        load('steel_frame_shelves_03',(-2.2,-.35,0),0,1.0);tint(load('Barrel_01',(1.35,-.5,0),0,1.05),(.35,.5,.42));tint(load('Barrel_01',(2.0,-.6,0),1,1.05),(.5,.3,.2));load('power_box_01',(1.2,-.12,1.7),0,1.3);load('utility_box_02',(2.2,-.1,1.7),0,1.3)
    turned(f,(0,-7.0,0),pi);factory_side(.0,-7.0)
    tint(load('worn_metal_rack',(3.45,-3.9,0),-pi/2,1.05),(.6,.7,.65));load('metal_toolbox',(3.35,-3.9,.12),-1.4,1);load('industrial_storage_cart',(-3.1,-3.6,0),radians(85),.9);load('old_military_compressor',(3.0,-5.6,0),radians(-90),1);desk(-3.2,-5.4,pi/2);load('bench_vice_01',(-3.15,-5.8,.78),pi/2,1.2);load('metal_toolbox',(-3.2,-5.2,.78),1.4,1);load('small_oil_can_01',(-3.0,-5.5,.78),0,1);board(3.72,-5.3,1.75,.75,.98,'blueprint-dim.png',-1);board(3.72,-4.75,1.85,.75,.98,'blueprint-dim.png',1);goods(2.2,-6.65,(.5,1.0,1.5,1.9),0,.7,3);goods(3.42,-3.9,(.57,1.03,1.5),pi/2,.35,5)
    lamp('POINT',(-3.1,-4.6,2.9),30,(1,.68,.4),.1);lamp('POINT',(3.1,-4.6,2.9),30,(1,.68,.4),.1);lamp('AREA',(0,-5.7,3.3),40,(.7,.8,.85),1.4,(0,-6,0))
def rear_control():
    def f():
        box('rw',(7.8,.2,3.5),(0,.1,1.75),conc(),0);steel_door(0,-.05,1.1,2.2);wallamp(0,2.75,20)
        cabinet(-2.0,-.35,1.05,.55,2.05);load('power_box_01',(1.2,-.12,1.7),0,1.3);frame_pic((2.3,-.06,1.9),.8,1.04,'chart.png')
    turned(f,(0,-6.75,0),pi);factory_side(.0,-6.8)
    desk(3.15,-4.3,-pi/2);board(3.72,-4.4,1.95,.8,1.04,'map-s.png',1);board(3.72,-5.7,1.9,.7,.91,'blueprint-dim.png',-1);goods(3.42,-1.9,(.57,1.03,1.5),pi/2,.35,7);goods(-3.35,-4.4,(.5,1.0,1.5,1.9),pi/2,.6,9);load('vintage_radio_transceiver',(3.2,-4.1,.78),-pi/2,1);load('television_02',(3.2,-4.75,.78),-pi/2,1)
    load('steel_frame_shelves_03',(-3.35,-4.4,0),pi/2,1);tint(load('metal_stool_01',(2.35,-4.3,0),0,.8),(.7,.62,.52));tint(load('ArmChair_01',(-2.4,-5.7,0),radians(130),1),(.2,.26,.22))
    lamp('POINT',(-3.0,-4.2,2.9),26,(1,.68,.4),.1);lamp('POINT',(3.0,-4.2,2.9),26,(1,.68,.4),.1);lamp('AREA',(0,-5.6,3.2),34,(.6,.78,.9),1.4,(0,-6,0))
def rear_dome():
    A=radians(20);R=5.4;w=D.objects['wall'];bpy.context.view_layer.update()
    b=bmesh.new();b.from_mesh(w.data);M=w.matrix_world
    gone=[f for f in b.faces if (lambda c:abs(math.atan2(c.x,-c.y))<A)(M@f.calc_center_median())];bmesh.ops.delete(b,geom=gone,context='FACES');b.to_mesh(w.data);b.free()
    for o in list(D.objects):
        if o.name.startswith('pl') and o.type=='MESH' and abs(math.atan2(o.location.x,-o.location.y))<A:D.objects.remove(o)
    X=R*sin(A);Y=-R*cos(A)
    for s in (-1,1):box('vs',(.2,2.9,2.4),(s*(X+.1),Y-1.35,1.2),conc(),0);box('vp',(.26,.3,2.25),(s*X,Y,1.12),pbr('pil','dark_wood',1,(.3,.46,.38),.6),.02)
    box('vc',(2*X+.4,2.9,.15),(0,Y-1.4,2.36),conc(),0);box('vf',(2*X+.4,3.2,.1),(0,Y-1.4,-.055),floorc(),0)
    def f():
        box('rw',(2*X+.4,.2,2.4),(0,.1,1.2),conc(),0);steel_door(0,-.05,1.0,2.0)
        for s in (-1,1):p=(s*.95,-.12,1.75);lamp('POINT',p,9,(1,.58,.27),.06);ball('wl',.05,p,flat('bulb',(1,.7,.4),.3,emit=(1,.6,.28),power=16));hoop('wr',.055,.075,.12,p,brass())
    turned(f,(0,Y-2.6,0),pi)
    box('cr',(.62,.5,.42),(1.3,Y-1.9,.21),pbr('bench','walnut_veneer',1.0,(.5,.42,.34),.8),.012);load('Lantern_01',(1.3,Y-1.9,.42),.3,1.3);lamp('POINT',(1.3,Y-1.9,.75),14,(1,.62,.3),.04);lamp('AREA',(0,Y-1.3,2.2),26,(1,.76,.52),1.2,(0,Y-1.3,0));tint(load('metal_stool_01',(-1.4,Y-2.0,0),0,.85),(.7,.6,.5));board(X-.02,Y-1.3,1.45,.7,.91,'chart.png',1);board(X-.02,Y-1.3,1.45,.7,.91,'map-s.png',-1)
    for t in (-104,-140,104,140):
        t=radians(t);p=(sin(t)*(R-.3),cos(t)*(R-.3),1.78);lamp('POINT',p,16,(1,.58,.27),.06);ball('wl',.05,p,flat('bulb',(1,.7,.4),.3,emit=(1,.6,.28),power=16));hoop('wr',.055,.075,.12,p,brass())
    for t,n,r,z in ((-112,'GothicCabinet_01',.5,1.0),(112,'GothicCommode_01',.5,.95),(78,'worn_metal_rack',.5,1.0)):
        t=radians(t);tint(load(n,(sin(t)*(R-r),cos(t)*(R-r),0),-t,z),(.75,.8,.7))
    lamp('AREA',(0,-3.4,5.2),60,(.5,.68,1),2,(0,-4,0))
FACES=[('f',0,0,1536),('r',-90,0,2048),('b',180,0,2048),('l',90,0,2048),('u',0,90,1024),('d',0,-90,1024)]
def shoot(name,w,h,samples=72,exposure=0,**k):
    c=bpy.context.scene.camera;p=c.location.copy();q=c.matrix_world.copy();f=c.data
    bpy.context.view_layer.update();v=(c.matrix_world.to_quaternion()@Vector((0,0,-1)))
    json.dump({'pitch':math.degrees(math.asin(v.z)),'hfov':math.degrees(2*math.atan(18/f.lens))},open(f'{OUT}/{name}-look.json','w'))
    globals()['rear_'+name]()
    for o in D.objects:
        if o.type=='LIGHT':o.visible_camera=False
    SPOTS.clear()
    for n,yaw,pitch,size in FACES:
        d=D.cameras.new('p');d.sensor_width=36;d.lens=18;d.clip_start=.02;o=D.objects.new('p',d);bpy.context.collection.objects.link(o);o.location=p;o.rotation_euler=(radians(90+pitch),0,radians(yaw));bpy.context.scene.camera=o
        s=size//7 if FAST else size;_render(f'{name}-{n}',s,s,8 if FAST else 56,exposure=exposure)
_render=render;rooms.render=archive.render=shoot
if ROOM=='archive':scene();shoot('archive',1,1,exposure=1.0)
else:getattr(rooms,ROOM)()
