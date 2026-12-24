// What the simulation tells the helmet display. Systems report facts here and
// hud.js decides how they look. Counters only, so a hot path never allocates,
// and safe to import without a DOM.
export const signals={shots:0,hits:0,kills:0,scuffs:0,hurts:0,from:0}
// A round left the palms. Opens the reticle.
export function reportShot(){signals.shots++}
// An enemy took damage (or went down).
export function reportHit(down=false){if(down)signals.kills++;else signals.hits++}
// A round landed on the city.
export function reportScuff(){signals.scuffs++}
// The pilot took damage travelling along dir. Keeps the bearing of its source.
export function reportHurt(dir){
 signals.from=dir&&(dir.x||dir.z)?Math.atan2(-dir.x,dir.z):NaN
 signals.hurts++
}

// The one place the current mission wants the pilot to be. Rides on the compass.
export const objective={on:false,x:0,y:0,z:0}
// How far from the centre an off-screen arrow may sit, as a share of half the
// view: always inside the two arcs.
export const rim=()=>document.body.classList.contains('touch33')?.4:.54
export function aimAt(p){objective.on=true;objective.x=p.x;objective.y=p.y;objective.z=p.z}

// Mission block, top left: name, the task, one line of live detail and up to
// 17 segments. Every write is skipped unless the value on screen changes.
const LIMIT=17
let block=null
function build(){
 const root=globalThis.document?.getElementById?.('mission')
 if(!root)return null
 const bars=root.querySelector('.mission-bar')
 const fills=Array.from({length:LIMIT},()=>{
   const cell=document.createElement('i'),fill=document.createElement('b')
   cell.hidden=true;cell.append(fill);bars.append(cell)
   return {cell,fill,seen:-1}
 })
 return {root,bars,name:root.querySelector('h2'),goal:root.querySelector('strong'),detail:root.querySelector('p'),fills,count:-1,at:-1,tone:''}
}
function write(el,text){if(el.textContent!==text)el.textContent=text}
export function brief(name,goal,detail,levels=null,count=0,active=-1,tone=''){
 block??=build()
 if(!block)return
 const b=block
 if(b.root.hidden)b.root.hidden=false
 write(b.name,name);write(b.goal,goal);write(b.detail,detail)
 if(b.tone!==tone){b.tone=tone;b.root.dataset.tone=tone}
 if(b.count!==count){
   b.count=count;b.bars.hidden=!count
   for(let i=0;i<LIMIT;i++)b.fills[i].cell.hidden=i>=count
 }
 if(b.at!==active){
   b.fills[b.at]?.cell.classList.remove('now');b.fills[active]?.cell.classList.add('now');b.at=active
 }
 for(let i=0;i<count;i++){
   const f=b.fills[i],v=Math.round(Math.min(1,Math.max(0,levels[i]))*100)
   if(f.seen!==v){f.seen=v;f.fill.style.transform='scaleX('+v/100+')'}
 }
}
export function endBrief(){
 objective.on=false
 block??=build()
 if(block)block.root.hidden=true
}
