"""Small helpers to build and render the observatory with Blender (bpy). Models and textures: Poly Haven, CC0."""
import bpy,bmesh,math,os,json,random,time
from math import pi,sin,cos,radians
from mathutils import Vector,Matrix,Euler
from bpy_extras.object_utils import world_to_camera_view
PH=os.environ['PH'];ART=os.environ['ART'];OUT=os.environ['OUT'];DRAFT=os.environ.get('DRAFT')
D=bpy.data
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear();SPOTS.clear()
    s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.device='CPU'
    s.world=D.worlds.new('w');s.world.use_nodes=True
    s.world.node_tree.nodes['Background'].inputs[0].default_value=(.02,.035,.06,1)
    s.world.node_tree.nodes['Background'].inputs[1].default_value=.25
    s.view_settings.view_transform='AgX'
    try:s.view_settings.look='AgX - Medium High Contrast'
    except Exception as e:print(e)
MATS={};SPOTS={}
def _new(name):
    m=D.materials.new(name);m.use_nodes=True;n=m.node_tree;return m,n,n.nodes['Principled BSDF']
def flat(name,color,rough=.5,metal=0,emit=None,power=0,bump=0,scale=40,coat=0,wear=0):
    """Plain material with uneven roughness and a little relief so nothing looks like plastic."""
    if name in MATS:return MATS[name]
    m,t,b=_new(name);b.inputs['Base Color'].default_value=(*color,1);b.inputs['Metallic'].default_value=metal;b.inputs['Roughness'].default_value=rough
    if coat:b.inputs['Coat Weight'].default_value=coat
    if emit:b.inputs['Emission Color'].default_value=(*emit,1);b.inputs['Emission Strength'].default_value=power
    c=t.nodes.new('ShaderNodeTexCoord')
    n=t.nodes.new('ShaderNodeTexNoise');n.inputs['Scale'].default_value=scale/6;n.inputs['Detail'].default_value=8;t.links.new(c.outputs['Object'],n.inputs['Vector'])
    if not emit:
        r=t.nodes.new('ShaderNodeMapRange');r.inputs[1].default_value=.3;r.inputs[2].default_value=.7;r.inputs[3].default_value=max(.05,rough-.12);r.inputs[4].default_value=min(1,rough+.16);t.links.new(n.outputs[0],r.inputs[0]);t.links.new(r.outputs[0],b.inputs['Roughness'])
        if wear:
            x=t.nodes.new('ShaderNodeMix');x.data_type='RGBA';x.inputs[6].default_value=(*color,1);x.inputs[7].default_value=(*[k*wear for k in color],1);t.links.new(r.outputs[0],x.inputs[0]);
            q=t.nodes.new('ShaderNodeMapRange');q.inputs[1].default_value=.38;q.inputs[2].default_value=.62;t.links.new(n.outputs[0],q.inputs[0]);t.links.new(q.outputs[0],x.inputs[0]);t.links.new(x.outputs[2],b.inputs['Base Color'])
    if bump:
        f=t.nodes.new('ShaderNodeTexNoise');f.inputs['Scale'].default_value=scale*4;f.inputs['Detail'].default_value=6;t.links.new(c.outputs['Object'],f.inputs['Vector'])
        u=t.nodes.new('ShaderNodeBump');u.inputs['Strength'].default_value=bump;u.inputs['Distance'].default_value=.002;t.links.new(f.outputs[0],u.inputs['Height']);t.links.new(u.outputs[0],b.inputs['Normal'])
    MATS[name]=m;return m
