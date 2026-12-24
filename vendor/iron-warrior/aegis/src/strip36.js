import * as T from 'three'
import {breathe} from './upload.js'

// Splits a fitted figure into the plates that the landing-pad arms take off. Works for every suit and for the pilot
// inside, because they all share the small skeleton of iron-rig.js: pelvis, spine, head, then arm, elbow, wrist,
// thigh, knee and boot for each side, then the fingers.
export const HELMET=0,CHEST=1,BACK=2,HIPS=3,SHOULDER=4,GAUNTLET=6,THIGH=8,BOOT=10,PLATES=12
export const SLIM=.66
const LIMB=[SHOULDER,GAUNTLET,GAUNTLET,THIGH,BOOT,BOOT],BONE=[2,1,1,0,3,9,4,10,6,12,7,13]
// The plates next to each plate. The man shows a little further than he is bare, so no cut edge is ever in sight.
const NEXT=[[CHEST,BACK],[BACK,HIPS,HELMET],[CHEST,HIPS,HELMET],[CHEST,BACK,THIGH,THIGH+1],[CHEST,BACK,GAUNTLET],[CHEST,BACK,GAUNTLET+1],[SHOULDER],[SHOULDER+1],[HIPS,BOOT],[HIPS,BOOT+1],[THIGH],[THIGH+1]]
/** The bone each plate rides on. */
export const boneOf=plate=>BONE[plate]

// Armor is built from separate sheets. A sheet goes to one plate as a whole, so the seams are the suit's own; only a skin
// that runs over several limbs is cut where the limbs meet. Split across frames, because a suit has up to 100,000 corners.
export async function preparePlates(fit){
  if(fit.plates)return
  const list=Array.from({length:PLATES},()=>({parts:[],center:new T.Vector3(),half:new T.Vector3()})),split=(fit.joints[3].z+fit.joints[9].z)/2
  const boxes=list.map(()=>new T.Box3()),p=new T.Vector3()
  for(const {geometry,material} of fit.parts){
    await breathe()
    const {position,skinIndex,skinWeight}=geometry.attributes,n=position.count,owner=new Uint8Array(n)
    for(let i=0;i<n;i++){
      let bone=0,most=-1
      for(let k=0;k<4;k++){const w=skinWeight.getComponent(i,k);if(w>most){most=w;bone=skinIndex.getComponent(i,k)}}
      owner[i]=bone===0?HIPS:bone===1?(position.getZ(i)<split?CHEST:BACK):bone===2?HELMET:
        bone<15?LIMB[(bone-3)%6]+(bone>8?1:0):GAUNTLET+fit.digits[bone-15].side
    }
    const from=geometry.index.array,to=list.map(()=>[])
    // Join corners that share a place, then follow the triangles to find each sheet.
    const root=new Uint32Array(n),seen=new Map(),find=i=>{while(root[i]!==i)i=root[i]=root[root[i]];return i}
    for(let i=0;i<n;i++){
      if(!(i&2047))await breathe()
      const key=Math.round(position.getX(i)*5000)+20000+(Math.round(position.getY(i)*5000)+20000)*65536+(Math.round(position.getZ(i)*5000)+20000)*4294967296
      const twin=seen.get(key);root[i]=twin??i;if(twin===undefined)seen.set(key,i)
    }
    for(let i=0;i<from.length;i+=3){
      if(!(i&4095))await breathe()
      const a=find(from[i]);root[find(from[i+1])]=a;root[find(from[i+2])]=a
    }
    const votes=new Map(),vote=new Uint8Array(from.length/3)
    for(let i=0;i<from.length;i+=3){
      if(!(i&4095))await breathe()
      const a=owner[from[i]],b=owner[from[i+1]],c=owner[from[i+2]],own=vote[i/3]=b===c?b:a,sheet=find(from[i])
      let v=votes.get(sheet);if(!v)votes.set(sheet,v=new Uint32Array(PLATES+1));v[own]++;v[PLATES]++
    }
    for(const [sheet,v] of votes){let top=0;for(let k=1;k<PLATES;k++)if(v[k]>v[top])top=k;votes.set(sheet,v[top]>v[PLATES]*.62?top:-1)}
    for(let i=0;i<from.length;i+=3){
      if(!(i&4095))await breathe()
      const whole=votes.get(find(from[i]));to[whole<0?vote[i/3]:whole].push(from[i],from[i+1],from[i+2])
    }
    to.forEach((index,k)=>{
      if(!index.length)return
      const g=new T.BufferGeometry()
      for(const name in geometry.attributes)g.setAttribute(name,geometry.attributes[name])
      g.setIndex(new T.BufferAttribute(n>65535?new Uint32Array(index):new Uint16Array(index),1))
      g.boundingSphere=geometry.boundingSphere
      list[k].parts.push({geometry:g,material})
      for(const i of index)boxes[k].expandByPoint(p.fromBufferAttribute(position,i))
    })
  }
  boxes.forEach((b,k)=>{if(!b.isEmpty()){b.getCenter(list[k].center);b.getSize(list[k].half).multiplyScalar(.5)}})
  fit.plates=list
}

