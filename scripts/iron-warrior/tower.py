# Turns the supplied tower model into the game's tower: hidden faces removed, a window grid fitted to every wall panel,
# materials assigned, the street lobby added. Writes vendor/iron-warrior/aegis/models/tower.bin (read by src/tower36.js).
#   blender -b --factory-startup -P scripts/iron-warrior/tower.py -- avengers_tower_001.glb out.bin
# Source: "Avengers Tower 001" by Leo.Leung, CC BY 4.0, sketchfab.com/3d-models/avengers-tower-001-7b0df24b9fb84637b5e090883720c3bc
import bpy,bmesh,sys,math,json,struct,random
from collections import defaultdict
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon
src,out=sys.argv[sys.argv.index('--')+1:][:2]
S=1.18                      # metres in the game per metre of the model
CX,CZ=.4*S,0.               # the pad's centre line becomes x=0
random.seed(7)
def game(p):return Vector((-p.y*S+CX,p.z*S,-p.x*S+CZ))      # model +x (the pad) points to -z, over the river
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)

GLASS={'Shape174','Rectangle023','Rectangle021','Shape189','Shape184'}
ROOM={'Mesh001','Shape200','Shape165'}
SOLAR={'Shape160'}
OFFICE,PENTHOUSE,LOBBY,PANEL=0,1,2,3
SKIP={'Plane001'}
STEEL,PALE,DARK,GRAPHITE,PADS=(0xaab2b8,.34),(0xc9ced1,.30),(0x3c4248,.42),(0x23272b,.5),[(0x4a5056,.46),(0x5c636a,.42),(0x363b40,.5),(0x7c848a,.38),(0x474c50,.55)]
TONE={'Shape183':(0x7f888f,.36),'Shape186':PALE,'Shape198':PALE,'Shape195':PALE,'Shape219':STEEL,'Shape221':(0x99a2a9,.38),'Shape155':DARK,
 'Shape178':DARK,'Shape179':DARK,'Shape180':PALE,'Shape010':STEEL,'Shape011':STEEL,'Shape012':(0x14181c,.35),'Shape164':(0x14181c,.35),'Shape149':DARK,'Rectangle020':DARK,'Mesh006':DARK,
 'Shape167':(0x3a3f44,.5),'Shape190':(0x5a6167,.45),'Shape163':STEEL,'Shape021':(0x2c3034,.5),'Shape065':STEEL,'Shape245':DARK,'Shape114':DARK,'Shape110':(0x8d959b,.36)}
LIGHT={'Shape010':(0x6fbcff,.30),'Shape011':(0xe4f4ff,.85)}   # the emblem: its street side is lit, its edges are steel

items=[]
for o in bpy.context.scene.objects:
    if o.type!='MESH':continue
    name=o.name.split('_')[0]
    if name in SKIP:continue
    b=bmesh.new();b.from_mesh(o.data);b.transform(o.matrix_world)
    for v in b.verts:v.co=game(v.co/1000)
    bmesh.ops.remove_doubles(b,verts=b.verts,dist=.005)
    ext=[max(v.co[i] for v in b.verts)-min(v.co[i] for v in b.verts) for i in range(3)]
    if max(ext)<.55:b.free();continue
    if o.matrix_world.determinant()<0:bmesh.ops.reverse_faces(b,faces=b.faces)
    items.append((name,b,max(ext)))

# --- which faces can be seen from outside
V,F=[],[]
for name,b,_ in items:
    b.normal_update();bmesh.ops.dissolve_limit(b,angle_limit=.012,verts=b.verts,edges=b.edges);b.normal_update()
    k=len(V);b.verts.index_update();b.faces.index_update();V+= [v.co.copy() for v in b.verts];F+=[[k+v.index for v in f.verts] for f in b.faces]
tree=BVHTree.FromPolygons(V,F)
N=36;fib=[]
for i in range(N):
    z=(i+.5)/N;a=i*2.399963;r=math.sqrt(1-z*z);fib.append((r*math.cos(a),r*math.sin(a),z))