def pbr(name,tex,size=1.5,tint=(1,1,1),rough=1.,metal=None,normal=1.,gamma=1.):
    """Poly Haven texture, laid on in metres from three sides."""
    k=name
    if k in MATS:return MATS[k]
    m,t,b=_new(name);g=t.nodes.new('ShaderNodeTexCoord');mp=t.nodes.new('ShaderNodeMapping');mp.inputs['Scale'].default_value=(1/size,)*3;t.links.new(g.outputs['Object'],mp.inputs[0])
    def img(f,nc):
        p=f'{PH}/tex/{tex}/{f}.jpg'
        if not os.path.exists(p):return None
        n=t.nodes.new('ShaderNodeTexImage');n.image=D.images.load(p,check_existing=True);n.projection='BOX';n.projection_blend=.15
        if nc:n.image.colorspace_settings.name='Non-Color'
        t.links.new(mp.outputs[0],n.inputs[0]);return n
    c=img('Diffuse',0);h=t.nodes.new('ShaderNodeMix');h.data_type='RGBA';h.blend_type='MULTIPLY';h.inputs[0].default_value=1;h.inputs[7].default_value=(*tint,1);t.links.new(c.outputs[0],h.inputs[6])
    ga=t.nodes.new('ShaderNodeGamma');ga.inputs[1].default_value=gamma;t.links.new(h.outputs[2],ga.inputs[0]);t.links.new(ga.outputs[0],b.inputs['Base Color'])
    r=img('Rough',1)
    if r:
        x=t.nodes.new('ShaderNodeMath');x.operation='MULTIPLY';x.inputs[1].default_value=rough;t.links.new(r.outputs[0],x.inputs[0]);t.links.new(x.outputs[0],b.inputs['Roughness'])
    if metal is not None:b.inputs['Metallic'].default_value=metal
    else:
        e=img('Metal',1)
        if e:t.links.new(e.outputs[0],b.inputs['Metallic'])
    n=img('nor_gl',1)
    if n:
        u=t.nodes.new('ShaderNodeNormalMap');u.inputs[0].default_value=normal;t.links.new(n.outputs[0],u.inputs[1]);t.links.new(u.outputs[0],b.inputs['Normal'])
    MATS[k]=m;return m
def picture(name,path,rough=.7,emit=0,alpha=1):
    m,t,b=_new(name);n=t.nodes.new('ShaderNodeTexImage');n.image=D.images.load(path,check_existing=True);n.extension='EXTEND'
    t.links.new(n.outputs[0],b.inputs['Base Color']);b.inputs['Roughness'].default_value=rough
    if emit:t.links.new(n.outputs[0],b.inputs['Emission Color']);b.inputs['Emission Strength'].default_value=emit
    return m
brass=lambda:flat('brass',(.62,.40,.13),.3,1,bump=.12,scale=30,wear=.42)
brass2=lambda:flat('brass2',(.78,.55,.22),.22,1,bump=.08,scale=30,wear=.6)
copper=lambda:flat('copper',(.75,.31,.15),.28,1,bump=.1,wear=.5)
steel=lambda:flat('steel',(.34,.36,.36),.36,1,bump=.15,wear=.55)
iron=lambda:flat('iron',(.055,.06,.06),.5,.85,bump=.3,wear=1.9)
black=lambda:flat('black',(.012,.013,.013),.45,bump=.1)
green=lambda:pbr('green','green_metal_rust',1.4,(.45,.62,.5),.8)
# ---- shapes ----
def obj(me,name,mat=None,loc=(0,0,0),rot=(0,0,0),parent=None):
    o=D.objects.new(name,me);bpy.context.collection.objects.link(o);o.location=loc;o.rotation_euler=rot
    if mat:o.data.materials.append(mat)
    if parent:o.parent=parent
    return o
def bevel(o,w,seg=3):
    b=o.modifiers.new('b','BEVEL');b.width=w;b.segments=seg;b.limit_method='ANGLE';b.angle_limit=radians(40);b.harden_normals=True;return o
def smooth(o):
    for p in o.data.polygons:p.use_smooth=True
    return o
def box(name,size,loc,mat,bev=.006,rot=(0,0,0),parent=None):
    me=D.meshes.new(name);bm=bmesh.new();bmesh.ops.create_cube(bm,size=1);bmesh.ops.scale(bm,vec=size,verts=bm.verts);bm.to_mesh(me);bm.free()
    o=obj(me,name,mat,loc,rot,parent)
    if bev:smooth(o);bevel(o,bev)
    return o
