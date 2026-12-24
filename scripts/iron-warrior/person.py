# Gives the supplied "Tony Stark" model a skeleton, so that he can walk when the landing-pad arms have taken the suit off.
# The download is one still figure in an A-pose. This adds bones and skin weights, drops what is never seen (teeth, gums)
# and thins the head. Run through person.mjs, which also shrinks the textures:
#   node scripts/iron-warrior/person.mjs tony_stark.glb
# Source: "Tony Stark" by Nathang30, CC BY-NC-SA 4.0, sketchfab.com/3d-models/tony-stark-86c267264a2e4903b8c2bcc1b972cb74
import bpy,bmesh,sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
src,out=sys.argv[sys.argv.index('--')+1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
V=Vector
def step(x,a,b):
    t=max(0,min(1,(x-a)/(b-a)));return t*t*(3-2*t)

# --- joints of his left side (+x), measured on the model: z up, facing -y, 2.35 units tall
ARM,ELBOW,WRIST=V((.240,.035,.612)),V((.452,-.005,.385)),V((.668,-.150,.195))
THIGH,KNEE,FOOT,TOE=V((.115,.005,-.01)),V((.168,.02,-.58)),V((.205,.065,-1.10)),V((.235,-.12,-1.2))
HIPS,SPINE,NECK=V((0,.01,-.01)),V((0,.01,.09)),V((0,.045,.755))
# Finger joints as seen from above the back of the hand; the depth is the middle of the finger at that place.
VIEW,AT,PIXEL=V((.8530,-.0246,.5213)).normalized(),V((.75,-.19,.1)),.34/1000
SEEN={'Thumb':[(370,250),(285,305),(228,362),(180,428)],'Index':[(345,445),(250,575),(212,668),(190,735)],
 'Middle':[(465,450),(353,640),(313,730),(285,815)],'Ring':[(565,478),(468,640),(432,745),(410,835)],'Pinky':[(645,500),(580,640),(560,718),(550,775)]}

# --- the parts: weld, split into loose pieces, keep what shows
parts=[]                                   # (kind, object)
def pieces(b):
    seen=set();r=[]
    for v in b.verts:
        if v in seen:continue
        st=[v];seen.add(v);c=[]
        while st:
            u=st.pop();c.append(u)
            for e in u.link_edges:
                w=e.other_vert(u)
                if w not in seen:seen.add(w);st.append(w)
        r.append(c)
    return r
KIND={'24_shirt':'shirt','24_suit':'jacket','24_trouse':'trousers','material_0':'head'}
ROUGH={'shirt':.85,'jacket':.95,'trousers':.95,'head':.74}
SHINE={'shirt':.3,'jacket':.17,'trousers':.17,'head':.2}      # wool and hair do not mirror the sun
hand=None
for o in [o for o in bpy.context.scene.objects if o.type=='MESH']:
    kind=next(k for n,k in KIND.items() if o.data.materials[0].name.startswith(n))
    if len(o.data.vertices)<10:continue
    b=bmesh.new();b.from_mesh(o.data);b.transform(o.matrix_world);bmesh.ops.remove_doubles(b,verts=b.verts,dist=1e-5)
    tag=b.verts.layers.int.new('piece');gone=[]
    for i,c in enumerate(pieces(b)):
        lo=min(v.co.z for v in c);hi=max(v.co.z for v in c);x=sum(v.co.x for v in c)/len(c)
        if kind=='head' and len(c)<5000 and lo<.87:gone+=c;continue
        name=1 if kind=='trousers' and hi<-1 else 2 if kind=='jacket' and abs(x)>.5 and len(c)>500 else 3 if kind=='jacket' and abs(x)>.5 else 0
        for v in c:v[tag]=name
        if name==2 and x>0:
            at={v:k for k,v in enumerate(c)};hand=([v.co.copy() for v in c],[[at[v] for v in f.verts] for f in b.faces if f.verts[0] in at])
    bmesh.ops.delete(b,geom=gone,context='VERTS')
    m=bpy.data.meshes.new(kind);b.to_mesh(m);b.free();m.materials.append(o.data.materials[0])
    n=bpy.data.objects.new(kind,m);bpy.context.scene.collection.objects.link(n);parts.append((kind,n))
    for node in o.data.materials[0].node_tree.nodes:
        if node.type=='BSDF_PRINCIPLED':node.inputs['Roughness'].default_value=ROUGH[kind];node.inputs['Specular IOR Level'].default_value=SHINE[kind]
for o in list(bpy.context.scene.objects):
    if o not in [p[1] for p in parts]:bpy.data.objects.remove(o)
def only(o):
    for x in bpy.context.scene.objects:x.select_set(x is o)
    bpy.context.view_layer.objects.active=o
# --- colours. The low sun turned the dark greys of cloth and hair brown, so what is dark gets deeper and colder; skin and
# linen stay. The back of the head came as one smooth blur, which looks bald: comb strands and locks into it.
def noise(x,y,seed,wrap):                  # smooth value noise that closes around the head
    n=np.random.default_rng(seed).random((64,wrap),dtype=np.float32);i,j=np.floor(x).astype(int),np.floor(y).astype(int)
    u,v=x-i,y-j;u,v=u*u*(3-2*u),v*v*(3-2*v);g=lambda a,b:n[b%64,a%wrap]
    return (g(i,j)*(1-u)+g(i+1,j)*u)*(1-v)+(g(i,j+1)*(1-u)+g(i+1,j+1)*u)*v
def ramp(x,a,b):
    t=np.clip((x-a)/(b-a),0,1);return t*t*(3-2*t)
def comb(p):
    """Strand height 0..1, lock height 0..1 and how much of it is wanted, for points on the head. Hair runs from the crown down."""
    d=p-np.array((0,.025,.945));d=d/np.linalg.norm(d,axis=1,keepdims=True)
    pole=np.array((.12,.42,.9));pole/=np.linalg.norm(pole);right=np.cross(pole,(0,-1,0));right/=np.linalg.norm(right);ahead=np.cross(right,pole)
    down=np.arccos(np.clip(d@pole,-1,1));turn=np.arctan2(d@right,d@ahead)/(2*np.pi)+.5
    turn=turn+.05*down+.035*(noise(turn*12,down*3,1,12)-.5)
    f=lambda n,rows,seed:noise(turn*n,down*rows,seed,n)
    lock=.6*f(26,2.6,2)+.4*f(58,3.5,3);strand=.35*f(58,3.5,3)+.35*f(150,5,4)+.3*f(340,7,5)
    where=np.maximum(ramp(p[:,1],-.03,.02)*ramp(p[:,2],.79,.83),.35*ramp(p[:,2],1.0,1.03))
    return strand,lock,where
def picture(o):
    node=next(n for n in o.data.materials[0].node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color'].links[0].from_node
    while node.type!='TEX_IMAGE':node=node.inputs[0].links[0].from_node
    return node.image
def read(im):
    px=np.empty(im.size[0]*im.size[1]*im.channels,np.float32);im.pixels.foreach_get(px);return px.reshape(im.size[1],im.size[0],-1)
GREY=np.array((.3,.59,.11),np.float32)
for kind,o in parts:
    im=picture(o);wide,high=im.size
    if kind=='head':im.scale(2048,1024)
    else:im.scale(1024*wide//max(wide,high),1024*high//max(wide,high))
    if kind=='shirt':
        for v in o.data.vertices:                          # the shirt collar stays inside the jacket's at the back
            k=.009*step(v.co.z,.60,.70)*step(v.co.y,-.03,.03);v.co.xy-=(v.co.xy-V((0,.03))).normalized()*k
        im.pack();continue
    px=read(im);h,w=px.shape[:2];light=px[...,:3]@GREY
    cold=np.stack([light*.62,light*.78,light*1.2],-1)*(.62 if kind=='head' else .95);k=ramp(light,.10,.34)[...,None]
    old=px[...,:3].copy();px[...,:3]=old*k+cold*(1-k)
    if kind=='head':
        me=o.data;uv=me.uv_layers.active.data;me.calc_loop_triangles()
        where=np.zeros((h,w,3),np.float32);hit=np.zeros((h,w),bool)
        for t in me.loop_triangles:                       # where on the head is each pixel?
            q=np.array([uv[l].uv for l in t.loops])*(w,h)-.5;v=[me.vertices[i].co for i in t.vertices]
            if max(c.z for c in v)<.78:continue
            x0,y0=np.floor(q.min(0)).astype(int)-1;x1,y1=np.ceil(q.max(0)).astype(int)+2;x0,y0=max(x0,0),max(y0,0)
            gx,gy=np.meshgrid(np.arange(x0,min(x1,w)),np.arange(y0,min(y1,h)))
            (ax,ay),(bx,by),(cx,cy)=q;det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
            if abs(det)<1e-9 or not gx.size:continue
            a=((by-cy)*(gx-cx)+(cx-bx)*(gy-cy))/det;b=((cy-ay)*(gx-cx)+(ax-cx)*(gy-cy))/det;c=1-a-b
            e=1.5/max(abs(det)**.5,1);on=(a>-e)&(b>-e)&(c>-e)
            P=a[...,None]*np.array(v[0])+b[...,None]*np.array(v[1])+c[...,None]*np.array(v[2])
            where[gy[on],gx[on]]=P[on];hit[gy[on],gx[on]]=True
        strand,lock,much=comb(where[hit]);dark=1-ramp(light[hit],.16,.30);much=(much*dark)[:,None]
        tone=(.012+.115*np.clip(strand*1.5-.28,0,1)**1.6+.03*lock)[:,None]*np.array((.80,.92,1.15))
        px[hit,:3]=px[hit,:3]*(1-much)+tone*much
        # the same hair as real relief: locks lift the surface, so the outline is not a ball
        at=np.array([v.co for v in me.vertices]);nn=np.array([v.normal for v in me.vertices]);tex=np.zeros((len(at),2))
        for l in me.loops:tex[l.vertex_index]=uv[l.index].uv
        dim=light[np.clip((tex[:,1]*h).astype(int),0,h-1),np.clip((tex[:,0]*w).astype(int),0,w-1)]
        strand,lock,much=comb(at);lift=.013*(lock-.42)*much*(1-ramp(dim,.16,.30))
        for v,d,n in zip(me.vertices,lift,nn):v.co+=V(n*d)
    im.pixels.foreach_set(px.ravel());im.pack()

for kind,o in parts:
    if kind=='head':
        only(o);d=o.modifiers.new('thin','DECIMATE');d.ratio=.6;bpy.ops.object.modifier_apply(modifier='thin')
    only(o)
    if 'custom_normal' in o.data.attributes:o.data.attributes.remove(o.data.attributes['custom_normal'])
    bpy.ops.object.shade_smooth_by_angle(angle=1.2 if kind=='head' else .85)

# --- finger joints: cast through the hand and take the middle
tree=BVHTree.FromPolygons(*hand);q=VIEW.to_track_quat('Z','Y');right,up=q@V((1,0,0)),q@V((0,1,0))
def inside(px,py):
    p=AT+right*((px-500)*PIXEL)+up*((500-py)*PIXEL)
    a,b=tree.ray_cast(p+VIEW,-VIEW)[0],tree.ray_cast(p-VIEW,VIEW)[0]
    if a is None:raise SystemExit('No hand at %s,%s'%(px,py))
    return a,b
FINGERS={}
for name,seen in SEEN.items():
    chain=[]
    for i,s in enumerate(seen):
        a,b=inside(*s);thick=(a-b).length
        chain.append(a-VIEW*min(thick/2,.021 if i or name=='Thumb' else .026))
    FINGERS[name]=chain;print(name,[tuple(round(x,3) for x in p) for p in chain])

# --- the skeleton
rig=bpy.data.objects.new('Rig',bpy.data.armatures.new('Rig'));bpy.context.scene.collection.objects.link(rig);only(rig)
bpy.ops.object.mode_set(mode='EDIT')
def bone(name,head,tail,parent=None):
    e=rig.data.edit_bones.new(name);e.head=head;e.tail=tail if (tail-head).length>.004 else head+V((0,0,.02))
    if parent:e.parent=rig.data.edit_bones[parent]
bone('Hips',HIPS,SPINE);bone('Spine',SPINE,NECK,'Hips');bone('Head',NECK,NECK+V((0,0,.3)),'Spine')
for side,s in (('Left',1),('Right',-1)):
    m=lambda p:V((p.x*s,p.y,p.z))
    for name,a,b,up_ in (('Arm',ARM,ELBOW,'Spine'),('ForeArm',ELBOW,WRIST,side+'Arm'),('Hand',WRIST,FINGERS['Middle'][0],side+'ForeArm'),
      ('UpLeg',THIGH,KNEE,'Hips'),('Leg',KNEE,FOOT,side+'UpLeg'),('Foot',FOOT,TOE,side+'Leg'),('ToeBase',TOE,TOE+V((0,-.08,0)),side+'Foot')):bone(side+name,m(a),m(b),up_)
    for f,c in FINGERS.items():
        last=side+'Hand'
        for i in range(3):bone(side+'Hand'+f+str(i+1),m(c[i]),m(c[i+1]),last);last=side+'Hand'+f+str(i+1)
        bone(side+'Hand'+f+'Nub',m(c[3]),m(c[3])+V((0,0,.015)),last)
bpy.ops.object.mode_set(mode='OBJECT')

# --- weights
def collar(w,p):                            # shirt and jacket collar lean along with the neck, together
    h=.3*step(p.z,.67,.78)*(1-step(abs(p.x),.11,.17));w=dict(w);w['Head']=h*w['Spine'];w['Spine']*=1-h;return w
def torso(z):
    w=step(z,-.05,.25);return {'Spine':w,'Hips':1-w}
def hips(p,wide):
    w=step(-p.z,-.05,.17);l=step(p.x,-wide,wide);return {'Hips':1-w,'LeftUpLeg':w*l,'RightUpLeg':w*(1-l)}
def finger(p,side):
    near=9
    for f,c in FINGERS.items():
        run=0
        for i in range(3):
            a,d=c[i],c[i+1]-c[i];n=d.length;t=max(0 if i else -1.2,min(2 if i==2 else 1,(p-a).dot(d)/(n*n)));off=(p-a-d*t).length
            if off<near:near=off;chain=f;along=run+t*n
            run+=n
    c=FINGERS[chain];soft=.011;hold=step(along,-soft,soft)*(1-step(near,.03,.04));w={}
    left=hold;w['Hand']=1-hold;run=0
    for i in range(3):
        run+=(c[i+1]-c[i]).length;on=left*step(along,run-.008,run+.008) if i<2 else 0
        w['Hand'+chain+str(i+1)]=left-on;left=on
    return {side+k:x for k,x in w.items()}
upper=(ELBOW-ARM).length
def weigh(kind,piece,p):
    side='Left' if p.x>0 else 'Right';a=V((abs(p.x),p.y,p.z))
    if kind=='head':
        w=step(p.z-.35*(p.y-.02),.70,.80);return {'Head':w,'Spine':1-w}
    if kind=='shirt':
        return collar(torso(p.z),p)
    if kind=='trousers':
        if piece==1:return {side+'Foot':1}
        k=step(-p.z,.50,.66)
        if k>0:return {side+'UpLeg':1-k,side+'Leg':k}
        w=hips(p,.035);w['Spine']=0;return w
    if piece==3:return {side+'ForeArm':1}
    if piece==2:
        k=step((a-WRIST).dot((FINGERS['Middle'][0]-WRIST).normalized()),-.045,.012)
        w=finger(a,side);w={n:x*k for n,x in w.items()};w[side+'ForeArm']=1-k;return w
    w=collar(torso(p.z),p)
    if p.z<.06:
        h=hips(p,.09);w={'Hips':h['Hips'],'LeftUpLeg':h['LeftUpLeg']*.9,'RightUpLeg':h['RightUpLeg']*.9};w['Hips']=1-w['LeftUpLeg']-w['RightUpLeg'];w['Spine']=torso(p.z)['Spine']*w['Hips'];w['Hips']-=w['Spine']
    d=(ELBOW-ARM).normalized();t=(a-ARM).dot(d);under=(ARM.z-a.z)*d.x+(ARM.x-a.x)*-d.z
    on=step((a.x-.235)+(a.z-.57)*.13,-.05-.05*step(a.z,.56,.66),.075)*(1-step(under,.10,.135) if a.x<.32 else 1)
    if on>0:
        k=step(t,upper-.06,upper+.06);w={n:x*(1-on) for n,x in w.items()};w[side+'Arm']=on*(1-k);w[side+'ForeArm']=on*k
    return w
total=0
for kind,o in parts:
    me=o.data;tag=me.attributes['piece'].data;W=[weigh(kind,tag[v.index].value,v.co) for v in me.vertices]
    if kind!='head':
        near=[[] for _ in me.vertices]
        for e in me.edges:near[e.vertices[0]].append(e.vertices[1]);near[e.vertices[1]].append(e.vertices[0])
        for _ in range(5 if kind=='jacket' else 2):
            new=[]
            for i,w in enumerate(W):
                m={k:x*.5 for k,x in w.items()}
                if not near[i]:new.append(w);continue
                for j in near[i]:
                    for k,x in W[j].items():m[k]=m.get(k,0)+.5*x/len(near[i])
                new.append(m)
            W=new
    groups={}
    for i,w in enumerate(W):
        top=sorted(w.items(),key=lambda e:-e[1])[:4];s=sum(x for _,x in top)
        for k,x in top:
            if x/s>.004:
                if k not in groups:groups[k]=o.vertex_groups.new(name=k)
                groups[k].add([i],x/s,'REPLACE')
    me.attributes.remove(me.attributes['piece'])
    o.parent=rig;o.modifiers.new('Rig','ARMATURE').object=rig;t=sum(len(p.vertices)-2 for p in me.polygons);total+=t;print(kind,t,'triangles')
print('total',total)
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_animations=False,export_skins=True,export_yup=True,export_tangents=False,export_image_format='AUTO')
