import * as T from 'three'

// Street furniture, windows, lamps and the ground cover two kilometres. Drawing all of it for every view was most of the
// triangles of a frame, although three quarters lay behind the pilot or was smaller than a pixel. The game keeps writing to
// its full instance buffers. This module copies the part that can be seen into the buffers that are drawn.
//
// The same selection serves every pass of a frame. It is a wedge on the ground plane, so the mirror cameras of the river and
// the wet road (the same view upside down) agree with it, and everything near the pilot stays in for the shadow map.
const CELL=104,NEAR=168,BLOCK=460
/** Fine detail lives on this layer. The river mirror does not look at it: it is far below the size of a wave. */
export const DETAIL=1
/** Distances at which models give up their small parts, as a share of the full distance. Below 1 on slower machines. */
export const reach={scale:1}
const sites=[]
const view={x:0,z:0,ux:0,uz:-1,cos:0,all:false,edge:Infinity}
function visible(x,z,r){
 const dx=x-view.x,dz=z-view.z,d=Math.hypot(dx,dz)
 if(d<NEAR+r)return d
 if(d>view.edge+r)return -1
 if(view.all)return d
 // Widen the wedge by the angle that the cell's radius covers from here.
 const along=(dx*view.ux+dz*view.uz)/d,reach=Math.min(1,r/d)
 return along>=view.cos-reach*1.2?d:-1
}

/** Draws a static InstancedMesh by cells. The given mesh stays the one to edit and never needs to be in the scene. */
export function cells(source,group){
 const n=source.count,from=source.instanceMatrix,tint=source.instanceColor,m=from.array
 source.geometry.computeBoundingSphere()
 const radius=source.geometry.boundingSphere.radius+source.geometry.boundingSphere.center.length()
 const grid=new Map(),size=new Float32Array(n)
 for(let i=0;i<n;i++){
   const k=i*16,key=Math.floor(m[k+12]/CELL)*4096+Math.floor(m[k+14]/CELL)
   size[i]=radius*Math.sqrt(Math.max(m[k]**2+m[k+1]**2+m[k+2]**2,m[k+4]**2+m[k+5]**2+m[k+6]**2,m[k+8]**2+m[k+9]**2+m[k+10]**2))
   if(!grid.has(key))grid.set(key,[]);grid.get(key).push(i)
 }
 const order=new Uint32Array(n),packed=new Float32Array(n*16),paint=tint&&new Float32Array(n*3),list=[]
 let at=0
 for(const ids of grid.values()){
   // Largest first: a distance limit is then a prefix of the cell.
   ids.sort((a,b)=>size[b]-size[a])
   let x=0,z=0,r=0
   for(const i of ids){x+=m[i*16+12]/ids.length;z+=m[i*16+14]/ids.length}
   for(const i of ids)r=Math.max(r,Math.hypot(m[i*16+12]-x,m[i*16+14]-z)+size[i])
   list.push({x,z,r,start:at,ids,sizes:ids.map(i=>size[i])})
   for(const i of ids){
     order[at]=i
     if(paint)paint.set(tint.array.subarray(i*3,i*3+3),at*3)
     at++
   }
 }
 const mesh=new T.InstancedMesh(source.geometry,source.material,n)
 mesh.name=source.name||'Street pool';mesh.castShadow=source.castShadow;mesh.receiveShadow=source.receiveShadow
 mesh.frustumCulled=false;mesh.layers.set(DETAIL)
 mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
 if(paint){mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(n*3),3);mesh.instanceColor.setUsage(T.DynamicDrawUsage)}
 group.add(mesh)
 let version=-1,wander=0
 function read(){
   version=from.version
   let moved=false
   for(let s=0;s<n;s++){
     const a=order[s]*16,b=s*16
     let same=true
     for(let k=0;k<16;k++)if(packed[b+k]!==m[a+k]){same=false;break}
     if(same)continue
     moved=true
     for(let k=0;k<16;k++)packed[b+k]=m[a+k]
   }
   return moved
 }
 // A thrown car or a falling lamp leaves its cell. Its cell grows to keep it in view.
 function grow(){
   for(const c of list)for(let i=0;i<c.ids.length;i++){
     const b=(c.start+i)*16
     if(packed[b+15])c.r=Math.max(c.r,Math.hypot(packed[b+12]-c.x,packed[b+14]-c.z)+c.sizes[i])
   }
 }
 function draw(force,pixel){
   if(from.version!==version){
     const first=version<0,moved=read()
     if(moved&&!first)grow()
     force||=moved
   }
   if(!force)return
   const to=mesh.instanceMatrix.array,ink=mesh.instanceColor?.array
   let count=0
   for(const c of list){
     const d=visible(c.x,c.z,c.r)
     if(d<0)continue
     let take=c.ids.length
     const smallest=Math.max(0,d-c.r)*pixel
     if(c.sizes[take-1]<smallest){
       let lo=0,hi=take
       while(lo<hi){const mid=lo+hi>>1;if(c.sizes[mid]>=smallest)lo=mid+1;else hi=mid}
       take=lo
     }
     if(!take)continue
     to.set(packed.subarray(c.start*16,(c.start+take)*16),count*16)
     ink?.set(paint.subarray(c.start*3,(c.start+take)*3),count*3)
     count+=take
   }
   mesh.count=count;mesh.visible=count>0
   for(const a of [mesh.instanceMatrix,mesh.instanceColor])if(a&&count){
     a.clearUpdateRanges();a.addUpdateRange(0,count*a.itemSize);a.needsUpdate=true
   }
 }
 sites.push(draw)
 return mesh
}

