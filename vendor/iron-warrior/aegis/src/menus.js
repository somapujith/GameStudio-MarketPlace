// The pause panel and the armor-offline screen: what they show, where the
// focus goes, and arrow keys, Tab and Escape inside them. The dialogs
// (settings, manual, statistics) are native <dialog>s and trap focus themselves.
const by=id=>document.getElementById(id)
const visible=el=>!el.disabled&&el.getClientRects().length>0
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const plural=(n,one,many=one+'s')=>n+' '+(n===1?one:many)

export function mountMenus({mode,stats,settings,report,knockout}){
 const panel=document.querySelector('#menu .intro'),ko=by('ko'),values=[...document.querySelectorAll('#sortie dd')]
 let screen='',openedAt=0
 const items=scope=>[...scope.querySelectorAll('button')].filter(visible)

 // One sentence on where the current mission stands.
 function summary(){
   const s=report()
   if(!s)return ''
   if(!('wave' in s))return plural(s.kills||0,'invader')+' down'
   return 'Patrol '+s.wave+', '+plural(s.kills,'enemy','enemies')+' down, '+plural(s.clears,'incident')+' resolved'
 }
 function sortie(){
   const s=stats.read('session')
   const rows=[(s.flight/1000).toFixed(1)+' km',Math.round(s.speed*3.6)+' km/h',Math.round(s.altitude)+' m',clock(s.time)]
   values.forEach((el,i)=>{el.textContent=rows[i]})
   const block=by('mission')
   const now=report(),mission=!now?block.hidden?'':'course':'wave' in now?'patrol':'invasion'
   for(const id of ['patrol','invasion','course'])by(id).toggleAttribute('data-current',id===mission)
   by('pier').disabled=!!mission
   by('pauseMission').textContent=summary()||(block.hidden?'Free flight':block.querySelector('h2').textContent+', '+block.querySelector('strong').textContent.toLowerCase())
 }
 function sync(){
   const now=mode()
   const next=now==='pause'?'pause':now==='play'&&document.body.classList.contains('knocked')?'ko':''
   if(next===screen)return
   screen=next;openedAt=performance.now()
   if(now==='home')by('iw-launch')?.focus({preventScroll:true})
   if(next==='pause'){
     sortie()
     // A dialog opened by the same key press takes the focus instead.
     queueMicrotask(()=>{if(screen==='pause'&&!document.querySelector('dialog[open]'))by('start').focus({preventScroll:true})})
   }
   if(next==='ko'){
     // What the run came to, else where the mission stood.
     by('koDetail').textContent=knockout.text||summary()||'Your armor is gone.'
     by('retry').firstElementChild.textContent=knockout.retry
     by('retry').focus({preventScroll:true})
   }
 }
 new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class','data-mode']})

 // Move by position on screen, so one or two columns both work.
 function step(list,key){
   const from=document.activeElement.getBoundingClientRect(),vertical=key==='ArrowUp'||key==='ArrowDown'
   const sign=key==='ArrowUp'||key==='ArrowLeft'?-1:1
   let best=null,score=Infinity
   for(const el of list){
     if(el===document.activeElement)continue
     const r=el.getBoundingClientRect(),dx=r.x+r.width/2-from.x-from.width/2,dy=r.y+r.height/2-from.y-from.height/2
     const along=sign*(vertical?dy:dx),across=Math.abs(vertical?dx:dy)
     if(along<4)continue
     const weight=along+across*4
     if(weight<score){score=weight;best=el}
   }
   return best||(vertical?list[sign>0?0:list.length-1]:null)
 }
 addEventListener('keydown',e=>{
   if(!screen||document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey)return
   const scope=screen==='ko'?ko:panel
   if(/^Arrow/.test(e.code)){
     const list=items(scope)
     e.preventDefault()
     const next=list.includes(document.activeElement)?step(list,e.code):list[0]
     next?.focus({preventScroll:false})
   }else if(e.code==='Escape'&&screen==='pause'){
     // Leaving pointer lock and the key itself can arrive together.
     if(!e.repeat&&performance.now()-openedAt>350){e.preventDefault();e.stopImmediatePropagation();by('start').click()}
   }else if(e.code==='Tab'&&screen==='ko'){
     const list=items(ko),i=list.indexOf(document.activeElement)
     e.preventDefault()
     list[(i+(e.shiftKey?list.length-1:1))%list.length].focus()
   }
 },true)

 by('pauseManual').onclick=()=>by('help').click()
 by('pauseOptions').onclick=settings.open
 by('koArmory').onclick=()=>by('hangar').click()
 // Closing any dialog over the pause panel puts the focus back on its row.
 let origin=null
 panel.addEventListener('click',e=>{origin=e.target.closest('button')},true)
 for(const dialog of document.querySelectorAll('dialog'))dialog.addEventListener('close',()=>{
   if(screen==='pause')(origin&&visible(origin)?origin:by('start')).focus({preventScroll:true})
 })
}
