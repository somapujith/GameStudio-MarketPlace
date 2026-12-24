import * as T from 'three';
import {breathe} from './upload.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Fits a supplied armor to the pilot's animation without borrowing the pilot's
// proportions. Every suit gets the same small skeleton, placed on the suit's own
// joints and weighted from its own skin (or from its part hierarchy, or from
// measured joints for the three exports that have neither). The pilot supplies
// rotations only, so plates keep their length and never stretch between limbs.
const V=T.Vector3,Q=T.Quaternion;
const PELVIS=0,SPINE=1,HEAD=2,ARM=3,ELBOW=4,WRIST=5,THIGH=6,KNEE=7,BOOT=8,SIDE=6,CORE=15;
const PARENT=[-1,PELVIS,SPINE];
for(let s=0;s<2;s++)PARENT.push(SPINE,ARM+s*SIDE,ELBOW+s*SIDE,PELVIS,THIGH+s*SIDE,KNEE+s*SIDE);
const DOWN=new V(0,-1,0),UP=new V(0,1,0);

// Joints of the exports without any bones, measured on the model standing 1.94
// tall and facing -Z. The left side is mirrored.
const MEASURED={
  'mark-7':{neck:[0,1.7,0],pelvis:[0,1,-.02],arm:[.245,1.58,0],elbow:[.33,1.29,.03],wrist:[.39,1.085,-.03],tip:[.42,.88,-.05],thigh:[.1,1,-.02],knee:[.145,.515,-.01],boot:[.17,.14,.05],toe:[.18,.03,-.15]},
  'bleeding-edge':{facing:Math.PI/2,neck:[0,1.68,-.16],pelvis:[0,1,-.19],arm:[.3,1.545,-.14],elbow:[.515,1.345,-.11],wrist:[.72,1.13,-.2],tip:[.87,.95,-.25],thigh:[.11,1,-.19],knee:[.145,.55,-.19],boot:[.175,.16,-.115],toe:[.2,.03,-.36]},
  'mark-7-light':{neck:[0,1.69,0],pelvis:[0,1,-.03],arm:[.28,1.56,0],elbow:[.5,1.345,.05],wrist:[.68,1.15,-.06],tip:[.85,.96,-.09],thigh:[.11,1,-.03],knee:[.165,.5,-.04],boot:[.2,.13,.07],toe:[.21,.03,-.2]},
};
// The flying-pose export names its bones only by order.
const FLIGHT_TEST=[[/^Bone_/,PELVIS],[/^Bone\.?001_/,SPINE],[/^Bone\.?002_/,SPINE],[/^Bone\.?003_/,HEAD],
  [/^arm\.?[rl]_/,ARM],[/^arm\.?[rl]\.?001_/,ELBOW],[/^arm\.?[rl]\.?002_/,WRIST],
  [/^leg\.?[rl]_/,THIGH],[/^leg\.?[rl]\.?001_/,KNEE],[/^leg\.?[rl]\.?00[23]_/,BOOT]];

function sideOf(name){
  if(/(_L_|_L\d|_L$|Left| L |HumanL|\.l[_.]|(arm|leg|finger|panel)l[_.\d])/.test(name))return 0;
  if(/(_R_|_R\d|_R$|Right| R |HumanR|\.r[_.]|(arm|leg|finger|panel)r[_.\d])/.test(name))return 1;
  return -1;
}
// Returns the skeleton slot a source node stands for, or -1 to inherit.
function slotOf(name,suit){
  const side=sideOf(name),at=k=>side<0?-1:k+side*SIDE;
  if(suit==='flight-test'){
    const hit=FLIGHT_TEST.find(([re])=>re.test(name));
    return hit?hit[1]>=ARM?at(hit[1]):hit[1]:-1;
  }
  if(/nub/i.test(name))return -1;
  if(/upper_?arm|(Left|Right)Arm/i.test(name))return at(ARM);
  if(/fore_?arm|lower_?arm/i.test(name))return at(ELBOW);
  if(/(_|\b|Left|Right|Human[LR])(hand|palm)(_|\b)/i.test(name))return at(WRIST);
  if(/thigh|upleg|bip_hip/i.test(name))return at(THIGH);
  if(/calf|(Left|Right)Leg|bip_knee/i.test(name))return at(KNEE);
  if(/foot/i.test(name))return at(BOOT);
  if(/head/i.test(name))return HEAD;
  if(/pelvis|hips/i.test(name))return PELVIS;
  if(/spine|ribcage/i.test(name))return SPINE;
  return -1;
}
const isFinger=name=>/finger|digit|thumb|index|middle|ring|pinky/i.test(name)&&!/nub/i.test(name);