/** Draws the ground by city block: full kerbs and cambers near the pilot, two flat triangles far away, nothing behind. */
export function blocks(bank){
 const g=bank.geometry,per=g.userData.indicesPerTile,verts=g.userData.verticesPerTile,index=g.index,pos=g.attributes.position
 const tiles=index.count/per,full=new T.BufferGeometry(),state=new Int8Array(tiles).fill(-1)
 for(const name of Object.keys(g.attributes))full.setAttribute(name,g.getAttribute(name))
 const picked=new T.BufferAttribute(new index.array.constructor(index.count),1)
 picked.setUsage(T.DynamicDrawUsage);full.setIndex(picked);full.setDrawRange(0,0)
 g.computeBoundingSphere();full.boundingSphere=g.boundingSphere
 const mesh=new T.Mesh(full,bank.material)
 mesh.name='Ground';mesh.receiveShadow=true;mesh.frustumCulled=false
 // The source keeps its full index for craters and resets, and draws nothing itself.
 g.setDrawRange(0,0);bank.add(mesh)
 const corners=[]
 for(let t=0;t<tiles;t++){
   const pick=(sx,sz)=>{let best=0,far=-Infinity;for(let v=t*verts;v<(t+1)*verts;v++){const d=sx*pos.getX(v)+sz*pos.getZ(v)-Math.abs(pos.getY(v));if(d>far){far=d;best=v}}return best}
   const a=pick(-1,-1),b=pick(-1,1),c=pick(1,1),d=pick(1,-1)
   corners.push({flat:[a,b,d,b,c,d],x:(pos.getX(a)+pos.getX(c))/2+bank.position.x,z:(pos.getZ(a)+pos.getZ(c))/2+bank.position.z})
 }
 let version=-1
 sites.push(force=>{
   if(!force&&version===index.version)return
   let changed=version!==index.version
   version=index.version
   for(let t=0;t<tiles;t++){
     const d=visible(corners[t].x,corners[t].z,74),at=t*per
     // A cratered block is drawn by its own tile. Its range is zeroed here.
     const gone=!index.array[at]&&!index.array[at+1]&&!index.array[at+2]
     const next=d<0||gone?0:d<BLOCK?2:1
     if(state[t]!==next){state[t]=next;changed=true}
   }
   if(!changed)return
   let n=0
   for(let t=0;t<tiles;t++){
     if(state[t]===2){picked.array.set(index.array.subarray(t*per,(t+1)*per),n);n+=per}
     else if(state[t]===1){picked.array.set(corners[t].flat,n);n+=6}
   }
   full.setDrawRange(0,n);mesh.visible=n>0
   picked.clearUpdateRanges();picked.addUpdateRange(0,n);picked.needsUpdate=true
 })
}

/** True when a thing of radius r at x,z can be seen or can throw a shadow into view. `selection()` changes with the answer. */
export const inView=(x,z,r)=>visible(x,z,r)>=0
let picks=0
export const selection=()=>picks

const forward=new T.Vector3(),drawn={x:Infinity,y:0,z:0,ux:0,uz:0,half:0,pixel:0}
/** Runs once per frame before any pass. `pixels` is the height of the picture, `limit` the size in pixels that is dropped. */
export function select(camera,pixels,limit){
 camera.updateMatrixWorld()
 reach.scale=Math.min(1,(.6/limit)**.6)
 camera.getWorldDirection(forward)
 const flat=Math.hypot(forward.x,forward.z)
 // Half the diagonal of the view plus the slack that is allowed before the next selection.
 const tan=Math.tan(camera.fov*Math.PI/360),half=Math.atan(tan*Math.hypot(1,camera.aspect))+.2
 const steep=flat<.35||half>1.4,pixel=limit*2*tan/pixels
 const p=camera.position
 const ux=flat>1e-4?forward.x/flat:0,uz=flat>1e-4?forward.z/flat:-1
 // Looking down, the top edge of the picture still meets the ground at a finite distance.
 const top=Math.asin(Math.max(-1,Math.min(1,-forward.y)))-half
 const edge=top>.12?(p.y+12)/Math.tan(top)+NEAR:Infinity
 const moved=Math.hypot(p.x-drawn.x,p.y-drawn.y,p.z-drawn.z)>12||ux*drawn.ux+uz*drawn.uz<.991||Math.abs(half-drawn.half)>.05||
   steep!==view.all||edge>view.edge||edge<view.edge*.7||Math.abs(pixel/drawn.pixel-1)>.12
 if(moved){
   picks++
   Object.assign(drawn,{x:p.x,y:p.y,z:p.z,ux,uz,half,pixel})
   // Looking up or down widens the wedge: the corners of the view swing outward on the ground plane.
   const spread=Math.min(Math.PI,half/Math.max(.35,flat))
   Object.assign(view,{x:p.x,z:p.z,ux,uz,cos:Math.cos(spread),all:steep,edge:edge*1.15})
 }
 for(const draw of sites)draw(moved,drawn.pixel)
}
