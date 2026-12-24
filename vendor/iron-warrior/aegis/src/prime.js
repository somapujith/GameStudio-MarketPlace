import * as T from 'three'
import {upload} from './upload.js'

// A linked program is not ready to draw. The driver still builds the machine code, the vertex layout and the buffers on the
// first real draw of every object, which showed up as half-second stops on the first boost, the first shot and the first
// street. So draw every object of the world once, a few per frame, into a corner of an offscreen target while the armory is up.
const LAYER=30,BATCH=5
const flat=o=>[].concat(o.material||[])
export function primer(renderer,scene,camera,reflectionTarget,compile,shadowsDirty){
 // The water is among the objects being warmed and samples reflectionTarget.
 // Draw warm-up batches into a separate tiny target to avoid sampling the
 // same texture that is currently attached as the framebuffer destination.
 const target=reflectionTarget.clone();target.setSize(16,9)
 let hurry=false
 const eye=new T.PerspectiveCamera(80,1.78,.07,4200)
 eye.layers.set(LAYER)
 const frame=()=>new Promise(done=>{
   // In a hidden tab this waits: nothing is drawn until the player comes back.
   if(!hurry||document.hidden){requestAnimationFrame(done);return}
   const c=new MessageChannel();c.port1.onmessage=done;c.port2.postMessage(0)
 })
 function draw(batch){
   const undo=[],prior=renderer.getRenderTarget(),viewport=target.viewport.clone()
   const set=(o,key,value)=>{if(o[key]!==value){const was=o[key];o[key]=value;undo.push(()=>{o[key]=was})}}
   for(const o of batch){
     for(let p=o;p&&p!==scene;p=p.parent)set(p,'visible',true)
     set(o,'frustumCulled',false);o.layers.enable(LAYER)
     // Empty pools (debris, splashes, shots) still need their first draw.
     if(o.isInstancedMesh&&!o.count)set(o,'count',1)
     if(o.geometry.isInstancedBufferGeometry&&!o.geometry.instanceCount)set(o.geometry,'instanceCount',1)
     if(!o.geometry.drawRange.count)set(o.geometry.drawRange,'count',3)
   }
   try{
     target.viewport.set(0,0,16,9);renderer.setRenderTarget(target)
     if(renderer.shadowMap.enabled)renderer.shadowMap.needsUpdate=true
     renderer.render(scene,eye)
   }finally{
     for(const o of batch)o.layers.disable(LAYER)
     for(let i=undo.length;i--;)undo[i]()
     target.viewport.copy(viewport);renderer.setRenderTarget(prior)
   }
 }
 /** Compiles and draws everything below the scene plus the given roots. Resolves when all of it has been on the GPU once. */
 async function run(roots,seen){
   const guests=roots.filter(r=>{let p=r;while(p.parent)p=p.parent;return p!==scene})
   await Promise.all([compile(scene),...guests.map(r=>compile(r,scene))])
   scene.traverse(o=>{if(o.isLight)o.layers.enable(LAYER)})
   const list=[]
   for(const root of [scene,...guests])root.traverse(o=>{
     if((o.isMesh||o.isLine||o.isPoints)&&o.geometry?.attributes.position?.count&&!seen.has(o)&&o.layers.test(camera.layers)&&flat(o).some(m=>m.visible)){seen.add(o);list.push(o)}
   })
   await upload(new Set(list.flatMap(flat)),()=>hurry)
   eye.position.copy(camera.position).setY(40)
   for(let i=0;i<list.length;i+=BATCH*(hurry?6:1)){
     await frame()
     const batch=list.slice(i,i+BATCH*(hurry?6:1)),added=guests.filter(r=>batch.some(o=>{for(let p=o;p;p=p.parent)if(p===r)return true}))
     // The pilot stands in the armory meanwhile: borrow it for this draw only.
     const homes=added.map(r=>r.parent)
     for(const r of added)scene.add(r)
     draw(batch)
     added.forEach((r,i)=>homes[i]?homes[i].add(r):scene.remove(r))
   }
   shadowsDirty()
 }
 return {run,rush(){hurry=true}}
}