// Walks a source hierarchy once and labels each node with its slot.
function readHierarchy(scene,suit){
  const slot=new Map(),joints=[],toes=[],hands=[[],[]];
  (function walk(node,inherited,finger){
    let own=slotOf(node.name,suit),here=inherited,chain=null;
    if(own>=0){
      here=own;
      if(!joints[own])joints[own]=node.getWorldPosition(new V());
    }else if(inherited===BOOT||inherited===BOOT+SIDE){
      if(node.isBone||/toe|digit|leg/i.test(node.name))toes[inherited>BOOT?1:0]??=node.getWorldPosition(new V());
    }else if((inherited===WRIST||inherited===WRIST+SIDE)&&isFinger(node.name)){
      const hand=hands[inherited>WRIST?1:0];
      chain=finger;
      if(!chain){chain={joints:[],nodes:[]};hand.push(chain);}
      chain.joints.push(node.getWorldPosition(new V()));chain.nodes.push(node);
    }
    slot.set(node,here<0?PELVIS:here);
    for(const child of node.children)walk(child,here,chain||finger);
  })(scene,-1,null);
  return {slot,joints,toes,hands};
}

function segmentDistance(p,a,b){
  const x=b.x-a.x,y=b.y-a.y,z=b.z-a.z,px=p.x-a.x,py=p.y-a.y,pz=p.z-a.z;
  const t=Math.max(0,Math.min(1,(px*x+py*y+pz*z)/(x*x+y*y+z*z||1)));
  return Math.hypot(px-x*t,py-y*t,pz-z*t);
}
// Capsule weights: the nearest limb owns a vertex and shares it only with its
// direct neighbours, so a hand resting beside a thigh can never join it.
function measuredWeights(m){
  const side=(p,s)=>new V(s*p[0],p[1],p[2]),segments=[];
  const add=(slot,a,b,r)=>segments.push({slot,a,b,r});
  const c=new V(...m.neck),p=new V(...m.pelvis);
  add(PELVIS,new V(-.09,p.y,p.z),new V(.09,p.y,p.z),.135);
  add(SPINE,new V(0,p.y+.2,p.z),new V(0,c.y-.14,c.z),.2);
  add(HEAD,new V(0,c.y+.06,c.z),new V(0,c.y+.18,c.z-.04),.115);
  for(let i=0;i<2;i++){
    const s=i?1:-1,k=i*SIDE;
    add(ARM+k,side(m.arm,s),side(m.elbow,s),.088);add(ELBOW+k,side(m.elbow,s),side(m.wrist,s),.075);
    add(WRIST+k,side(m.wrist,s),side(m.tip,s),.065);
    add(THIGH+k,side([m.thigh[0]+.02,m.thigh[1]-.09,m.thigh[2]],s),side(m.knee,s),.1);
    add(KNEE+k,side(m.knee,s),side(m.boot,s),.085);add(BOOT+k,side(m.boot,s),side(m.toe,s),.085);
  }
  const score=new Float32Array(segments.length);
  return v=>{
    let best=0;
    for(let i=0;i<segments.length;i++){
      const g=segments[i];score[i]=segmentDistance(v,g.a,g.b)/g.r;
      if(score[i]<score[best])best=i;
    }
    const slot=segments[best].slot,out=[[slot,1]],q=Math.max(.05,score[best]);
    for(let i=0;i<segments.length;i++){
      const other=segments[i].slot;
      if(other!==slot&&(PARENT[other]===slot||PARENT[slot]===other)){
        const w=(q/Math.max(.05,score[i]))**7;
        if(w>.03)out.push([other,w]);
      }
    }
    return out;
  };
}

const quatBetween=(a,b)=>new Q().setFromUnitVectors(a,b);
const dirOf=(a,b)=>b.clone().sub(a).normalize();