def lathe(name,prof,loc,mat,rot=(0,0,0),seg=96,parent=None):
    """prof: (radius, height) points turned round z."""
    me=D.meshes.new(name);bm=bmesh.new();v=[[bm.verts.new((r*cos(2*pi*i/seg),r*sin(2*pi*i/seg),z)) for i in range(seg)] if r>1e-6 else [bm.verts.new((0,0,z))] for r,z in prof]
    for a,b in zip(v,v[1:]):
        for i in range(seg):
            j=(i+1)%seg;f=[a[i%len(a)],a[j%len(a)],b[j%len(b)],b[i%len(b)]];f=list(dict.fromkeys(f))
            if len(f)>2:
                try:bm.faces.new(f)
                except ValueError:pass
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(me);bm.free()
    o=smooth(obj(me,name,mat,loc,rot,parent));e=o.modifiers.new('e','EDGE_SPLIT');e.split_angle=radians(35);return o
def cyl(name,r,h,loc,mat,rot=(0,0,0),bev=.004,seg=96,parent=None):
    b=min(bev,r*.4,h*.4);return lathe(name,[(0,-h/2),(r-b,-h/2),(r,-h/2+b),(r,h/2-b),(r-b,h/2),(0,h/2)],loc,mat,rot,seg,parent)
def hoop(name,r0,r1,h,loc,mat,rot=(0,0,0),bev=.004,seg=160,parent=None):
    b=min(bev,(r1-r0)*.4,h*.4);return lathe(name,[(r0,-h/2+b),(r0+b,-h/2),(r1-b,-h/2),(r1,-h/2+b),(r1,h/2-b),(r1-b,h/2),(r0+b,h/2),(r0,h/2-b),(r0,-h/2+b)],loc,mat,rot,seg,parent)
def ball(name,r,loc,mat,parent=None):
    me=D.meshes.new(name);bm=bmesh.new();bm.loops.layers.uv.new('UVMap');bmesh.ops.create_uvsphere(bm,u_segments=128,v_segments=64,radius=r,calc_uvs=True);
    bm.to_mesh(me);bm.free();return smooth(obj(me,name,mat,loc,parent=parent))
def tube(name,pts,r,mat,parent=None,cyclic=False,res=8):
    c=D.curves.new(name,'CURVE');c.dimensions='3D';c.bevel_depth=r;c.bevel_resolution=res;s=c.splines.new('BEZIER');s.bezier_points.add(len(pts)-1);s.use_cyclic_u=cyclic
    for b,p in zip(s.bezier_points,pts):b.co=p;b.handle_left_type=b.handle_right_type='AUTO'
    c.materials.append(mat);o=D.objects.new(name,c);bpy.context.collection.objects.link(o);o.parent=parent;return o
def pipe(name,pts,r,mat,parent=None):
    c=D.curves.new(name,'CURVE');c.dimensions='3D';c.bevel_depth=r;c.bevel_resolution=8;s=c.splines.new('POLY');s.points.add(len(pts)-1)
    for b,p in zip(s.points,pts):b.co=(*p,1)
    c.materials.append(mat);o=D.objects.new(name,c);bpy.context.collection.objects.link(o);o.parent=parent
    for p in pts[1:-1]:smooth(ball(name+'j',r*1.25,p,mat,parent))
    return o
def shape(name,polys,depth,mat,loc=(0,0,0),rot=(0,0,0),scale=1,parent=None,bev=.0):
    """Flat outline(s) in xy, given thickness along z."""
    c=D.curves.new(name,'CURVE');c.dimensions='2D';c.fill_mode='BOTH';c.extrude=depth/2;c.bevel_depth=bev;c.bevel_resolution=2
    for p in polys:
        s=c.splines.new('POLY');s.points.add(len(p)-1);s.use_cyclic_u=True
        for b,(x,y) in zip(s.points,p):b.co=(x*scale,y*scale,0,1)
    c.materials.append(mat);o=D.objects.new(name,c);bpy.context.collection.objects.link(o);o.location=loc;o.rotation_euler=rot;o.parent=parent;return o