def openness(faces,side=1):
    faces=sorted(faces,key=lambda f:-f.calc_area());n=len(faces);pick=[faces[0],faces[n//3],faces[2*n//3]] if n>2 else faces
    hit=free=0
    for f in pick:
        nn=f.normal*side;t=nn.orthogonal().normalized();bi=nn.cross(t)
        # a corner-biased point as well as the middle: a long wall may only show one end
        vs=[v.co for v in f.verts];c=f.calc_center_median()
        for p in (c,c.lerp(vs[0],.8),c.lerp(vs[len(vs)//2],.8)):
            p=p+nn*.015
            for x,y,z in fib:
                hit+=1
                if tree.ray_cast(p,t*x+bi*y+nn*z,170)[0] is None:free+=1
    return free/hit
# The model lays many plates exactly on top of each other. Where two of them share a plane, only one may stay there.
AREA=[f.calc_area() for _,b,_ in items for f in b.faces]
def twin(g,first):
    """True when the same plate already exists in an earlier part."""
    own={first+f.index for f in g};f=max(g,key=lambda f:f.calc_area());a=f.calc_area()
    return any(i not in own and i<first+f.index and n.dot(f.normal)>.97 and abs(AREA[i]-a)<.002*a for _,n,i,_ in tree.find_nearest_range(f.calc_center_median(),.012))
def backed(g,first):
    """True when a face just behind this one already looks the other way."""
    f=max(g,key=lambda f:f.calc_area());p=f.calc_center_median()
    return any(n.dot(f.normal)<-.9 for _,n,_,_ in tree.find_nearest_range(p,.04))
def islands(b,limit=.35):
    seen=set();res=[]
    for f in b.faces:
        if f in seen or f.calc_area()<1e-6:continue
        st=[f];seen.add(f);g=[]
        while st:
            q=st.pop();g.append(q)
            for e in q.edges:
                for r in e.link_faces:
                    if r not in seen and r.calc_area()>=1e-6 and r.normal.angle(q.normal,0)<limit:seen.add(r);st.append(r)
        res.append(g)
    return res

UP=Vector((0,1,0))
def cut(f):
    """The face as triangles, wound like the face. Many plates are concave, so a simple fan would leave slits."""
    vs=[v.co for v in f.verts]
    if len(vs)==3:return [(0,1,2)]
    res=[]
    for a,b,c in tessellate_polygon([vs]):
        n=(vs[b]-vs[a]).cross(vs[c]-vs[a])
        if n.length>1e-7:res.append((a,b,c) if n.dot(f.normal)>0 else (a,c,b))
    return res
def frame(n):
    t=UP.cross(n)
    if t.length<.12:t=Vector((1,0,0))
    t=(t-n*t.dot(n)).normalized();return t,n.cross(t)
glass=dict(pos=[],nor=[],pane=[],idx=[]);metal=[];light=dict(pos=[],nor=[],col=[],idx=[])
def unroll(g):
    """Flattens a panel, bent or not, and returns metres along and up it for every vertex."""
    uv={};done={g[0]};st=[g[0]];inside=set(g)
    t,bi=frame(g[0].normal)
    for v in g[0].verts:uv[v]=(v.co.dot(t),v.co.dot(bi))
    while st:
        f=st.pop()
        for e in f.edges:
            for r in e.link_faces:
                if r in inside and r not in done:
                    done.add(r);st.append(r);t,bi=frame(r.normal);p=e.verts[0]
                    du,dv=uv[p][0]-p.co.dot(t),uv[p][1]-p.co.dot(bi)
                    for v in r.verts:
                        if v not in uv:uv[v]=(v.co.dot(t)+du,v.co.dot(bi)+dv)
    return uv
def smooth(g):
    n=defaultdict(Vector)
    for f in g:
        for v in f.verts:n[v]+=f.normal*f.calc_area()
    return {v:q.normalized() for v,q in n.items()}
def add_glass(g,kind,grow=(.10,.05),pane=1.5,floor=4.9):
    uv=unroll(g);nn=smooth(g);us=[q[0] for q in uv.values()];vs=[q[1] for q in uv.values()]
    u0,v0,W,H=min(us),min(vs),max(us)-min(us),max(vs)-min(vs)
    if W<.25 or H<.25:return
    nu,nv=max(1,min(120,round(W/pane))),max(1,min(120,round(H/floor)));seed=random.randrange(1,250);k=len(glass['pos']);ids={}
    for f in g:
        t,bi=frame(f.normal)
        for v in f.verts:
            if v in ids:continue
            u,w=(uv[v][0]-u0)/W,(uv[v][1]-v0)/H
            ids[v]=k+len(ids);glass['pos'].append(v.co+t*((u*2-1)*grow[0])+bi*((w*2-1)*grow[1]));glass['nor'].append(nn[v])
            glass['pane'].append((u*nu,w*nv,nu+256*kind,nv+256*seed))
        c=[ids[v] for v in f.verts]
        for t in cut(f):glass['idx']+=[c[i] for i in t]
def add_metal(g,tone,big,store=None,lift=0.,flip=False):
    nn=smooth(g);ids={};pos,nor,idx=[],[],[]
    for f in g:
        for v in f.verts:
            if v not in ids:ids[v]=len(pos);pos.append(v.co+nn[v]*lift);nor.append(-nn[v] if flip else nn[v])
        c=[ids[v] for v in f.verts]
        for t in cut(f):idx+=[c[i] for i in (reversed(t) if flip else t)]
    if store is None:metal.append((big,tone,pos,nor,idx))
    else:
        k=len(light['pos']);light['pos']+=pos;light['nor']+=nor;light['col']+=[store]*len(pos);light['idx']+=[k+i for i in idx]

# Plates that share a plane and overlap are stacked, the smaller on the larger, 12 mm apart.
stack=defaultdict(list);LIFT={}
first=0;PARTS=[]
for name,b,size in items:
    PARTS.append(islands(b))
    for g in PARTS[-1]:
        n=g[0].normal;c=g[0].verts[0].co;a=sum(f.calc_area() for f in g)
        if a<.05 or any(f.normal.dot(n)<.9995 for f in g):continue
        vs=[v.co for f in g for v in f.verts]
        stack[tuple(round(x*20) for x in n)+(round(n.dot(c)*60),)].append((a,[min(v[i] for v in vs) for i in range(3)],[max(v[i] for v in vs) for i in range(3)],id(g)))
for plates in stack.values():
    plates.sort(key=lambda q:-q[0]);done=[]
    for a,l,h,key in plates:
        level=min(7,max((1+k for k,l2,h2 in done if all(l[i]<h2[i]-.03 and h[i]>l2[i]+.03 or h[i]-l[i]<.03 for i in range(3))),default=0))
        done.append((level,l,h));LIFT[key]=level*.012
kept=dropped=lifted=doubled=0
first=0
for (name,b,size),groups in zip(items,PARTS):
    base=first;first+=len(b.faces)
    h=sum(ord(c)*(i+3) for i,c in enumerate(name))
    for g in groups:
        area=sum(f.calc_area() for f in g)
        if area<.012:continue
        n=sum((f.normal*f.calc_area() for f in g),Vector()).normalized();c=sum((f.calc_center_median() for f in g),Vector())/len(g)
        pane=name in GLASS or name in ROOM or name in SOLAR or (name=='Shape195' and area>9 and c.y<139 and n.z<-.2)
        if name in GLASS and area<1.6:dropped+=len(g);continue      # panel edges, closed off by the wider panes
        if openness(g)<(.045 if pane else .02):dropped+=len(g);continue
        if twin(g,base):dropped+=len(g);continue
        kept+=len(g);lift=LIFT.get(id(g),0.);lifted+=lift>0
        if name in LIGHT and n.x>.9:add_metal(g,None,0,LIGHT[name],lift);continue
        if pane:
            if name in ROOM:add_glass(g,PENTHOUSE,(.0,.0),2.6,9.)
            elif name in SOLAR:add_glass(g,PANEL,(.01,.01),1.1,1.1)
            else:add_glass(g,OFFICE)
            continue
        tone=TONE.get(name) or (PADS[h%5] if size>1.4 else (DARK if h%3 else STEEL))
        big=area if size>5 else area*.1
        # Light blocks and clamps on the pad would only trip the pilot: small parts above the deck stay out of the collision mesh.
        if size<2.6 and 155.99<max(v.co.y for f in g for v in f.verts)<157.6 and abs(c.x)<17 and c.z<14:big=0
        add_metal(g,tone,big,None,lift)
        # A sheet that is also seen from behind gets a second skin, so the game can draw front faces only.
        if area>.2 and openness(g,-1)>.12 and not backed(g,base):add_metal(g,tone,big,None,-.02,True);doubled+=1

# --- the street entrance, in game metres around the tower's origin. The recessed east wall runs from z=9 to z=43 at x=17.5.
def box(x0,y0,z0,x1,y1,z1,tone=None,glow=None,kind=None,pane=1.6,floor=4.6,skip=()):
    b=bmesh.new();bmesh.ops.create_cube(b,size=1)
    for v in b.verts:v.co=Vector((x0+(v.co.x+.5)*(x1-x0),y0+(v.co.y+.5)*(y1-y0),z0+(v.co.z+.5)*(z1-z0)))
    b.normal_update()
    for f in list(b.faces):
        key=('xyz'[max(range(3),key=lambda i:abs(f.normal[i]))])+('+' if sum(f.normal)>0 else '-')
        if key in skip:continue
        if kind is not None and key[0]!='y':add_glass([f],kind,(0,0),pane,floor)
        elif glow:add_metal([f],None,0,glow)
        else:add_metal([f],tone or DARK,f.calc_area())
    b.free()
STONE,STONE2,BRONZE,LEAF=(0xa9a59c,.82),(0x8b877f,.8),(0x6e5a41,.34),(0x3f5a34,.95)
WARM,COOL=(0xffd9a0,.8),(0xbfe4ff,.8)
for i in range(3):box(17,0,6.6+i*.45,34.2-i*.45,.16*(i+1),45.4-i*.45,(STONE,STONE2)[i%2],skip=('y-','x-'))
Y=.48
box(17.2,Y,13.2,25,Y+9.6,38.8,kind=LOBBY,pane=1.6,floor=9.6,skip=('x-','y-','y+'))
box(16.8,Y+9.6,12.4,25.9,Y+10.5,39.6,PALE);box(17,Y+9.25,12.9,25.3,Y+9.6,39.1,GRAPHITE)
for z in (13.2,18.32,33.68,38.8):box(24.85,Y,z-.2,25.35,Y+9.6,z+.2,STEEL)
# canopy: a thin steel blade with a lit underside, carried by two raking columns
box(25,Y+5.5,16.6,32.6,Y+5.95,35.4,PALE);box(25.2,Y+5.42,17,32.2,Y+5.5,35,GRAPHITE)
for k in range(5):box(25.8+k*1.35,Y+5.38,17.5,25.98+k*1.35,Y+5.43,34.5,glow=WARM)
box(32.55,Y+5.62,16.7,32.64,Y+5.72,35.3,glow=COOL)
for z in (18.3,33.7):
    box(31.2,Y,z-.17,31.55,Y+5.5,z+.17,STEEL);box(30.95,Y,z-.42,31.8,Y+.35,z+.42,GRAPHITE)
# doors
for z in (22.6,26,29.4):
    box(25,Y,z-1.55,25.5,Y+3.5,z-1.4,BRONZE);box(25,Y,z+1.4,25.5,Y+3.5,z+1.55,BRONZE);box(25,Y+3.4,z-1.55,25.55,Y+3.62,z+1.55,BRONZE);box(25,Y,z-.04,25.25,Y+3.4,z+.04,BRONZE)
    for q in (-.3,.3):box(25.25,Y+.9,z+q-.03,25.36,Y+2.1,z+q+.03,STEEL)
box(24.9,Y+3.62,20.6,25.45,Y+3.8,31.4,STEEL)
# reactor emblem over the doors
def ring(x,y,z,r0,r1,d,n,a0,a1,tone=None,glow=None):
    b=bmesh.new();P=[]
    for i in range(n+1):
        a=a0+(a1-a0)*i/n;P.append([b.verts.new((x+dx,y+r*math.sin(a),z+r*math.cos(a))) for dx,r in ((0,r0),(d,r0),(d,r1),(0,r1))])
    for i in range(n):
        for j in range(1,4) if a1-a0>6 else range(4):
            q=(P[i][j-1],P[i][j],P[i+1][j],P[i+1][j-1]);f=b.faces.new(q)
    if a1-a0<6:b.faces.new(P[0]);b.faces.new(list(reversed(P[-1])))
    bmesh.ops.recalc_face_normals(b,faces=b.faces);b.normal_update()
    for g in islands(b):add_metal(g,tone,0 if glow else 1,glow)
    b.free()
ring(25.1,Y+7.75,26,1.2,1.42,.22,48,0,2*math.pi,STEEL);ring(25.1,Y+7.75,26,.36,.5,.2,32,0,2*math.pi,STEEL)
for k in range(8):ring(25.12,Y+7.75,26,.62,1.1,.14,6,k*math.pi/4+.09,(k+1)*math.pi/4-.09,glow=COOL)
# planters, hedges and low lights along the plaza
for z0,z1 in ((8.6,12),(40,43.4)):
    box(26.4,Y,z0,32.4,Y+.62,z1,STONE2);box(26.6,Y+.62,z0+.2,32.2,Y+1.15,z1-.2,LEAF);box(26.42,Y+.1,z0-.02,32.38,Y+.14,z1+.02,glow=WARM)
for z in (14,17,20,32,35,38):
    box(32.9,Y,z-.09,33.08,Y+.85,z+.09,GRAPHITE);box(32.88,Y+.68,z-.1,33.1,Y+.76,z+.1,glow=WARM)

# --- the way in from the pad: a closed floor under the plates and a lit vestibule at the end of the walkway
print('CEILING',[(z,[round(tree.ray_cast(Vector((x,157,z)),UP,40)[0].y,2) if tree.ray_cast(Vector((x,157,z)),UP,40)[0] else None for x in (-6,-3,0,3,6)]) for z in (8,10,12,13,14,15,16,17,18,19)])
box(-8.6,155.1,-6.6,8.6,155.6,18.4,GRAPHITE);box(-9.4,155.05,-24.4,9.4,155.45,-6.6,GRAPHITE)
F0,F1,TOP=13.2,17.9,159.75
box(-7,155.7,F0-.5,7,155.97,F1+.2,(0x4b4f52,.5),skip=('y-',))
for s in (-1,1):
    lo_,hi_=sorted((s*1.35,s*6.9))
    box(lo_,155.97,F0,hi_,TOP-.35,F0+.12,kind=PENTHOUSE,pane=1.39,floor=3.4,skip=('x-','x+','y-','y+','z+'))
    x=s*1.35;box(min(x,x-s*.14),155.97,F0-.06,max(x,x-s*.14),TOP-.35,F0+.3,STEEL)
    x=s*6.9;box(min(x,x+s*.25),155.97,F0-.1,max(x,x+s*.25),TOP,F1,STEEL)
    # side walls of the passage, bronze with a light line
    x=s*1.35;box(min(x,x+s*.1),155.97,F0+.3,max(x,x+s*.1),TOP-.35,F1,BRONZE)
    x=s*1.33;box(min(x,x+s*.03),157.1,F0+.3,max(x,x+s*.03),157.16,F1-.05,glow=WARM);box(min(x,x+s*.03),156.03,F0+.3,max(x,x+s*.03),156.07,F1-.05,glow=COOL)
box(-7.15,TOP-.35,F0-.7,7.15,TOP,F1+.2,STEEL);box(-6.9,TOP-.42,F0-.62,6.9,TOP-.35,F0-.5,glow=WARM)
box(-1.35,155.97,F1-.05,1.35,TOP-.35,F1+.1,(0x2a2f33,.45));box(-.9,156.1,F1-.09,-.05,158.6,F1-.04,STEEL);box(.05,156.1,F1-.09,.9,158.6,F1-.04,STEEL)
box(-1.2,TOP-.40,F0+.6,1.2,TOP-.36,F0+.75,glow=WARM);box(-1.2,TOP-.40,F0+2.2,1.2,TOP-.36,F0+2.35,glow=WARM);box(-.95,158.7,F1-.09,.95,158.76,F1-.04,glow=COOL)

# --- landing pad lights: a ring around the disc, a centre line towards the edge and markers on the rim (model metres)
Z=132.16*S+.11;cz=-12.7*S
for r,w,c in ((7.35,.10,COOL),(11.6,.07,(0x9fd2ff,.5))):
    n=24
    for i in range(n):
        a0,a1=2*math.pi*i/n+.03,2*math.pi*(i+1)/n-.03;b=bmesh.new();q=[]
        for k in range(4):
            a=a0+(a1-a0)*k/3;q.append((b.verts.new((r*math.sin(a),Z,cz+r*math.cos(a))),b.verts.new(((r+w)*math.sin(a),Z,cz+(r+w)*math.cos(a)))))
        for k in range(3):b.faces.new((q[k][0],q[k][1],q[k+1][1],q[k+1][0]))
        b.normal_update()
        for f in b.faces:
            if f.normal.y<0:f.normal_flip()
        add_metal(list(b.faces),None,0,c);b.free()
for i in range(6):
    z=cz-7.9-i*1.05
    for s in (-1,1):box(s*1.6-.06,Z-.01,z-.32,s*1.6+.06,Z+.012,z+.32,glow=COOL,skip=('y-',))

# --- write
metal.sort(key=lambda m:-m[0])
M=dict(pos=[],nor=[],col=[],idx=[]);far=0
for big,tone,pos,nor,idx in metal:
    k=len(M['pos']);M['pos']+=pos;M['nor']+=nor;M['col']+=[tone]*len(pos);M['idx']+=[k+i for i in idx]
    if big>2.2:far=len(M['idx'])
allp=glass['pos']+M['pos']+light['pos'];lo=[min(p[i] for p in allp) for i in range(3)];hi=[max(p[i] for p in allp) for i in range(3)]
blob=bytearray();head=dict(lo=lo,hi=hi,parts={},far=far)
def put(fmt,vals):
    while len(blob)%4:blob.append(0)
    at=len(blob);blob.extend(struct.pack('<%d%s'%(len(vals),fmt),*vals));return at
def common(m):
    p=[min(65535,max(0,round((q[i]-lo[i])/(hi[i]-lo[i])*65535))) if i<3 else 0 for q in m['pos'] for i in range(4)]
    n=[round(max(-1,min(1,q[i]))*127) if i<3 else 0 for q in m['nor'] for i in range(4)]
    return dict(count=len(m['pos']),tris=len(m['idx'])//3,pos=put('H',p),nor=put('b',n),idx=put('I' if len(m['pos'])>65535 else 'H',m['idx']),wide=len(m['pos'])>65535)
g=common(glass);g['pane']=put('H',[min(65535,round(q*400)) if i<2 else q for p in glass['pane'] for i,q in enumerate(p)]);head['parts']['glass']=g
def rgba(c):return [c[0]>>16&255,c[0]>>8&255,c[0]&255,round(c[1]*255)]
for key,m in (('metal',M),('light',light)):
    q=common(m);q['col']=put('B',[x for c in m['col'] for x in rgba(c)]);head['parts'][key]=q
j=json.dumps(head,separators=(',',':')).encode();j+=b' '*((-len(j)-8)%4)
open(out,'wb').write(struct.pack('<4sI',b'TWR1',len(j))+j+blob)
print('TOWER',{k:(v['count'],v['tris']) for k,v in head['parts'].items()},'far tris',far//3,'kept',kept,'dropped',dropped,'lifted',lifted,'doubled',doubled,'bytes',len(blob),'bounds',[round(x,1) for x in lo+hi])