// Reads the pilot's rotations and joint positions in root space.
export function pilotFrame(pilot){
  const side=s=>pilot.limbs.find(l=>l.s===s);
  const nodes=[pilot.hip,pilot.spine,pilot.head],limbs=[side(-1),side(1)];
  for(const l of limbs)nodes.push(l.arm,l.elbow,l.wrist,l.thigh,l.knee,l.boot);
  const inverse=new T.Matrix4(),m=new T.Matrix4(),scale=new V();
  const rotation=nodes.map(()=>new Q()),position=nodes.map(()=>new V());
  return {limbs,rotation,position,read(){
    inverse.copy(pilot.root.matrixWorld).invert();
    for(let i=0;i<nodes.length;i++)m.multiplyMatrices(inverse,nodes[i].matrixWorld).decompose(position[i],rotation[i],scale);
  }};
}

// Bakes one loaded GLB into the pilot's neutral stance.
export async function fitArmor(gltf,suit,neutral){
  const scene=gltf.scene;scene.updateMatrixWorld(true);
  const meshes=[];
  // The downloaded Hulkbuster includes a diorama slab.
  scene.traverse(o=>{if(o.isMesh&&!(suit.id==='hulkbuster'&&/Material_35/.test(o.material?.name)))meshes.push(o);});
  const measured=MEASURED[suit.id],source=measured?null:readHierarchy(scene,suit.id);
  const J=[],toe=[],hands=[[],[]];
  const basis=new T.Matrix4();
  if(measured){
    // These exports stand upright, facing +Z unless noted. Normalize, then use the table.
    const box=new T.Box3();for(const m of meshes)box.union(new T.Box3().setFromObject(m,true));
    const c=box.getCenter(new V()),k=1.94/(box.max.y-box.min.y);
    basis.makeRotationY(measured.facing??Math.PI).multiply(new T.Matrix4().makeScale(k,k,k)).multiply(new T.Matrix4().makeTranslation(-c.x,-box.min.y,-c.z));
    J[PELVIS]=new V(...measured.pelvis);J[HEAD]=new V(...measured.neck);J[SPINE]=J[PELVIS].clone().add(new V(0,.1,0));
    for(let i=0;i<2;i++){
      const s=i?1:-1,at=key=>new V(s*measured[key][0],measured[key][1],measured[key][2]);
      ['arm','elbow','wrist','thigh','knee','boot'].forEach((key,n)=>{J[ARM+i*SIDE+n]=at(key);});
      toe[i]=at('toe');
    }
  }else{
    const j=source.joints;
    for(let i=0;i<CORE;i++)if(!j[i]&&i!==SPINE)throw Error(suit.id+' is missing joint '+i);
    // The torso itself defines right, up and back, whatever the export axes.
    const hips=j[THIGH].clone().add(j[THIGH+SIDE]).multiplyScalar(.5);
    const chest=j[ARM].clone().add(j[ARM+SIDE]).multiplyScalar(.5);
    const up=dirOf(hips,chest);
    if(up.y>.8)up.copy(UP);
    const right=dirOf(j[ARM],j[ARM+SIDE]);right.addScaledVector(up,-right.dot(up)).normalize();
    const back=new V().crossVectors(right,up).normalize();
    const turn=new T.Matrix4().makeBasis(right,up,back).transpose();
    const span=chest.distanceTo(hips)+j[THIGH].distanceTo(j[KNEE])+j[KNEE].distanceTo(j[BOOT]);
    const k=1.45/span;
    basis.makeScale(k,k,k).multiply(turn).multiply(new T.Matrix4().makeTranslation(-hips.x,-hips.y,-hips.z));
    for(let i=0;i<CORE;i++)if(j[i])J[i]=j[i].clone().applyMatrix4(basis);
    J[PELVIS].set(0,(J[THIGH].y+J[THIGH+SIDE].y)/2,(J[THIGH].z+J[THIGH+SIDE].z)/2);
    J[SPINE]=J[PELVIS].clone().lerp(new V(0,J[ARM].y,J[ARM].z),.16);
    for(let i=0;i<2;i++){
      toe[i]=source.toes[i]?.clone().applyMatrix4(basis);
      hands[i]=source.hands[i].map(f=>({nodes:f.nodes,joints:f.joints.map(p=>p.clone().applyMatrix4(basis))}));
    }
  }
  // Straighten each limb onto the pilot's neutral limb with the least twist.
  const S=Array.from({length:CORE},()=>new Q());
  const P=J.map(()=>new V());
  P[PELVIS].copy(J[PELVIS]);
  const place=i=>P[i].copy(J[i]).sub(J[PARENT[i]]).applyQuaternion(S[PARENT[i]]).add(P[PARENT[i]]);
  place(SPINE);place(HEAD);
  // The flying-pose export looks along its path. Level the visor.
  if(suit.id==='flight-test')S[HEAD].setFromAxisAngle(new V(1,0,0),-.75);
  for(let i=0;i<2;i++){
    const k=i*SIDE,limb=(a,b)=>{
      const n=DOWN.clone().applyQuaternion(neutral.rotation[a+k]);
      S[a+k].copy(quatBetween(dirOf(J[a+k],J[b+k]),n));
    };
    limb(ARM,ELBOW);limb(ELBOW,WRIST);limb(THIGH,KNEE);limb(KNEE,BOOT);
    const knuckles=hands[i].slice().sort((a,b)=>b.joints[0].distanceTo(J[WRIST+k])-a.joints[0].distanceTo(J[WRIST+k])).slice(0,3);
    if(knuckles.length){
      const mid=knuckles.reduce((a,f)=>a.add(f.joints[0]),new V()).multiplyScalar(1/knuckles.length);
      S[WRIST+k].copy(quatBetween(dirOf(J[WRIST+k],mid),DOWN.clone().applyQuaternion(neutral.rotation[WRIST+k])));
    }else S[WRIST+k].copy(S[ELBOW+k]);
    // Boots stay flat; only their heading follows the pilot. A pointed
    // flying foot is brought back to standing.
    const ahead=new V(0,0,-1).applyQuaternion(neutral.rotation[BOOT+k]).setY(0).normalize();
    const own=toe[i]?dirOf(J[BOOT+k],toe[i]):new V(0,-.4,-1).normalize();
    if(own.y<-.85||own.y>.2)S[BOOT+k].copy(quatBetween(own,ahead.clone().setY(-.45).normalize()));
    else S[BOOT+k].copy(quatBetween(own.setY(0).normalize(),ahead));
    for(const n of [ARM,ELBOW,WRIST,THIGH,KNEE,BOOT])place(n+k);
  }
  // Finger chains become extra bones on the hand.
  const digits=[],digitOf=new Map();
  for(let i=0;i<2;i++)for(const f of hands[i]){
    const wrist=WRIST+i*SIDE,count=Math.min(3,f.joints.length);
    const lead=f.joints[0].distanceTo(J[wrist]),far=Math.max(...hands[i].map(h=>h.joints[0].distanceTo(J[wrist])));
    const thumb=hands[i].length>2&&lead<far*.62;
    let parent=wrist;
    for(let n=0;n<f.nodes.length;n++){
      if(n<count){
        const bone=CORE+digits.length;
        digits.push({parent,wrist,side:i,level:n,thumb,rest:f.joints[n].clone().sub(J[wrist]).applyQuaternion(S[wrist]).add(P[wrist])});
        parent=bone;
      }
      f.nodes[n].traverse(o=>digitOf.set(o,parent));
    }
  }
  const weigh=measured?measuredWeights(measured):null;
  const clavicle=/clavicle|collar|(Left|Right)Shoulder/i,neck=/neck/i;
  // Weights of a source node, as [bone, share] pairs.
  const nodeWeights=node=>{
    if(digitOf.has(node))return [[digitOf.get(node),1]];
    const s=sideOf(node.name);
    if(clavicle.test(node.name)&&s>=0)return [[SPINE,.78],[ARM+s*SIDE,.22]];
    if(neck.test(node.name))return [[SPINE,.5],[HEAD,.5]];
    return [[source.slot.get(node)??PELVIS,1]];
  };
  const all=[...S];for(const d of digits)all.push(S[d.wrist]);
  const from=[...J],to=[...P];
  for(const d of digits){from.push(J[d.wrist]);to.push(P[d.wrist]);}
  const v=new V(),n=new V(),a=new V(),b=new V(),sum=new V(),sumN=new V(),bounds=new T.Box3();
  const groups=new Map(),share=new Map();
  for(const mesh of meshes){
    const original=mesh.geometry,count=original.attributes.position.count,at=original.attributes;
    const matrix=basis.clone().multiply(mesh.matrixWorld),normals=new T.Matrix3().getNormalMatrix(matrix);
    const positions=new Float32Array(count*3),ns=new Float32Array(count*3),uv=new Float32Array(count*2);
    const index=new Uint8Array(count*4),weight=new Float32Array(count*4);
    const table=mesh.isSkinnedMesh?mesh.skeleton.bones.map(nodeWeights):null,fixed=table||weigh?null:nodeWeights(mesh);
    const boneNormal=new T.Matrix3(),bm=new T.Matrix4();
    for(let i=0;i<count;i++){
      if(!(i&1023)){const rest=breathe();if(rest)await rest;}
      mesh.getVertexPosition(i,v).applyMatrix4(matrix);
      if(at.normal){
        n.fromBufferAttribute(at.normal,i);
        if(mesh.isSkinnedMesh){
          // Follow the strongest source joint, matching the posed position.
          let top=0,w=-1;for(let k=0;k<4;k++){const q=at.skinWeight.getComponent(i,k);if(q>w){w=q;top=at.skinIndex.getComponent(i,k);}}
          bm.multiplyMatrices(mesh.skeleton.bones[top].matrixWorld,mesh.skeleton.boneInverses[top]).multiply(mesh.bindMatrix);
          n.applyMatrix3(boneNormal.setFromMatrix4(bm));n.applyMatrix3(boneNormal.setFromMatrix4(mesh.bindMatrixInverse));
        }
        n.applyMatrix3(normals).normalize();
      }else n.copy(UP);
      share.clear();
      const list=weigh?weigh(v):fixed;
      if(list)for(const [bone,w] of list)share.set(bone,(share.get(bone)||0)+w);
      else for(let k=0;k<4;k++){
        const w=at.skinWeight.getComponent(i,k);
        if(w>.001)for(const [bone,part] of table[at.skinIndex.getComponent(i,k)])share.set(bone,(share.get(bone)||0)+w*part);
      }
      const top=[...share].sort((x,y)=>y[1]-x[1]).slice(0,4);
      const total=top.reduce((t,e)=>t+e[1],0)||1;
      sum.set(0,0,0);sumN.set(0,0,0);
      top.forEach(([bone,w],k)=>{
        w/=total;index[i*4+k]=bone;weight[i*4+k]=w;
        sum.addScaledVector(a.copy(v).sub(from[bone]).applyQuaternion(all[bone]).add(to[bone]),w);
        sumN.addScaledVector(b.copy(n).applyQuaternion(all[bone]),w);
      });
      sumN.normalize();bounds.expandByPoint(sum);
      sum.toArray(positions,i*3);sumN.toArray(ns,i*3);
      if(at.uv){uv[i*2]=at.uv.getX(i);uv[i*2+1]=at.uv.getY(i);}
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(positions,3));
    geometry.setAttribute('normal',new T.BufferAttribute(ns,3));
    geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
    geometry.setAttribute('skinIndex',new T.BufferAttribute(index,4));
    geometry.setAttribute('skinWeight',new T.BufferAttribute(weight,4));
    const material=Array.isArray(mesh.material)?mesh.material[0]:mesh.material;
    if(material.vertexColors){
      const colors=new Float32Array(count*3).fill(1);
      if(at.color)for(let i=0;i<count;i++){colors[i*3]=at.color.getX(i);colors[i*3+1]=at.color.getY(i);colors[i*3+2]=at.color.getZ(i);}
      geometry.setAttribute('color',new T.BufferAttribute(colors,3));
    }
    const ids=original.index?Uint32Array.from(original.index.array):Uint32Array.from({length:count},(_,i)=>i);
    // Correct winding when a source node used a mirrored transform.
    if(matrix.determinant()<0)for(let i=0;i<ids.length;i+=3){const t=ids[i+1];ids[i+1]=ids[i+2];ids[i+2]=t;}
    geometry.setIndex(new T.BufferAttribute(ids,1));
    if(!groups.has(material))groups.set(material,[]);
    groups.get(material).push(geometry);
  }
  // Settle the fitted figure on its soles at full height.
  const size=(suit.height||1.94)/(bounds.max.y-bounds.min.y);
  const ankleZ=(P[BOOT].z+P[BOOT+SIDE].z)/2*size,shift=new V(0,-bounds.min.y*size,(neutral.position[BOOT].z+neutral.position[BOOT+SIDE].z)/2-ankleZ);
  const settle=new T.Matrix4().makeTranslation(shift).multiply(new T.Matrix4().makeScale(size,size,size));
  bounds.applyMatrix4(settle);
  const parts=[];
  for(const [material,pieces] of groups){
    const geometry=pieces.length===1?pieces[0]:mergeGeometries(pieces);
    if(pieces.length>1)for(const g of pieces)g.dispose();
    geometry.attributes.position.applyMatrix4(settle);
    geometry.computeBoundingSphere();
    parts.push({geometry,material});
  }
  const joints=P.map(p=>p.clone().applyMatrix4(settle));
  for(const d of digits)d.rest.applyMatrix4(settle);
  return {parts,bounds,joints,digits,anchors:anchorsOf(parts,joints,neutral),suit,size:(bounds.max.y-bounds.min.y)/1.94};
}