def plane(name,w,h,loc,mat,rot=(0,0,0),parent=None):
    me=D.meshes.new(name);me.from_pydata([(-w/2,-h/2,0),(w/2,-h/2,0),(w/2,h/2,0),(-w/2,h/2,0)],[],[(0,1,2,3)]);u=me.uv_layers.new()
    for l,c in zip(u.data,[(0,0),(1,0),(1,1),(0,1)]):l.uv=c
    return obj(me,name,mat,loc,rot,parent)
FRONT=(pi/2,0,0) # a flat thing turned to face the camera (-y)
def arc(r,a0,a1,n=40,cx=0,cy=0):return [(cx+r*sin(a0+(a1-a0)*i/n),cy+r*cos(a0+(a1-a0)*i/n)) for i in range(n+1)]
def signs():
    st=lambda n,a,b:[[((a if i%2==0 else b)*sin(i*pi/n),(a if i%2==0 else b)*cos(i*pi/n)) for i in range(2*n)]]
    o=arc(.44,radians(25),radians(335),60);i=arc(.36,radians(312),radians(48),50,.16,0)
    return {'crescent':[[( -x,y) for x,y in arc(.45,radians(-18),radians(198),60)]+[(-x,y) for x,y in arc(.385,radians(176),radians(4),50,-.2,0)]],
     'triangle':[[(0,.44),(.42,-.32),(-.42,-.32)]],
     'arrow':[[(0,.48),(.3,.1),(.11,.1),(.11,-.46),(-.11,-.46),(-.11,.1),(-.3,.1)]],
     'star':st(5,.48,.2),
     'sun':[arc(.24,0,2*pi,40)[:-1]]+[[(cos(-a)*x-sin(-a)*y,sin(-a)*x+cos(-a)*y) for x,y in ((-.06,.31),(.06,.31),(0,.48))] for a in [k*pi/4 for k in range(8)]],
     'cross':[[(.12,.44),(.12,.12),(.44,.12),(.44,-.12),(.12,-.12),(.12,-.44),(-.12,-.44),(-.12,-.12),(-.44,-.12),(-.44,.12),(-.12,.12),(-.12,.44)]],
     'hourglass':[[(-.34,.42),(.34,.42),(.05,0),(.34,-.42),(-.34,-.42),(-.05,0)]],
     'ring':[arc(.42,0,2*pi,60)[:-1],arc(.24,0,2*pi,60)[:-1]]}
def load(name,loc=(0,0,0),rot=0,scale=1,only=None,skip=None):
    before=set(D.objects);bpy.ops.import_scene.gltf(filepath=f'{PH}/m/{name}/{name}.gltf');new=[o for o in D.objects if o not in before]
    e=D.objects.new(name,None);bpy.context.collection.objects.link(e);keep={}
    for o in new:
        if o.name.startswith('Icosphere') or (only and o.type=='MESH' and not any(o.name.split('.')[0].endswith(k) for k in only)) or (skip and any(k in o.name for k in skip)):
            D.objects.remove(o,do_unlink=True);continue
        if o.parent is None:o.parent=e
        keep[o.name.split('.')[0].replace(name,'~')]=o
    e.location=loc;e.rotation_euler=rot if hasattr(rot,'__len__') else (0,0,rot);e.scale=(scale,)*3 if not hasattr(scale,'__len__') else scale;e['parts']=1
    e.name='E_'+name;PARTS[e.name]=keep;return e
