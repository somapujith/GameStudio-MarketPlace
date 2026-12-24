// Binary data files emitted by the build (./data/name.hash.bin, gzip inside). Every download reports its bytes as they
// arrive: the window event `iron-warrior:progress` carries {ratio, loaded, total, stage}, and --iw-load on the root element
// holds the same ratio for a CSS-only bar. Stage work (building the city, compiling shaders) moves the last part of the bar.
const jobs=new Map()
let stage='download',steps=0,done=0,shown=0
function report(){
 let loaded=0,total=0
 for(const j of jobs.values()){loaded+=Math.min(j.loaded,j.total);total+=j.total}
 // Downloads that start later must not move the bar backwards.
 shown=Math.max(shown,.7*(total?loaded/total:0)+.3*(steps?done/steps:0))
 document.documentElement.style.setProperty('--iw-load',shown.toFixed(3))
 const detail={ratio:shown,loaded,total,stage}
 dispatchEvent(new CustomEvent('iron-warrior:progress',{detail}))
 // The boot screen (iron-boot.js) keeps its own scale: it gets the share of the current stage.
 if(total&&loaded<total)window.ironBoot?.part?.(loaded/total,'Downloading the city, '+(loaded/1048576).toFixed(1)+' of '+(total/1048576).toFixed(1)+' MB')
}
export function plan(count){steps=count}
/** Marks one stage of start-up work as begun, then lets the page paint and answer input before the work runs. */
export function step(name){
 stage=name;done=Math.min(steps,done+1);window.ironBoot?.stage?.(name);report()
 return new Promise(resolve=>{const c=new MessageChannel();c.port1.onmessage=resolve;requestAnimationFrame(()=>c.port2.postMessage(0));setTimeout(resolve,120)})
}
/** Counts any other promise (an image, a model) as part of the download. */
export function track(promise,bytes){
 const job={loaded:0,total:bytes};jobs.set(promise,job)
 return promise.then(v=>{job.loaded=job.total;report();return v})
}
async function read([url,bytes],job){
 const response=await fetch(url)
 if(!response.ok)throw Error('Could not download '+url+' ('+response.status+')')
 job.loaded=0
 const meter=new TransformStream({transform(chunk,out){job.loaded+=chunk.byteLength;report();out.enqueue(chunk)}})
 const data=response.body.pipeThrough(meter).pipeThrough(new DecompressionStream('gzip'))
 return new Uint8Array(await new Response(data).arrayBuffer())
}
const files=new Map()
export function load(file,quiet=false){
 const [url,bytes]=file
 if(files.has(url))return files.get(url)
 const job={loaded:0,total:bytes};if(!quiet)jobs.set(url,job)
 // One dropped connection should not cost the player the whole start-up.
 const wait=ms=>new Promise(f=>setTimeout(f,ms))
 const pending=read(file,job).catch(()=>wait(600).then(()=>read(file,job))).catch(()=>wait(2500).then(()=>read(file,job)))
  .catch(e=>{files.delete(url);throw e})
 files.set(url,pending)
 return pending
}
/** Decodes off the main thread, so the first draw does not stop to unpack a 4K JPEG. */
export async function picture(url,bytes){
 const img=new Image();img.src=url
 await track(img.decode(),bytes)
 return img
}