// Finds the real palm, sole, chest and shoulder surfaces for jets and weapons.
function anchorsOf(parts,joints,neutral){
  const p=new V(),spots=[],back=neutral.rotation.map(q=>q.clone().invert());
  const each=(slot,fn)=>{
    for(const {geometry} of parts){
      const {position,skinIndex,skinWeight}=geometry.attributes;
      for(let i=0;i<position.count;i++)if(skinIndex.getX(i)===slot&&skinWeight.getX(i)>.55)fn(p.fromBufferAttribute(position,i));
    }
  };
  for(let s=0;s<2;s++){
    const wrist=WRIST+s*SIDE,boot=BOOT+s*SIDE,palm=new V(0,-.058,-.048),sole=new V(0,-.14,0);
    let c=0,x=0,z=Infinity,low=Infinity,sx=0,sz=0,sc=0;
    each(wrist,q=>{
      q.sub(joints[wrist]).applyQuaternion(back[wrist]);
      if(q.y<-.03&&q.y>-.1){c++;x+=q.x;z=Math.min(z,q.z);}
    });
    if(c)palm.set(x/c,-.065,z-.006);
    each(boot,q=>{q.sub(joints[boot]).applyQuaternion(back[boot]);low=Math.min(low,q.y);sx+=q.x;sz+=q.z;sc++;});
    if(sc)sole.set(sx/sc,low-.004,sz/sc);
    spots.push({palm,sole});
  }
  const chest=new V(0,joints[SPINE].y+(joints[ARM].y-joints[SPINE].y)*.82,-.2),tops=[new V(),new V()];
  let front=Infinity;const roof=[-Infinity,-Infinity];
  const want=chest.y,reach=Math.abs(joints[ARM].x)*.92;
  each(SPINE,q=>{
    if(Math.abs(q.x)<.05&&Math.abs(q.y-want)<.06)front=Math.min(front,q.z);
    const s=q.x>0?1:0;
    if(Math.abs(Math.abs(q.x)-reach)<.07&&q.y>roof[s]){roof[s]=q.y;tops[s].copy(q);}
  });
  if(front<Infinity)chest.z=front-.01;
  for(let s=0;s<2;s++)if(roof[s]===-Infinity)tops[s].set((s?1:-1)*reach,joints[ARM].y+.1,joints[ARM].z);
  return {spots,chest,tops};
}