PARTS={}
def tint(e,color,rough=None):
    for o in PARTS[e.name].values():
        for sl in getattr(o,'material_slots',[]):
            m=sl.material
            if not m or m.get('tinted'):continue
            m['tinted']=1;t=m.node_tree;b=next((n for n in t.nodes if n.type=='BSDF_PRINCIPLED'),None)
            if not b:continue
            i=b.inputs['Base Color']
            if i.is_linked:
                x=t.nodes.new('ShaderNodeMix');x.data_type='RGBA';x.blend_type='MULTIPLY';x.inputs[0].default_value=1;x.inputs[7].default_value=(*color,1);t.links.new(i.links[0].from_socket,x.inputs[6]);t.links.new(x.outputs[2],i)
            else:i.default_value=[a*c for a,c in zip(i.default_value[:3],color)]+[1]
    return e
parts=lambda e:PARTS[e.name]
# ---- light ----
def lamp(kind,loc,power,color=(1,.62,.3),size=.1,target=None,spot=60,blend=.6,spread=None):
    l=D.lights.new('l',kind);l.energy=power;l.color=color
    if kind=='AREA':
        l.size=size if not hasattr(size,'__len__') else size[0]
        if hasattr(size,'__len__'):l.shape='RECTANGLE';l.size_y=size[1]
        if spread:l.spread=radians(spread)
    else:l.shadow_soft_size=size
    if kind=='SPOT':l.spot_size=radians(spot);l.spot_blend=blend
    o=D.objects.new('l',l);bpy.context.collection.objects.link(o);o.location=loc;o.visible_camera=False;o.visible_transmission=False
    if target is not None:o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
    return o
def haze(size,loc,density=.012,color=(.8,.88,1)):
    m=D.materials.new('haze');m.use_nodes=True;n=m.node_tree;n.nodes.clear();o=n.nodes.new('ShaderNodeOutputMaterial');v=n.nodes.new('ShaderNodeVolumeScatter');v.inputs['Density'].default_value=density;v.inputs['Color'].default_value=(*color,1);v.inputs['Anisotropy'].default_value=.35;n.links.new(v.outputs[0],o.inputs['Volume']);return box('haze',size,loc,m,0)
def cam(loc,target,lens=24,ortho=None,shift=(0,0),dof=None,f=4):
    c=D.cameras.new('c');c.lens=lens;c.clip_start=.01
    if ortho:c.type='ORTHO';c.ortho_scale=ortho
    c.shift_x,c.shift_y=shift
    if dof:c.dof.use_dof=True;c.dof.focus_distance=dof;c.dof.aperture_fstop=f
    o=D.objects.new('c',c);bpy.context.collection.objects.link(o);o.location=loc;o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler();bpy.context.scene.camera=o;return o
def spot(name,*pts):SPOTS[name]=[Vector(p) for p in pts]
def render(name,w,h,samples=140,clear=False,exposure=0):
    s=bpy.context.scene;k=.36 if DRAFT else 1;s.render.resolution_x=int(w*k);s.render.resolution_y=int(h*k);s.render.film_transparent=clear;s.cycles.film_transparent_glass=clear;s.view_settings.exposure=exposure
    c=s.cycles;c.samples=24 if DRAFT else samples;c.use_adaptive_sampling=True;c.adaptive_threshold=.02;c.use_denoising=True;c.denoiser='OPENIMAGEDENOISE';c.max_bounces=7;c.volume_bounces=0;c.caustics_reflective=False;c.caustics_refractive=False;c.sample_clamp_indirect=6;c.blur_glossy=.6
    s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGBA' if clear else 'RGB';s.render.filepath=f'{OUT}/{name}.png';s.render.use_persistent_data=True
    t=time.time();bpy.context.view_layer.update()
    pts={k:[round(f(v[i] for v in q),4) for f in (min,max) for i in (0,1)] for k,q in ((k,[(lambda p:(p.x,1-p.y))(world_to_camera_view(s,s.camera,x)) for x in v]) for k,v in SPOTS.items())}
    if pts:json.dump(pts,open(f'{OUT}/{name}.json','w'))
    bpy.ops.render.render(write_still=True);print('RENDER',name,round(time.time()-t),'s',flush=True)
