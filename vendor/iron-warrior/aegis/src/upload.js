// Puts textures on the GPU one at a time. A picture is unpacked off the main thread first and gets a frame of its own.
// Drawing a new suit straight away would unpack and send up to nine of them inside a single frame.
let renderer
export function uploadsTo(target){renderer=target}

let from=0
/** Call this inside a long loop: it hands the thread back every few milliseconds so the page keeps drawing. */
export function breathe(budget=6){
 if(performance.now()-from<budget)return null
 return new Promise(done=>{const c=new MessageChannel();c.port1.onmessage=()=>{from=performance.now();c.port1.close();done()};c.port2.postMessage(0)})
}
const frame=()=>new Promise(done=>{const late=setTimeout(done,60);requestAnimationFrame(()=>{clearTimeout(late);done()})})
const sent=new WeakMap()
/** `hurry()` true skips the pauses. */
export async function upload(materials,hurry=()=>false){
 const textures=new Set()
 for(const m of materials){
   const used=[...Object.values(m),...Object.values(renderer.properties.get(m).uniforms||m.uniforms||{}).map(u=>u?.value)]
   for(const t of used)if(t?.isTexture&&!t.isRenderTargetTexture&&(t.image?.naturalWidth||t.image?.width>256)&&(sent.get(t)!==t.version||!renderer.properties.get(t).__webglInit))textures.add(t)
 }
 for(const t of textures){
   const image=t.image
   let copy=null
   if(image.decode&&!t.mipmaps.length)try{
     await image.decode()
     // An unpacked copy goes to the driver without any work here. The small original stays for a lost context.
     copy=await createImageBitmap(image,{imageOrientation:t.flipY?'flipY':'none',premultiplyAlpha:t.premultiplyAlpha?'premultiply':'none',colorSpaceConversion:'none'})
     t.image=copy
   }catch{ /* The draw uses the picture itself. */ }
   renderer.initTexture(t)
   if(copy){t.image=image;copy.close()}
   sent.set(t,t.version)
   if(!hurry())await frame()
 }
}
