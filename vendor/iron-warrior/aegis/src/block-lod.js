import {reach} from './cells.js'

// Leaves sub-pixel trim and window lights out of a street block at skyline distances. Index buffer only, no second mesh.
/** One damaged house brings every part of its block back. */
export function blockLOD(mesh,group){
  const show=withoutTrim(mesh,mesh.geometry.index.count)
  let low=false
  mesh.onBeforeRender=(_renderer,_scene,camera)=>{
    const p=camera.position,far=((low?262:285)*reach.scale)**2
    low=true
    for(const t of group)if(t.grid||(p.x-t.x)**2+(p.z-t.z)**2<far||t.shapes.some(s=>s.gone)){low=false;break}
    show(low)
  }
  mesh.onBeforeShadow=mesh.onBeforeRender
}
function withoutTrim(mesh,end){
  const g=mesh.geometry,ix=g.index,uv=g.attributes.skinUVW.array,p=g.attributes.position.array
  const keep=[]
  for(let i=0;i<end;i+=3){
    const a=ix.array[i]*3,b=ix.array[i+1]*3,c=ix.array[i+2]*3
    if(uv[a+2]!==-2){
      const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
      const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2]
      // Squared length of cross product. Retain panels of at least .6 m².
      if((y*w-v*z)**2+(z*u-x*w)**2+(x*v-y*u)**2<1.44)continue
    }
    keep.push(ix.array[i],ix.array[i+1],ix.array[i+2])
  }
  const coarse=keep.length
  const both=new ix.array.constructor(end+coarse)
  both.set(ix.array)
  both.set(keep,end)
  ix.array=both
  ix.count=both.length
  g.setDrawRange(0,end)
  return low=>g.setDrawRange(low?end:0,low?coarse:end)
}