/** The plates of one worn figure. Each can be hidden, or taken: a taken plate keeps its shape and follows `carry`. */
export function wardrobe(fit,worn){
  const group=new T.Group(),list=fit.plates,{skeleton,rest}=worn,bind=new T.Matrix4(),taken=[]
  const mesh=(part,bones)=>{
    const m=new T.SkinnedMesh(part.geometry,part.material)
    m.frustumCulled=false;m.castShadow=m.receiveShadow=true;m.userData.ironArmor=true
    m.boundingSphere=part.geometry.boundingSphere;m.bind(bones,bind);return m
  }
  const live=list.map(plate=>{const g=new T.Group();for(const part of plate.parts)g.add(mesh(part,skeleton));group.add(g);return g})
  const turn=new T.Matrix4(),v=new T.Vector3(),bared=new Set()
  return {
    group,
    show(k,on){live[k].visible=on},
    /** Uncovers the man under a plate. He is slim under the armor that is still on and fills out where it is gone. */
    bare(k){bared.add(k);live[k].visible=true;for(const n of NEXT[k])live[n].visible=true},
    fill(dt){
      const {girth}=worn,step=1-Math.exp(-dt*11)
      for(let i=0;i<girth.length;i++){
        const own=i===0?HIPS:i===2?HELMET:i<15?LIMB[(i-3)%6]+(i>8?1:0):GAUNTLET+fit.digits[i-15].side
        const to=i===1?(bared.has(CHEST)?bared.has(BACK)?1:.84:SLIM):bared.has(own)?1:SLIM
        girth[i]+=(to-girth[i])*step
      }
    },
    /** World position of a plate's middle, and its half size along a world direction. */
    middle(k,out){const b=boneOf(k);return out.copy(list[k].center).sub(rest[b]).applyMatrix4(skeleton.bones[b].matrixWorld)},
    reach(k,dir){const b=skeleton.bones[boneOf(k)].matrixWorld,h=list[k].half;v.copy(dir).transformDirection(turn.copy(b).invert());return Math.abs(v.x)*h.x+Math.abs(v.y)*h.y+Math.abs(v.z)*h.z},
    /** Freezes the plate where it is. The returned `carry(matrix)` moves it by a world transform. */
    take(k,scene){
      live[k].visible=false
      const pose=skeleton.bones.map(b=>b.matrixWorld.clone())
      const bones=pose.map(m=>{const b=new T.Bone();b.matrixAutoUpdate=b.matrixWorldAutoUpdate=false;b.matrixWorld.copy(m);return b})
      const frozen=new T.Skeleton(bones,skeleton.boneInverses),g=new T.Group()
      for(const part of list[k].parts)g.add(mesh(part,frozen))
      scene.add(g)
      const piece={carry(m){bones.forEach((b,i)=>b.matrixWorld.multiplyMatrices(m,pose[i]))},drop(){g.removeFromParent();frozen.dispose();taken.splice(taken.indexOf(piece),1)}}
      taken.push(piece)
      return piece
    },
    restore(){for(const piece of [...taken])piece.drop();for(const g of live)g.visible=true},
    release(){for(const piece of [...taken])piece.drop();group.removeFromParent()},
  }
}