// A live armor on the pilot. update() costs 15 joints plus the fingers.
export function wearArmor(fit,pilot,frame,neutral,neutralFlex){
  const group=new T.Group();group.name=fit.suit.title;
  const total=CORE+fit.digits.length;
  const bones=Array.from({length:total},()=>{const b=new T.Bone();b.matrixAutoUpdate=false;return b;});
  const rest=[...fit.joints,...fit.digits.map(d=>d.rest)];
  const inverses=rest.map(p=>new T.Matrix4().makeTranslation(-p.x,-p.y,-p.z));
  const skeleton=new T.Skeleton(bones,inverses);
  for(const bone of bones)group.add(bone);
  for(const part of fit.parts){
    const mesh=new T.SkinnedMesh(part.geometry,part.material);
    mesh.userData.ironArmor=true;mesh.frustumCulled=false;mesh.castShadow=mesh.receiveShadow=true;
    // Only used for sorting. Left empty, three.js would pose every vertex on the processor to measure it.
    mesh.boundingSphere=part.geometry.boundingSphere;
    mesh.bind(skeleton,new T.Matrix4());group.add(mesh);
  }
  const D=rest.map(()=>new Q()),P=rest.map(p=>p.clone()),undo=neutral.rotation.map(q=>q.clone().invert());
  const offset=rest.map((p,i)=>{const parent=i<CORE?PARENT[i]:fit.digits[i-CORE].parent;return parent<0?null:p.clone().sub(rest[parent]);});
  const ONE=new V(1,1,1),X=new V(1,0,0),v=new V(),q=new Q(),bend=new Q(),lift=[0,0];
  const legs=[0,1].map(s=>rest[BOOT+s*SIDE].y-neutral.position[BOOT+s*SIDE].y);
  const chestRest=fit.anchors.chest.clone().sub(rest[SPINE]),topRest=fit.anchors.tops.map(p=>p.clone().sub(rest[SPINE]));
  const inverse=new Q(),nodes=pilot.shoulders;
  // Moves a pilot anchor so that it sits at a point in root space.
  function anchor(node,parentAt,parentTurn,target){node.position.copy(target).sub(parentAt).applyQuaternion(inverse.copy(parentTurn).invert());}
  function update(){
    frame.read();
    for(let i=0;i<CORE;i++){
      D[i].multiplyQuaternions(frame.rotation[i],undo[i]);
      if(offset[i])P[i].copy(offset[i]).applyQuaternion(D[PARENT[i]]).add(P[PARENT[i]]);
      else P[i].copy(rest[i]).add(frame.position[i]).sub(neutral.position[i]);
    }
    // Different leg lengths must not lift or sink the boots. Follow the
    // pilot's lower, weight-bearing foot and ease across to the other.
    for(let s=0;s<2;s++)lift[s]=frame.position[BOOT+s*SIDE].y+legs[s]-P[BOOT+s*SIDE].y;
    const low=frame.position[BOOT+SIDE].y-frame.position[BOOT].y;
    const mix=T.MathUtils.smoothstep(low,-.08,.08),dy=lift[1]*(1-mix)+lift[0]*mix;
    for(let i=0;i<CORE;i++)P[i].y+=dy;
    for(let i=CORE;i<total;i++){
      const d=fit.digits[i-CORE],limb=frame.limbs[d.side],flex=neutralFlex[d.side];
      const angle=d.thumb?(limb.thumb.rotation.x-flex[3])*.55:
        d.level===0?limb.knuckles.rotation.x-flex[0]:d.level===1?limb.tips.rotation.x-flex[1]:limb.distal.rotation.x-flex[2];
      // Curl about the knuckle line of the hand, in the pilot's hand frame.
      bend.setFromAxisAngle(X,angle);
      q.copy(neutral.rotation[d.wrist]).multiply(bend).multiply(undo[d.wrist]);
      D[i].copy(D[d.parent]).multiply(q);
      P[i].copy(offset[i]).applyQuaternion(D[d.parent]).add(P[d.parent]);
    }
    for(let i=0;i<total;i++)bones[i].matrix.compose(P[i],D[i],ONE);
    for(let s=0;s<2;s++){
      const w=WRIST+s*SIDE,b=BOOT+s*SIDE,limb=frame.limbs[s],spot=fit.anchors.spots[s];
      anchor(limb.palm,frame.position[w],frame.rotation[w],v.copy(P[w]));limb.palm.position.add(spot.palm);
      anchor(limb.sole,frame.position[b],frame.rotation[b],v.copy(P[b]));limb.sole.position.add(spot.sole);
      const top=nodes[pilot.limbs.indexOf(limb)];
      if(top)anchor(top,frame.position[SPINE],frame.rotation[SPINE],v.copy(topRest[s]).applyQuaternion(D[SPINE]).add(P[SPINE]));
    }
    anchor(pilot.chest,frame.position[SPINE],frame.rotation[SPINE],v.copy(chestRest).applyQuaternion(D[SPINE]).add(P[SPINE]));
    group.updateMatrixWorld(true);
  }
  // Leg length against the pilot's, for strides that match the ground covered.
  // Thighs and shins can differ by different amounts (Hulkbuster 1.18 and 1.37), so the hip height counts as well.
  const leg=at=>at(THIGH).distanceTo(at(KNEE))+at(KNEE).distanceTo(at(BOOT)),limbs=leg(k=>rest[k])/leg(k=>neutral.position[k]);
  const ratio=(limbs+rest[THIGH].y/neutral.position[THIGH].y)/2;
  return {group,update,legs:ratio,skeleton,rest,release(){group.removeFromParent();skeleton.dispose();}};
}
